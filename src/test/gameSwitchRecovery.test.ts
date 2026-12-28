import { beforeEach, expect, it, vi } from 'vitest';
import { applyAction, createGame, type GameState } from '../engine';
import { recoverSwitch, switchGame } from '../persistence/gameSwitch';
import { loadActiveGame, loadSavedGames, saveActiveGame } from '../persistence/storage';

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
