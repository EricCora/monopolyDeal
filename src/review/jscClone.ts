import type { GameState } from '../engine/types';

// esbuild injects only into the bundled JavaScriptCore evaluator. The rules
// clone plain state, turns and actions. Keep repeated references and undefined
// values intact, including the two debt ledger aliases in No Mercy.
declare function reviewInterrupted(): boolean;
let clones = 0;

export function structuredClone<T>(input: T): T {
  if ((clones++ & 15) === 0 && reviewInterrupted()) throw new Error('Interrupted');
  const seen = new Map<object, unknown>();
  function copy(value: unknown): unknown {
    if (value === null || typeof value !== 'object') return value;
    const previous = seen.get(value);
    if (previous) return previous;
    if (Array.isArray(value)) {
      const result: unknown[] = [];
      seen.set(value, result);
      for (const element of value) result.push(copy(element));
      return result;
    }
    if (Object.getPrototypeOf(value) !== Object.prototype) throw new Error('Unsupported state');
    const result: Record<string, unknown> = {};
    seen.set(value, result);
    for (const key of Object.keys(value)) {
      if (key === '__proto__') throw new Error('Invalid field');
      result[key] = copy((value as Record<string, unknown>)[key]);
    }
    return result;
  }
  // Reducer snapshots dominate rollout allocations. Copy their known shapes
  // directly instead of walking hundreds of scalar IDs and empty lane arrays
  // through the generic object map on *every* move. The replay decoder builds
  // these snapshots itself: each physical card occupies exactly one location.
  // Debts, pending effects and events can alias, so keep them on the graph
  // copier. No changes to the app's reducer or platform structuredClone.
  if (isGameState(input)) {
    const clone: GameState = {
      ...input,
      turn: { ...input.turn },
      drawPile: input.drawPile.slice(),
      discardPile: input.discardPile.slice(),
      history: input.history.length ? copy(input.history) as GameState['history'] : [],
      pending: input.pending ? copy(input.pending) as GameState['pending'] : null,
      players: input.players.map(player => {
        const properties = { ...player.properties };
        for (const color of Object.keys(properties) as (keyof typeof properties)[]) {
          const lane = properties[color];
          properties[color] = lane.length ? lane.map(entry => ({ ...entry })) : [];
        }
        const next = { ...player, hand: player.hand.slice(), bank: player.bank.slice(), properties };
        if (player.debts) next.debts = copy(player.debts) as typeof player.debts;
        if (player.debtsOwed) next.debtsOwed = copy(player.debtsOwed) as typeof player.debtsOwed;
        if (player.debtChips) next.debtChips = copy(player.debtChips) as typeof player.debtChips;
        if (player.debtChipsHeld) next.debtChipsHeld = copy(player.debtChipsHeld) as typeof player.debtChipsHeld;
        return next;
      }),
    };
    if (input.ruleset) clone.ruleset = { ...input.ruleset };
    if (input.statsActions) clone.statsActions = copy(input.statsActions) as GameState['statsActions'];
    return clone as T;
  }
  return copy(input) as T;
}

function isGameState(value: unknown): value is GameState {
  return value != null && typeof value === 'object' && 'deckVersion' in value && value.deckVersion === 'v1'
    && 'players' in value && Array.isArray(value.players);
}
