import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import App from '../App';
import { createGame } from '../engine';
import { loadActiveGame, loadUiPreferences, saveActiveGame, saveUiPreferences } from '../persistence/storage';
import { defaultDailyChallenge, todayDay } from '../stats';
import { dailyOpeningHand } from '../stats/homePanel';

describe('Today’s Deal', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/');
    localStorage.clear();
  });

  it('deals the advertised hand directly against the easy Daily Rival', async () => {
    const challenge = defaultDailyChallenge();
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Play this hand: Daily Challenge/i }));

    expect(screen.queryByRole('dialog', { name: 'Pass the device' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Draw cards' })).toBeEnabled();
    expect(screen.getByText(`Daily goal: win by turn ${challenge.targetTurns}`)).toBeVisible();
    await waitFor(() => expect(loadActiveGame()?.matchMode).toBe('daily_challenge'));
    expect(loadActiveGame()?.gameState.players.map(({ name, controller, botDifficulty }) => ({ name, controller, botDifficulty }))).toEqual([
      { name: 'You', controller: 'human', botDifficulty: 'easy' },
      { name: 'Daily Rival', controller: 'bot', botDifficulty: 'easy' },
    ]);
    expect(loadActiveGame()?.gameState.players[0].hand).toEqual(dailyOpeningHand(challenge.seed));
    expect(loadActiveGame()?.gameState.ruleset?.winCompleteSets).toBe(3);
  });

  it('ignores the New Game roster and house rules without changing that setup', async () => {
    const preferences = loadUiPreferences();
    saveUiPreferences({ ...preferences, experimental: { ...preferences.experimental, customRules: true } });
    render(<App />);
    const openSetup = () => fireEvent.click(screen.getByRole('button', { name: /^New Game/i }));
    openSetup();
    fireEvent.change(screen.getByRole('textbox', { name: 'Player 2 Name' }), { target: { value: 'Guest' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Win Sets' }), { target: { value: 4 } });
    fireEvent.click(screen.getByRole('button', { name: 'Back', exact: true }));
    fireEvent.click(screen.getByRole('button', { name: /Play this hand: Daily Challenge/i }));

    await waitFor(() => expect(loadActiveGame()?.gameState.ruleset?.winCompleteSets).toBe(3));
    expect(loadActiveGame()?.gameState.players[1].name).toBe('Daily Rival');

    fireEvent.click(screen.getByRole('button', { name: 'Game menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Home', exact: true }));
    openSetup();
    expect(screen.getByRole('textbox', { name: 'Player 2 Name' })).toHaveValue('Guest');
    expect(screen.getByRole('spinbutton', { name: 'Win Sets' })).toHaveValue(4);
  });

  it('uses the saved deal’s own turn goal when resuming an older match', () => {
    const todaysChallenge = defaultDailyChallenge();
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const previousChallenge = defaultDailyChallenge(todayDay(yesterday.getTime()));
    const previousGame = createGame({
      seed: previousChallenge.seed,
      players: [
        { id: 'p1', name: 'You', controller: 'human' },
        { id: 'p2', name: 'Daily Rival', controller: 'bot' },
      ],
    });
    saveActiveGame({ ...previousGame, createdAt: yesterday.getTime(), updatedAt: yesterday.getTime() }, 'daily_challenge');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Resume saved game/i }));

    expect(screen.getByText(`Daily goal: win by turn ${previousChallenge.targetTurns}`)).toBeVisible();
    if (previousChallenge.targetTurns !== todaysChallenge.targetTurns) {
      expect(screen.queryByText(`Daily goal: win by turn ${todaysChallenge.targetTurns}`)).not.toBeInTheDocument();
    }
  });
});
