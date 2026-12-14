import { describe, expect, it } from 'vitest';
import { compare, comparisonRange, type Outcome, type Trials } from '../../src/gameReview/statistics';
import { exactComparisons } from './oracle';

describe('independent cross-policy checks on the actual comparison method', () => {
  for (const n of [24, 48]) {
    const zeros: Outcome[] = Array(n).fill(0);
    const ones: Outcome[] = Array(n).fill(1);
    const half: Outcome[] = ones.map((_, i) => i % 2 === 0 ? 1 : 0);
    const base: Trials = { standard: zeros, pressure: zeros };

    it('protects the null and gives more power to a 60-point shift than a 30-point shift at n=' + n, () => {
      const grid = exactComparisons(n);
      for (const row of grid) {
        expect(row.covered).toBeGreaterThanOrEqual(0.95);
        if (row.gain === row.loss) expect(row.supported + row.worse).toBeLessThan(0.05);
      }
      expect(grid[6].supported).toBeGreaterThan(grid[5].supported);
    });

    it('distinguishes a robust sign from the uncertain size of a large improvement at n=' + n, () => {
      const other: Trials = { standard: ones, pressure: half };
      const a = comparisonRange(base, other, 'standard', 2);
      const b = comparisonRange(base, other, 'pressure', 2);
      const displayed = compare('Option', base, other, 2);
      expect(a.delta! - b.delta!).toBeGreaterThan(40);
      expect(displayed.status).toBe('supported');
      expect(displayed.low).toBeGreaterThan(0);
      expect(displayed.low).toBe(Math.min(a.low, b.low));
      expect(displayed.high).toBe(Math.max(a.high, b.high));
      expect(displayed.delta).toBe(a.delta);
      // Stronger match-wise bounds, not the point estimate, determine awards.
      const match = comparisonRange(base, other, 'pressure', 2 * 65);
      expect(match.low).toBeLessThanOrEqual(b.low);
      expect(match.high).toBeGreaterThanOrEqual(b.high);
    });

    it('abstains on opposite policy conclusions and censoring, including the proof path at n=' + n, () => {
      const old: Trials = { standard: zeros, pressure: ones };
      const other: Trials = { standard: ones, pressure: zeros };
      const split = compare('Option', old, other, 2);
      expect(split.status).toBe('sensitive');
      expect(split.low).toBeLessThan(0);
      expect(split.high).toBeGreaterThan(0);
      const proof: Trials = { standard: [], pressure: [], terminal: 1 };
      const incomplete: Trials = { standard: zeros, pressure: [null, ...zeros.slice(1)] };
      const stopped = compare('Option', incomplete, proof, 2);
      expect(stopped.status).toBe('insufficient');
      expect(stopped.delta).toBeNull();
      expect(compare('Option', { ...proof, terminal: 0 }, proof, 2)).toMatchObject({
        low: 100, high: 100, delta: 100, status: 'supported',
      });
    });
  }
});
