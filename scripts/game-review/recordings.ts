// A synthetic, complete, local replay is the only input to the release benchmark.
// Never read a saved match. Keep the log inside this process, including on failure.
import { getLegalActions, getNextPrompt, shuffle, type Action, type GameState } from '../../src/engine';
import { actionAsRecorded } from '../../src/engine/drawPick';
import type { ReviewRequest } from '../../src/gameReview';
import { randomStream, requireCondition } from './metrics';
import { advance, cellId, choose, followUp, observation, opening, play, strength, type Cell } from './synthetic';

type TestSplit = 'control' | 'review';

// The opening shuffler is linear in its integer input. Scramble successive indices
// with a four-round Feistel permutation, cycle-walking to stay inside the split.
function permute(index: number) {
  let x = index;
  do {
    let l = x >> 7;
    let r = x & 127;
    for (let round = 0; round < 4; round++) {
      const f = Math.floor(randomStream(9200000 + round * 128 + r)() * 128);
      [l, r] = [r, l ^ f];
    }
    x = l * 128 + r;
  } while (x >= 10000);
  return x;
}

export function recording(initial: GameState, actions: Action[], finished: GameState, index: number): ReviewRequest {
  requireCondition(finished.winnerId && finished.turn.phase === 'finished', 'Unfinished recording');
  const viewer = initial.players.find(p => p.controller === 'human');
  requireCondition(viewer, 'Missing viewer');
  return {
    log: { initial, actions }, index,
    source: {
      id: 'synthetic-evaluation', surface: 'local', mode: 'practice', variant: initial.variant,
      players: initial.players.map(p => p.name), winnerId: finished.winnerId,
      viewerWon: finished.winnerId === viewer.id, turnCount: finished.turnCount,
      startedAt: initial.createdAt, endedAt: initial.createdAt + 1000, durationSec: 1, actionsByType: {},
    },
  };
}

/** One prompt per synthetic deal, picked on its prefix alone. The prompt is
 * played by Easy. All seats then follow the same held-out mixture, including
 * the viewer; unlike the reference study the viewer has no privileged policy. */
export function reviewCase(cell: Cell, split: TestSplit, i: number) {
  const viewer = i % cell.seats;
  const initial = opening(cell, split, permute(i), viewer);
  const actor = initial.players[viewer].id;
  const random = randomStream((split === 'review' ? 6000000 : 5000000) + cellId(cell) * 10000 + i);
  const actions: Action[] = [];
  let state = initial;
  for (let step = 0; step < 256 && !state.winnerId; step++) {
    const prompt = getNextPrompt(state);
    const action = choose(state, viewer, 'mixed', random);
    if (state.turnCount > 2 * cell.seats && prompt.kind === 'main' && prompt.playerId === actor) {
      const view = observation(state, actor);
      const legal = getLegalActions(view, actor);
      if (legal.length > 1) {
        const index = actions.length;
        const next = advance(state, action);
        actions.push(actionAsRecorded(state, next, action));
        const future = play(next, viewer, 'symmetric', random, followUp - 1, actions);
        if (!future.state.winnerId) return 'unfinished';
        return { request: recording(initial, actions, future.state, index), features: strength(view), viewer };
      }
    }
    const next = advance(state, action);
    actions.push(actionAsRecorded(state, next, action));
    state = next;
  }
  return state.winnerId ? 'earlyFinish' : 'noPrompt';
}

/** Keep the viewer’s opening hand, first draw and action. Permute all other
 * opening cards, then generate new valid logs, outcomes and future actions. */
export function privacyCases(cell: Cell, index: number) {
  const base = opening(cell, 'control', 1000 + index, 0);
  const random = randomStream(7000000 + cellId(cell) * 10000 + index);
  const other = structuredClone(base);
  const pool = shuffle([...other.drawPile.slice(0, -2), ...other.players.slice(1).flatMap(p => p.hand)], random);
  for (const player of other.players.slice(1)) player.hand = pool.splice(0, player.hand.length);
  other.drawPile = [...pool, ...base.drawPile.slice(-2)];
  const pair: ReviewRequest[] = [];
  for (const initial of [base, other]) {
    const actions: Action[] = [];
    const future = play(initial, 0, 'mixed', random, followUp, actions);
    if (!future.state.winnerId) return;
    pair.push(recording(initial, actions, future.state, 1));
  }
  return pair;
}
