import { beforeEach, expect, it, vi } from 'vitest';
import { applyAction, createGame, type GameState } from '../engine';
import { recoverSwitch, switchGame } from '../persistence/gameSwitch';
import { loadActiveGame, loadSavedGames, saveActiveGame, upsertSavedGameSlot } from '../persistence/storage';

function newGame(seed: number) {
  const game = createGame({ seed, players: [
    { id: 'p1', name: 'You', controller: 'human' },
    { id: 'p2', name: 'House Bot', controller: 'bot' },
  ] });
  game.createdAt = seed * 1000;
  return game;
}

function played(game: GameState) {
  return applyAction(game, { type: 'draw_cards', playerId: game.players[game.currentPlayerIndex].id }).state;
}

beforeEach(() => localStorage.clear());

it('finishes a switch that was cut off between the two files', () => {
  const current = played(newGame(1));
  const next = newGame(2);
  saveActiveGame(current, 'practice');
  const realSet = Storage.prototype.setItem;
  const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
    if (key.includes('activeGame')) throw new Error('killed');
    realSet.call(this, key, value);
  });
  expect(() => switchGame({ gameState: next, matchMode: 'practice', fresh: true })).toThrow();
  spy.mockRestore();
  expect(recoverSwitch()).toBe(true);
  expect(loadActiveGame()?.gameState.createdAt).toBe(next.createdAt);
  expect(loadSavedGames().slots.map(slot => slot.gameState.createdAt)).toEqual([current.createdAt]);
});

it('takes a parked game back out of the list when it is loaded, so switching never piles up copies', () => {
  saveActiveGame(played(newGame(1)), 'practice');
  switchGame({ gameState: newGame(2), matchMode: 'practice', fresh: true });
  saveActiveGame(played(loadActiveGame()!.gameState), 'practice');
  for (let round = 0; round < 6; round++) {
    const slot = loadSavedGames().slots[0];
    switchGame({ ...slot, exchangeId: slot.id });
    saveActiveGame(played(loadActiveGame()!.gameState), 'practice');
    expect(loadSavedGames().slots.length).toBe(1);
  }
});

function failWritesTo(name: string) {
  const realSet = Storage.prototype.setItem;
  return vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
    if (key.includes(name)) throw new Error('quota');
    realSet.call(this, key, value);
  });
}

it('never replays a failed switch over moves made since', () => {
  vi.useFakeTimers({ now: 5_000_000 });
  try {
    saveActiveGame(played(newGame(1)), 'practice');
    switchGame({ gameState: newGame(2), matchMode: 'practice', fresh: true });
    saveActiveGame(played(newGame(2)), 'practice');
    const [parked] = loadSavedGames().slots;
    const spy = failWritesTo('activeGame');
    expect(() => switchGame({ ...parked, exchangeId: parked.id })).toThrow();
    spy.mockRestore();
    // The table stayed on game 2, and the player went on with it.
    vi.advanceTimersByTime(1000);
    const later = played(newGame(2));
    later.turnCount = 9;
    saveActiveGame(later, 'practice');
    expect(recoverSwitch()).toBe(true);
    expect(loadActiveGame()?.gameState.turnCount).toBe(9);
    expect(loadSavedGames().slots.map(slot => slot.gameState.createdAt)).toEqual([1000]);
  } finally {
    vi.useRealTimers();
  }
});

it('does not block every new game after an unreadable switch', () => {
  localStorage.setItem('monopolyDeal.gameSwitch.v1', '{broken');
  expect(recoverSwitch()).toBe(true);
  switchGame({ gameState: newGame(2), matchMode: 'practice', fresh: true });
  expect(loadActiveGame()?.gameState.createdAt).toBe(2000);
});

it('keeps a best-of-3 score even before the next game has a move', () => {
  const next = newGame(1);
  saveActiveGame(next, 'hot_seat');
  localStorage.setItem('monopolyDeal.localMatch.v1', JSON.stringify({
    gameCreatedAt: next.createdAt, speed: false, series: { bestOf: 3, wins: { p1: 1 }, gameNumber: 2 },
  }));
  switchGame({ gameState: newGame(2), matchMode: 'practice', fresh: true });
  expect(loadSavedGames().slots.map(slot => slot.match?.series?.wins)).toEqual([{ p1: 1 }]);
});

it('does not park a second copy of a game that is already saved as it stands', () => {
  const saved = played(newGame(1));
  upsertSavedGameSlot({ name: 'Mine', gameState: saved, matchMode: 'practice' });
  for (let round = 0; round < 6; round++) switchGame(loadSavedGames().slots[0]);
  switchGame({ gameState: newGame(2), matchMode: 'practice', fresh: true });
  expect(loadSavedGames().slots.map(slot => slot.name)).toEqual(['Mine']);
});
