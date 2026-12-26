import { getCardDefinition } from '../cards/catalog';
import { applyAction, isGameOver, PROPERTY_COLORS, type GameState } from '../engine';
import type { GameReplayLog } from '../persistence/replays';

/** Rebuilds each position of a finished game. A move that won't apply ends the replay there. */
function walkReplay(log: GameReplayLog, visit?: (position: GameState) => void): GameState | undefined {
  let last: GameState | undefined;
  let state = log.initial;
  try {
    if (!state.players[state.currentPlayerIndex] || state.players.length < 2 || state.players.length > 5
      || new Set(state.players.map((p) => p.id)).size !== state.players.length
      || !state.turn || !Array.isArray(state.history) || !Array.isArray(log.actions)) return last;
    const known = (card: string) => getCardDefinition(card, state.variant);
    [...state.drawPile, ...state.discardPile].forEach(known);
    for (const player of state.players) {
      [...player.hand, ...player.bank].forEach(known);
      for (const color of PROPERTY_COLORS) player.properties[color].forEach(({ cardId }) => known(cardId));
    }
    last = state;
    visit?.(state);
    for (const action of log.actions) {
      const result = applyAction(state, action);
      if (result.error) break;
      state = result.state;
      last = state;
      visit?.(state);
    }
  } catch {
    // Malformed locally stored data: never hand an unsafe position to the table.
    return last;
  }
  return last;
}

export function replayPositions(log: GameReplayLog): GameState[] {
  const positions: GameState[] = [];
  walkReplay(log, (state) => positions.push(state));
  return positions;
}

export function finalReplayPosition(log: GameReplayLog): GameState | undefined {
  return walkReplay(log);
}

/** The recorded draw step for the sole human's turn in a complete local replay. */
export function retryTurnStart(positions: GameState[], actionCount: number, index: number): GameState | null {
  const current = positions[index];
  const last = positions.at(-1);
  if (!current || !last || positions.length !== actionCount + 1 || !isGameOver(last).done || isGameOver(current).done) return null;
  const humans = current.players.filter((player) => player.controller !== 'bot');
  if (humans.length !== 1 || current.players[current.currentPlayerIndex]?.id !== humans[0].id) return null;
  for (let step = index; step >= 0 && positions[step].turnCount === current.turnCount; step -= 1) {
    const state = positions[step];
    if (state.turn.phase === 'draw' && !state.pending) return state;
  }
  return null;
}
