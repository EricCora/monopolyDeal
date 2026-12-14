import { isDeepStrictEqual } from 'node:util';
import { getNextPrompt } from '../../src/engine';
import { actionAsRecorded } from '../../src/engine/drawPick';
import { withoutDraw } from '../../src/gameReview/choices';
import { reviewGame, type ReviewOptions } from '../../src/gameReview';
import { inspectReplay, type Prompt } from '../../src/gameReview/replay';
import { chooseVisible } from '../../src/gameReview/policy';
import { actorView } from '../../src/gameReview/visibility';
import { randomStream, requireCondition } from './metrics';
import { privacyCases, recording, reviewCase } from './recordings';
import { advance, cellId, followUp, grid, play } from './synthetic';

// Equality of every deterministic input to evaluate(), including each sampled
// continuation world, is stronger (and cheaper) than equality of rounded grades.
function identicalPrompts(left: Prompt, right: Prompt, worlds: number) {
  const { sample: a, ...staticA } = left;
  const { sample: b, ...staticB } = right;
  if (!isDeepStrictEqual(staticA, staticB)) return false;
  for (let i = 0; i < worlds; i++) {
    const x = a(i);
    const y = b(i);
    if (!x || !y || !isDeepStrictEqual(x, y)) return false;
  }
  return true;
}

export function privacy(pairs = 100, options: ReviewOptions = {}) {
  const cells = [];
  for (const cell of grid) {
    const stats = { ...cell, paired: 0, skipped: 0, differentWinner: 0, publicChecks: 0, actorChecks: 0 };
    const distinct = new Set<string>();
    for (let t = 0; t < pairs + 20 && stats.paired < pairs; t++) {
      const pair = privacyCases(cell, t);
      if (!pair) { stats.skipped++; continue; }
      const [a, b] = pair.map(request => inspectReplay(request)?.prompt);
      requireCondition(a && b, 'Valid completed record rejected');
      requireCondition(identicalPrompts(a, b, options.worlds ?? 24), 'Unseen order changed a forecast input');
      // Positive control: changing *observable* cards must change sampled worlds.
      const sample = a.sample(0);
      requireCondition(sample && a.choices.length > 1, 'Expected a scorable prompt');
      distinct.add(JSON.stringify(sample.players[0].hand));
      const twin = structuredClone(sample);
      const hidden = twin.players.at(-1)!.hand;
      [hidden[0], twin.drawPile[0]] = [twin.drawPile[0], hidden[0]];
      for (const policy of ['standard', 'pressure'] as const) {
        const x = chooseVisible(actorView(sample, a.viewer), a.viewer, policy, 0.123);
        const y = chooseVisible(actorView(twin, a.viewer), a.viewer, policy, 0.123);
        requireCondition(x && y && isDeepStrictEqual(x, y), 'Same actor observation changed the policy');
        stats.actorChecks++;
      }
      // Exercise the actual public boundary at full work once per cell in addition
      // to the structural comparison on every pair. Never serialize a private input.
      if (!stats.publicChecks) {
        const [x, y] = pair.map(request => reviewGame({ ...request, options }));
        requireCondition(x.status === 'ready' && x.detail && isDeepStrictEqual(x, y), 'Public review disagreed');
        const result = JSON.stringify(x);
        requireCondition(!result.includes('Synthetic') && !result.includes('synthetic-evaluation')
          && !result.includes('__hidden__') && !/#\d/.test(result), 'Review returned private metadata');
        stats.publicChecks++;
      }
      if (pair[0].source.winnerId !== pair[1].source.winnerId) stats.differentWinner++;
      stats.paired++;
    }
    requireCondition(stats.paired === pairs && distinct.size === pairs, 'Missing distinct positive controls');
    cells.push(stats);
  }
  return cells;
}

// Reverse only the unconsumed portion. A past effect may draw without a
// named pick, so reversing the used part can invalidate an otherwise valid
// prefix. Force the same choice without its own future draw annotation.
// Check an actual bot at a main prompt as well as the reviewing player.
export function laterPrivacy(pairs = 8) {
  return grid.map(cell => {
    const stats = { ...cell, paired: 0, rejected: 0, futureDrawChanged: 0, differentWinner: 0, botChecks: 0 };
    for (let i = 0; i < pairs + 12 && stats.paired < pairs; i++) {
      const fixture = reviewCase(cell, 'control', 300 + i);
      if (typeof fixture === 'string') { stats.rejected++; continue; }
      const { request, viewer } = fixture;
      const { log, index } = request;
      const actions = log.actions.slice(0, index);
      const original = actions.reduce(advance, log.initial);
      const remaining = original.drawPile.length;
      requireCondition(remaining >= 2 && isDeepStrictEqual(original.drawPile, log.initial.drawPile.slice(0, remaining)),
        'Expected an intact, unrecycled synthetic prefix');
      const initial = structuredClone(log.initial);
      initial.drawPile = [...original.drawPile].reverse().concat(initial.drawPile.slice(remaining));
      let state = initial;
      let checkedBot = false;
      for (const action of actions) {
        const prompt = getNextPrompt(state);
        if (!checkedBot && prompt.kind === 'main' && prompt.playerId !== state.players[viewer].id
          && state.drawPile.length && state.players[viewer].hand.length) {
          const other = structuredClone(state);
          const hidden = other.players[viewer].hand;
          [hidden[0], other.drawPile[0]] = [other.drawPile[0], hidden[0]];
          const x = actorView(state, prompt.playerId);
          const y = actorView(other, prompt.playerId);
          requireCondition(isDeepStrictEqual(x, y), 'Bot observation included private information');
          for (const policy of ['standard', 'pressure'] as const) {
            const a = chooseVisible(x, prompt.playerId, policy, 0.12);
            const b = chooseVisible(y, prompt.playerId, policy, 0.12);
            requireCondition(a && isDeepStrictEqual(a, b), 'Bot choice changed under hidden perturbation');
          }
          checkedBot = true;
        }
        state = advance(state, action);
      }
      requireCondition(isDeepStrictEqual(state.drawPile, [...original.drawPile].reverse())
        && isDeepStrictEqual(actorView(original, original.players[viewer].id), actorView(state, state.players[viewer].id)),
        'Perturbation did not preserve the visible prefix');
      const old = log.actions[index!];
      const forced = withoutDraw(old);
      const next = advance(state, forced);
      const updated = actionAsRecorded(state, next, forced);
      actions.push(updated);
      const random = randomStream(12000000 + cellId(cell) * 10000 + i);
      const future = play(next, viewer, 'symmetric', random, followUp, actions);
      if (!checkedBot || !future.state.winnerId) { stats.rejected++; continue; }
      const twin = recording(initial, actions, future.state, index!);
      const a = inspectReplay(request)?.prompt;
      const b = inspectReplay(twin)?.prompt;
      requireCondition(a && b && identicalPrompts(a, b, 48), 'Later forecast input leaked hidden information');
      stats.botChecks += 2;
      if (!isDeepStrictEqual(old, updated)) stats.futureDrawChanged++;
      if (request.source.winnerId !== twin.source.winnerId) stats.differentWinner++;
      stats.paired++;
    }
    requireCondition(stats.paired === pairs, 'Insufficient later controls');
    return stats;
  });
}
