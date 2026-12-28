import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { applyAction, createGame, getLegalActions } from '../engine';
import type { GameState } from '../engine';
import { saveActiveGame } from '../persistence/storage';
import { loadActiveGame } from '../persistence/storage';
import { autoAccept, skipNotice } from '../ui/table/autoAccept';

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

// The same cases as DealKit's SkipAcceptTests.
function attacked({ hand = [] as string[], otherIsBot = true, third = false } = {}): GameState {
  const game = createGame({
    seed: 13,
    players: [
      { id: 'p1', name: 'You', controller: 'human' },
      { id: 'p2', name: 'House Bot', controller: otherIsBot ? 'bot' : 'human', botDifficulty: 'easy' },
      ...(third ? [{ id: 'p3', name: 'Ann', controller: 'human' as const }] : []),
    ],
  });
  game.turn = { phase: 'action', playsUsed: 0, doubleRentMultiplier: 1, endingTurn: false };
  game.currentPlayerIndex = 1;
  game.players[1].hand = ['sly_deal#1'];
  game.players[0].hand = hand;
  game.players[0].properties.red = [{ cardId: 'red_1#1', assignedColor: 'red' }];
  return applyAction(game, { type: 'play_action', playerId: 'p2', cardId: 'sly_deal#1', targetPlayerId: 'p1' }).state;
}

const skip = (game: GameState) => autoAccept(game, 'p1', getLegalActions(game, 'p1'));

describe('when Accept is skipped', () => {
  it('only when every other player is a bot and accepting is the only move', () => {
    expect(skip(attacked())?.action).toMatchObject({ type: 'counter_response', useJustSayNo: false });
    expect(skip(attacked({ hand: ['just_say_no#1'] }))).toBeNull();
    expect(skip(attacked({ otherIsBot: false }))).toBeNull();
    expect(skip(attacked({ third: true }))).toBeNull();
    const school = attacked();
    delete school.players[1].controller;
    expect(skip(school)).toBeNull();
    expect(autoAccept(attacked(), 'p2', [])).toBeNull();
  });

  it('says what happened', () => {
    const game = attacked();
    if (game.pending?.kind !== 'counter') throw new Error('no counter');
    expect(skipNotice(game, game.pending.payload, 'p1')).toBe('House Bot played Sly Deal on you.');
  });
});

const accept = () => screen.queryByRole('button', { name: /^Accept/ });
const history = () => loadActiveGame()?.gameState.history.filter((event) => event.type === 'counter').length;

describe('the skipped Accept at the table', () => {
  it('shows what happened, then accepts once', () => {
    saveActiveGame(attacked(), 'practice');
    vi.useFakeTimers();
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    expect(accept()).not.toBeInTheDocument();
    expect(document.querySelector('.skip-notice')).toHaveTextContent('House Bot played Sly Deal on you.');
    expect(history()).toBe(0);
    act(() => { vi.advanceTimersByTime(900); });
    act(() => { vi.advanceTimersByTime(250); }); // the autosave
    expect(history()).toBe(1);
    act(() => { vi.advanceTimersByTime(2000); });
    expect(history()).toBe(1);
  });

  it('names what was taken once the bot has picked it', () => {
    saveActiveGame(attacked(), 'practice');
    vi.useFakeTimers();
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    const notice = () => document.querySelector('.skip-notice')?.textContent ?? '';
    for (let step = 0; step < 40 && !notice().includes('took your'); step += 1) act(() => { vi.advanceTimersByTime(100); });
    expect(notice()).toBe('House Bot took your Red property.');
  });

  it('asks as before when another person is playing', () => {
    saveActiveGame(attacked({ third: true }), 'practice');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /continue/i }));
    const reveal = screen.queryByRole('button', { name: /reveal turn/i });
    if (reveal) fireEvent.click(reveal);
    expect(accept()).toBeInTheDocument();
  });
});
