// Deliberately constructed stress cases. Not forecasts for a representative
// player or evidence about how often this error occurs in ordinary play.
import { isDeepStrictEqual } from 'node:util';
import { actionAsRecorded } from '../../src/engine/drawPick';
import { getNextPrompt, type Action } from '../../src/engine';
import { reviewGame } from '../../src/gameReview';
import { randomStream, requireCondition } from './metrics';
import { recording } from './recordings';
import { advance, cellId, choose, followUp, grid, opening, play, type Cell } from './synthetic';

// Intercept a normal game just before a publicly provable win (property or Wild).
// Make two valid recordings from the same prefix: take it, or end the turn.
function tactic(cell: Cell, i: number) {
  const initial = opening(cell, 'control', 3000 + i, 0);
  const random = randomStream(8000000 + cellId(cell) * 10000 + i);
  const actions: Action[] = [];
  let state = initial;
  while (!state.winnerId && actions.length < followUp) {
    const action = choose(state, 0, 'mixed', random);
    const next = advance(state, action);
    if (next.winnerId === action.playerId && getNextPrompt(state).kind === 'main'
      && (action.type === 'play_property' || action.type === 'move_wild')) {
      // Controller annotations do not affect transitions. Give the review to
      // this seat only, without changing any hidden cards or prefix actions.
      const viewer = initial.players.findIndex(p => p.id === action.playerId);
      const annotated = structuredClone(initial);
      for (const [seat, p] of annotated.players.entries()) p.controller = seat === viewer ? 'human' : 'bot';
      const pass: Action = { type: 'pass_turn', playerId: action.playerId };
      const suffix = [...actions, pass];
      const later = play(advance(state, pass), viewer, 'mixed', random, followUp - actions.length, suffix);
      if (!later.state.winnerId) return;
      return {
        taken: recording(annotated, [...actions, action], next, actions.length),
        passed: recording(annotated, suffix, later.state, actions.length),
      };
    }
    actions.push(actionAsRecorded(state, next, action));
    state = next;
  }
}

export function tactics(perCell = 6) {
  return grid.map(cell => {
    const stats = { ...cell, attempts: 0, constructed: 0, unavailable: 0, abstained: 0, compared: 0,
      winOffered: 0, supported: 0, blunder: 0, stillWon: 0, proven: 0 };
    while (stats.constructed < perCell && stats.attempts < 5 * perCell) {
      const pair = tactic(cell, stats.attempts++);
      if (!pair) continue;
      stats.constructed++;
      const win = reviewGame(pair.taken);
      const pass = reviewGame(pair.passed);
      if (!win.detail || !pass.detail) { stats.unavailable++; continue; }
      requireCondition(isDeepStrictEqual(win.position, pass.position), 'Recorded action changed pre-action forecast');
      requireCondition(win.detail.best === null && win.detail.award !== 'blunder'
        && pass.detail.award !== 'brilliant', 'Reversed immediate-win comparison');
      const played = win.detail.after;
      requireCondition(played.high === 100 && played.low === 100 && played.censored === 0
        && played.percent === 100 && played.simulations === 0,
        'Failed to recognize an immediate winning line');
      stats.proven++;
      const label = win.decisions.find(d => d.index === pair.taken.index)?.played;
      const other = pass.detail.alternatives.find(a => a.label === label);
      if (!other) continue;
      stats.winOffered++;
      requireCondition(other.estimate.percent === played.percent && other.status !== 'worse', 'Mislabeled winning option');
      if (other.delta === null) { stats.abstained++; continue; }
      stats.compared++;
      if (other.status === 'supported') stats.supported++;
      if (pass.detail.award === 'blunder') stats.blunder++;
      if (pair.passed.source.viewerWon) stats.stillWon++;
    }
    return stats;
  });
}
