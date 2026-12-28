import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import App from '../App';
import { applyAction, createGame } from '../engine';
import { loadActiveGame, loadSavedGames, saveActiveGame, upsertSavedGameSlot } from '../persistence/storage';
import { loadActiveReplay, saveActiveReplay } from '../persistence/replays';

function seedDaily() {
  const initial = createGame({ seed: 7, players: [
    { id: 'p1', name: 'You', controller: 'human' },
    { id: 'p2', name: 'Daily Rival', controller: 'bot' },
  ] });
  initial.createdAt -= 1000;
  const action = { type: 'draw_cards' as const, playerId: initial.players[initial.currentPlayerIndex].id };
  const game = applyAction(initial, action).state;
  saveActiveGame(game, 'daily_challenge');
  saveActiveReplay({ initial, actions: [action] });
  localStorage.setItem('monopolyDeal.localMatch.v1', JSON.stringify({ gameCreatedAt: game.createdAt, speed: true, speedSeconds: 30, series: null }));
  return game;
}

function click(name: RegExp) { fireEvent.click(screen.getByRole('button', { name })); }
function practice() { click(/practice vs bots/i); click(/classic, easy/i); }

beforeEach(() => localStorage.clear());

it('saves a daily with its log and options, then swaps in the played replacement on Undo', () => {
  const game = seedDaily();
  render(<App />);
  practice();
  expect(loadSavedGames().slots[0]?.gameState.createdAt).toBe(game.createdAt);
  const replacement = loadActiveGame()!.gameState;
  expect(replacement.createdAt).not.toBe(game.createdAt);
  fireEvent.keyDown(document, { key: 'd' });
  click(/undo game switch/i);
  expect(loadActiveGame()).toMatchObject({ matchMode: 'daily_challenge', gameState: { createdAt: game.createdAt } });
  expect(loadActiveReplay(game)?.actions).toHaveLength(1);
  expect(JSON.parse(localStorage.getItem('monopolyDeal.localMatch.v1')!)).toMatchObject({ speedSeconds: 30, speed: true });
  expect(loadSavedGames().slots[0].gameState.createdAt).toBe(replacement.createdAt);
  expect(loadSavedGames().slots[0].gameState.history.length).toBeGreaterThan(0);
});

it('resumes today’s active Daily without making another copy', () => {
  const game = seedDaily();
  render(<App />);
  click(/start daily challenge/i);
  expect(loadActiveReplay(game)?.actions).toHaveLength(1);
  expect(loadSavedGames().slots).toHaveLength(0);
});

it('keeps the active game and every slot when a full-store switch is cancelled', () => {
  const game = seedDaily();
  for (let i = 0; i < 5; i++) upsertSavedGameSlot({ gameState: { ...game, createdAt: i }, name: String(i) });
  render(<App />);
  practice();
  click(/keep current game/i);
  expect(loadActiveGame()?.gameState.createdAt).toBe(game.createdAt);
  expect(loadSavedGames().slots).toHaveLength(5);
});
