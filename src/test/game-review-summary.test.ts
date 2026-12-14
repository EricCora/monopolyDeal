import { describe, expect, it } from 'vitest';
import { summarizeReview, type ReviewDecision, type ReviewDetail } from '../gameReview';

const decisions: ReviewDecision[] = [2, 5, 7, 9].map(index => ({
  index, turn: index, kind: 'main', played: 'Play', choices: 3,
}));

const after = { percent: 22, low: 8, high: 45, simulations: 24, censored: 0 };
const losing: ReviewDetail = {
  index: 2, after, best: 0, lossRange: { low: 20, high: 92 },
  alternatives: [
    { label: 'Option A', status: 'supported', delta: 54, low: 31, high: 79, estimate: { ...after, percent: 76 } },
    { label: 'Option B', status: 'uncertain', delta: 3, low: -14, high: 25, estimate: { ...after, percent: 25 } },
  ],
};
const strong: ReviewDetail = {
  index: 5, after, best: null, lossRange: { low: 0, high: 35 },
  alternatives: [
    { label: 'Option A', status: 'worse', delta: -21, low: -35, high: -4, estimate: { ...after, percent: 1 } },
    { label: 'Option B', status: 'uncertain', delta: 6, low: -14, high: 25, estimate: { ...after, percent: 28 } },
  ],
};

describe('Review accuracy is scoped to supported samples', () => {
  it('deduplicates attempts, excludes unasked positions and keeps uncertainty in both directions', () => {
    const summary = summarizeReview(decisions, [strong, losing, losing, { ...losing, index: 83 }], 'conditional');
    expect(summary).toEqual({ accuracy: 70, low: 36, high: 90, evaluated: 2, total: 4 });
    expect(summarizeReview(decisions, [strong], 'conditional').accuracy).toBe(94);
  });

  it('withholds aggregate scores for illustrative, unqualified and unknown tiers', () => {
    for (const tier of [undefined, 'illustrative', 'withhold'] as const) {
      expect(summarizeReview(decisions, [strong, losing], tier)).toEqual({
        accuracy: null, low: 0, high: 100, evaluated: 0, total: 4,
      });
    }
  });

  it('never invents 100% accuracy from missing, uncertain, censored or policy-sensitive results', () => {
    const unknown = { ...losing, alternatives: losing.alternatives.slice(1) };
    const sensitive = { ...strong, alternatives: [strong.alternatives[0], { ...strong.alternatives[1], status: 'sensitive' as const }] };
    const incomplete = { ...losing, index: 7, lossRange: undefined };
    expect(summarizeReview(decisions, [unknown, sensitive, incomplete], 'conditional')).toEqual({
      accuracy: null, low: 0, high: 100, evaluated: 0, total: 4,
    });
  });
});
