import type { SetupViewModel } from '../types';

/** Stable keys for the five setup seats, so a seat keeps its identity when it moves. */
export const DEFAULT_SEAT_KEYS = ['s1', 's2', 's3', 's4', 's5'];

export function setupSeatKeys(setup: Pick<SetupViewModel, 'seatKeys'>): string[] {
  return setup.seatKeys?.length === DEFAULT_SEAT_KEYS.length ? setup.seatKeys : DEFAULT_SEAT_KEYS;
}

/**
 * Puts the seats in play in a new turn order: each seat's name, controller and bot level move with it.
 * `order` names every seat in play once, top first. Anything else changes nothing and returns null.
 * Seats past the player count stay where they are.
 */
export function reorderSetupSeats(setup: SetupViewModel, order: string[]): SetupViewModel | null {
  const keys = setupSeatKeys(setup);
  const inPlay = keys.slice(0, setup.playerCount);
  if (order.length !== inPlay.length || new Set(order).size !== order.length) return null;
  const from = order.map((key) => inPlay.indexOf(key));
  if (from.some((index) => index < 0)) return null;
  if (from.every((index, position) => index === position)) return null;
  const permute = <T>(values: T[]): T[] => {
    const next = [...values];
    from.forEach((index, position) => {
      next[position] = values[index];
    });
    return next;
  };
  return {
    ...setup,
    seatKeys: permute(keys),
    playerNames: permute(setup.playerNames),
    playerControllers: permute(setup.playerControllers),
    botDifficulties: permute(setup.botDifficulties),
  };
}
