import { describe, expect, it } from 'vitest';
import { compare, estimate, pairedRange, type Outcome } from '../gameReview/statistics';

function outcomes(wins: number, losses: number): Outcome[] {
  return [...Array<1>(wins).fill(1), ...Array<0>(losses).fill(0)];
}

describe('Post-match simulation uncertainty', () => {
  it('never equates a finite streak of successful simulations with certainty', () => {
    expect(estimate(outcomes(24, 0))).toMatchObject({ percent: 98, low: 85, high: 100 });
    expect(estimate(outcomes(0, 24))).toMatchObject({ percent: 2, low: 0, high: 15 });
    expect(estimate(outcomes(12, 12))).toMatchObject({ percent: 50, low: 29, high: 71 });
    expect(estimate(outcomes(8, 0)).percent).toBeNull();
    const loss = outcomes(0, 24);
    const win = outcomes(24, 0);
    expect(pairedRange(loss, win, 2)).toMatchObject({ delta: 96, high: 100 });
  });

  it('exposes raw wins, not rounded percent times sample size or guesses for censored or exact claims', () => {
    expect(estimate(outcomes(47, 1))).toMatchObject({ wins: 47, simulations: 48, percent: 97 });
    expect(estimate(outcomes(0, 24))).toMatchObject({ wins: 0, simulations: 24, percent: 2 });
    expect(estimate([null, ...outcomes(23, 0)])).not.toHaveProperty('wins');
    expect(estimate(outcomes(8, 0))).not.toHaveProperty('wins');
    expect(estimate([], 1, 1)).toEqual({ percent: 100, low: 100, high: 100, simulations: 0, censored: 0 });
  });

  it('censors failed continuations and uses a worst/best completion interval', () => {
    const loss = outcomes(0, 24);
    const win = outcomes(24, 0);
    const partial = [...win];
    partial[4] = null;
    const unknown = Array<null>(24).fill(null);
    expect(estimate(partial)).toMatchObject({ percent: null, censored: 1, high: 100 });
    expect(estimate(unknown)).toMatchObject({ percent: null, low: 0, high: 100 });
    expect(pairedRange(unknown, unknown, 1)).toEqual({ delta: null, low: -100, high: 100 });
    expect(pairedRange(loss, partial, 1).low).toBeLessThanOrEqual(pairedRange(loss, win, 1).low);
    const result = compare('Hold', { standard: loss, pressure: loss }, { standard: win, pressure: partial }, 1);
    expect(result.status).toBe('insufficient');
    expect(result.delta).toBeNull();
  });

  it('uses paired outcomes and guards both the comparison family and policy sensitivity', () => {
    const win = outcomes(24, 0);
    const loss = outcomes(0, 24);
    const half = outcomes(12, 12);
    const paired = pairedRange(half, half, 1);
    const opposite = pairedRange(half, [...half].reverse(), 1);
    expect(paired.low).toBeGreaterThan(opposite.low);
    expect(paired.high).toBeLessThan(opposite.high);
    expect(pairedRange(loss, win, 4).low).toBeLessThan(pairedRange(loss, win, 1).low);
    expect(compare('Hold', { standard: loss, pressure: loss }, { standard: win, pressure: win }, 1).status).toBe('supported');
    expect(compare('Hold', { standard: win, pressure: win }, { standard: loss, pressure: loss }, 1).status).toBe('worse');
    expect(compare('Hold', { standard: loss, pressure: win }, { standard: win, pressure: loss }, 1).status).toBe('sensitive');
    expect(compare('Hold', { standard: win, pressure: win }, { standard: win, pressure: win }, 1).status).toBe('uncertain');
  });
});
