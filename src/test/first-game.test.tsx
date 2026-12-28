import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import App from '../App';
import { createGame, getNextPrompt } from '../engine';
import { saveActiveGame } from '../persistence/storage';
import { FIRST_GAME_TIPS, firstGameTip, shouldOfferFirstGame } from '../walkthrough/firstGame';

const offer = () => screen.queryByRole('button', { name: 'Guided first game' });

describe('The guided first game', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/');
    localStorage.clear();
  });

  it('is offered to a brand-new player, and only once', () => {
    const first = render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(offer()).not.toBeInTheDocument();
    first.unmount();
    render(<App />);
    expect(offer()).not.toBeInTheDocument();
  });

  it('is not offered to someone with a game already', () => {
    saveActiveGame(createGame({ seed: 1, players: [{ id: 'p1', name: 'You' }, { id: 'p2', name: 'Bot', controller: 'bot' }] }));
    render(<App />);
    expect(offer()).not.toBeInTheDocument();
  });

  it('is not offered after saved games or finished ones', () => {
    const none = { offered: false, activeGame: false, savedGames: 0, finishedGames: 0 };
    expect(shouldOfferFirstGame(none)).toBe(true);
    expect(shouldOfferFirstGame({ ...none, savedGames: 1 })).toBe(false);
    expect(shouldOfferFirstGame({ ...none, finishedGames: 1 })).toBe(false);
  });

  it('runs tips over an easy practice game, which can be stopped', () => {
    render(<App />);
    fireEvent.click(offer()!);
    expect(screen.getByText(FIRST_GAME_TIPS.draw)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Draw cards' }));
    expect(screen.queryByText(FIRST_GAME_TIPS.draw)).not.toBeInTheDocument();
    expect(screen.getByText(FIRST_GAME_TIPS.play)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Stop tips' }));
    expect(screen.queryByRole('complementary', { name: 'First game tip' })).not.toBeInTheDocument();
  });

  it('can be reopened from the Rules', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rules' }));
    fireEvent.click(screen.getByRole('button', { name: 'Play a guided first game' }));
    expect(screen.getByText(FIRST_GAME_TIPS.draw)).toBeVisible();
  });

  it('only speaks to the player, about their own moment', () => {
    const game = createGame({ seed: 1, players: [{ id: 'p1', name: 'You' }, { id: 'p2', name: 'Bot', controller: 'bot' }] });
    expect(firstGameTip(game, getNextPrompt(game), 'p1')).toBe('draw');
    expect(firstGameTip(game, getNextPrompt(game), 'p2')).toBeNull();
  });
});
