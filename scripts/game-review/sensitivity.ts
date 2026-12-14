// Supplement only. Compare the *same* actions and visible prompts with all
// simulated seats following either continuation model. This is not a second
// calibration set, nor an opportunity to select moves on the release split.
import { inspectReplay } from '../../src/gameReview/replay';
import { continuation, evaluate } from '../../src/gameReview/rollout';
import { compare, comparisonRange, estimate, type Trials } from '../../src/gameReview/statistics';
import { mean, randomStream, requireCondition } from './metrics';
import { reviewCase } from './recordings';
import { cellId, grid } from './synthetic';

const worlds = 24;
const attempts = 8;
const trials = (): Trials => ({ standard: [], pressure: [] });

export function sensitivity() {
  const ledger: Record<string, number> = {};
  function add(k: string, n = 1) { ledger[k] = (ledger[k] ?? 0) + n; }
  const playedGap: number[] = [];
  const advantageGap: number[] = [];
  const cells = grid.map(cell => {
    let completed = 0;
    for (let i = 0; i < attempts; i++) {
      add('attempts');
      const input = reviewCase(cell, 'control', 700 + i);
      if (typeof input === 'string') { add(input); continue; }
      const prompt = inspectReplay(input.request)?.prompt;
      if (!prompt || !prompt.choices.length) { add('unavailable'); continue; }
      // Use the fixed, pre-simulation shortlist. Do not choose whichever option
      // has the largest gap or the most convincing evidence after the fact.
      const probe = evaluate(prompt, input.request.index!, { worlds: 1, maxSteps: 1 });
      const label = probe.detail?.alternatives[0]?.label;
      const alt = prompt.choices.find(candidate => candidate.label === label);
      requireCondition(alt && alt !== prompt.choices[0], 'Missing distinct alternative');
      const a = trials();
      const b = trials();
      // Fresh, paired randomness for policy variation and any later refills.
      const stream = randomStream(11000000 + cellId(cell) * 10000 + i);
      for (let w = 0; w < worlds; w++) {
        const state = prompt.sample(w);
        const key = Math.floor(stream() * 2 ** 32);
        for (const model of ['standard', 'pressure'] as const) {
          for (const [out, choice] of [[a, prompt.choices[0]], [b, alt]] as const) {
            const result = state ? continuation(state, prompt.viewer, prompt.eventCount, key, model,
              cell.seats > 3 ? 512 : 384, choice.action) : null;
            out[model].push(result);
            add('runs');
            if (result === null) add('censored');
          }
        }
      }
      const comparison = compare('Alternative', a, b, 2);
      add(comparison.status);
      const x = comparisonRange(a, b, 'standard', 2).delta;
      const y = comparisonRange(a, b, 'pressure', 2).delta;
      if (x === null || y === null) {
        requireCondition(comparison.status === 'insufficient', 'Censored comparison not withheld');
        continue;
      }
      const gap = Math.abs(x - y);
      playedGap.push(Math.abs(estimate(a.standard).percent! - estimate(a.pressure).percent!));
      advantageGap.push(gap);
      if (gap > 15) add('largeDifference');
      if (x * y < 0) add('pointSignFlip');
      if (comparison.status === 'supported' || comparison.status === 'worse') {
        requireCondition(x * y > 0, 'Definite sign changed under pressure');
        if (gap > 15) add('definiteSignWithLargeDifference');
      }
      completed++;
    }
    return { ...cell, completed };
  });
  return { worlds, cells, ledger, meanPlayedGapPoints: mean(playedGap), meanAdvantageGapPoints: mean(advantageGap) };
}
