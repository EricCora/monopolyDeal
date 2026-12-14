import { isDeepStrictEqual } from 'node:util';
import { reviewGame, type ReviewOptions } from '../../src/gameReview';
import { inspectReplay, type Prompt } from '../../src/gameReview/replay';
import { chooseVisible } from '../../src/gameReview/policy';
import { actorView } from '../../src/gameReview/visibility';
import { requireCondition } from './metrics';
import { privacyCases } from './recordings';
import { grid } from './synthetic';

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
