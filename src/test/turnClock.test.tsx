import { act, fireEvent, render, screen, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '../App';
import { applyAction, createGame } from '../engine';
import { loadActiveGame, saveActiveGame, upsertSavedGameSlot } from '../persistence/storage';

function seedSpeedGame() {
  const initial = createGame({ seed: 7, players: [
    { id: 'p1', name: 'You', controller: 'human' },
    { id: 'p2', name: 'House Bot', controller: 'bot' },
  ] });
  const playerId = initial.players[initial.currentPlayerIndex].id;
  const game = applyAction(initial, { type: 'draw_cards', playerId }).state;
  saveActiveGame(game, 'practice');
  localStorage.setItem('monopolyDeal.localMatch.v1', JSON.stringify({ gameCreatedAt: game.createdAt, speed: true, speedSeconds: 30, series: null }));
  return game;
}

const clock = () => screen.getAllByRole('timer')[0].getAttribute('aria-label');
const pass = (seconds: number) => act(() => { vi.advanceTimersByTime(seconds * 1000); });
const click = (name: RegExp) => fireEvent.click(screen.getAllByRole('button', { name })[0]);
const resumeSaved = () => click(/continue|resume/i);

const goHome = () => { click(/^game menu$/i); click(/^home$/i); };

beforeEach(() => { localStorage.clear(); vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('keeps the time that was left through a long pause, and does not time out on resume', () => {
  const game = seedSpeedGame();
  render(<App />);
  resumeSaved();
  pass(5);
  click(/^pause$/i);
  pass(100);
  expect(clock()).toBe('0:25 left this turn');
  click(/resume game/i);
  pass(1);
  expect(clock()).toBe('0:24 left this turn');
  expect(loadActiveGame()?.gameState.history.length).toBe(game.history.length);
});

it('keeps the time that was left after the app is closed while paused', () => {
  seedSpeedGame();
  render(<App />);
  resumeSaved();
  pass(5);
  click(/^pause$/i);
  cleanup();
  pass(100);
  render(<App />);
  resumeSaved();
  expect(clock()).toBe('0:25 left this turn');
  click(/resume game/i);
  pass(1);
  expect(clock()).toBe('0:24 left this turn');
});

it('starts a new game’s turn clock after the opening deal', () => {
  render(<App />);
  click(/practice vs bots/i);
  click(/classic, easy/i);
  pass(1.3);
  expect(clock()).toBe('This turn has taken 0:00');
});

it('gives a different game its own clock, and stops this one while the player is on Home', () => {
  const first = seedSpeedGame();
  const second = { ...structuredClone(first), createdAt: first.createdAt + 1000 };
  upsertSavedGameSlot({ name: 'Second', gameState: second, matchMode: 'practice', match: { speed: true, speedSeconds: 30, series: null } });
  render(<App />);
  resumeSaved();
  pass(20);
  expect(clock()).toBe('0:10 left this turn');
  goHome();
  pass(100);
  resumeSaved();
  expect(clock()).toBe('0:10 left this turn');
  goHome();
  click(/saved games/i);
  click(/^(load|resume|continue|play)/i);
  expect(clock()).toBe('0:30 left this turn');
});

it('keeps the table on screen when the browser has no room for an autosave', () => {
  seedSpeedGame();
  render(<App />);
  const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key: string) => {
    if (key.includes('activeGame')) throw new Error('quota');
  });
  resumeSaved();
  expect(screen.getAllByRole('timer').length).toBeGreaterThan(0);
  spy.mockRestore();
});
