// Tiny games with known answers, plus exact (not empirical) grade-frequency
// checks for a fixed n. Nothing in this file learns from a production replay.
import { compare, type Outcome } from '../../src/gameReview/statistics';
import { mean, pairedEvidence, requireCondition, type Pair } from './metrics';

export function toyGames() {
  // A player can take a safe independent 3-in-4 chance or guess a fair hidden bit.
  // Enumerate all deterministic strategies (randomizing cannot improve a maximum).
  const worlds = [0, 1].flatMap(hidden => [0, 1, 2, 3].map(draw => ({ hidden, draw })));
  const safe = mean(worlds.map(w => Number(w.draw < 3)));
  const guesses = [0, 1].map(g => mean(worlds.map(w => Number(w.hidden === g))));
  const blind = Math.max(...guesses);
  const revealed = Math.max(...[0, 1, 2, 3].map(strategy =>
    mean(worlds.map(w => Number(((strategy >> w.hidden) & 1) === w.hidden)))));
  // A later reveal changes belief, not the value of the earlier decision.
  const posterior = mean(worlds.filter(w => w.hidden === 1).map(w => Number(w.hidden === 1)));
  const paired: Pair[] = [[1, 0], [1, 1], [0, 1], [null, 1], [1, null]];
  const censored = pairedEvidence([paired, paired], 1).evidence[0].possible;
  return { safe, blind, revealed, posterior, regret: safe - blind, censored };
}

function choose(n: number, k: number): number {
  let c = 1;
  for (let i = 1; i <= k; i++) c *= (n + 1 - i) / i;
  return c;
}

/** Enumerate *all* triplets (win gained, win lost, no change), including ties.
 * The policies share outcomes here: do not pretend they double the sample.
 * Null assigns equal chance to a gain and a loss, with varying concordance. */
export function exactComparisons(n: number, alternatives = 2) {
  requireCondition(Number.isInteger(n) && n > 0 && n <= 256, 'Invalid number of worlds');
  const scenarios = [
    { gain: 0, loss: 0 }, { gain: 0.05, loss: 0.05 }, { gain: 0.25, loss: 0.25 },
    { gain: 0.5, loss: 0.5 }, { gain: 0.25, loss: 0.15 },
    { gain: 0.4, loss: 0.1 }, { gain: 0.65, loss: 0.05 }, { gain: 1, loss: 0 },
  ].map(x => ({ ...x, supported: 0, worse: 0, covered: 0, probability: 0 }));
  for (let g = 0; g <= n; g++) {
    for (let l = 0; l <= n - g; l++) {
      const played: Outcome[] = Array.from({ length: n }, (_, i) => i < l ? 1 : 0);
      const other: Outcome[] = Array.from({ length: n }, (_, i) => i >= l && i < l + g ? 1 : 0);
      const result = compare('Alternative', { standard: played, pressure: played },
        { standard: other, pressure: other }, alternatives);
      for (const row of scenarios) {
        const { gain, loss } = row;
        const probability = choose(n, g) * choose(n - g, l)
          * gain ** g * loss ** l * (1 - gain - loss) ** (n - g - l);
        row.probability += probability;
        if (result.status === 'supported') row.supported += probability;
        if (result.status === 'worse') row.worse += probability;
        const target = 100 * (gain - loss);
        if (result.low <= target + 1e-9 && result.high >= target - 1e-9) row.covered += probability;
      }
    }
  }
  requireCondition(scenarios.every(x => Math.abs(x.probability - 1) < 1e-9), 'Incomplete enumeration');
  return scenarios;
}
