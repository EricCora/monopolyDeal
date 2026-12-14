import type { ReviewDecision, ReviewDetail, ReviewQualification, ReviewSummary } from './types';

/**
 * Descriptive player accuracy over decisive, fully simulated choices only.
 * A close alternative is not proof of optimal play: keep its estimated uplift
 * and uncertainty in the score, even if another option is clearly worse.
 * Aggregate simultaneous bounds, not a collection of pointwise 95% bands.
 */
export function summarizeReview(
  decisions: ReviewDecision[], details: ReviewDetail[], qualification: ReviewQualification = 'withhold',
): ReviewSummary {
  const prompts = new Set(decisions.map(decision => decision.index));
  if (qualification !== 'conditional') {
    return { accuracy: null, low: 0, high: 100, evaluated: 0, total: prompts.size };
  }
  const byIndex = new Map(details.map(detail => [detail.index, detail]));
  let evaluated = 0;
  let loss = 0;
  let minLoss = 0;
  let maxLoss = 0;
  for (const index of prompts) {
    const detail = byIndex.get(index);
    if (!detail?.lossRange || detail.after.percent === null) continue;
    const options = detail.alternatives;
    if (!options.some(option => option.status === 'supported' || option.status === 'worse')) continue;
    if (options.some(option => option.delta === null || option.status === 'sensitive' || option.status === 'insufficient')) continue;
    loss += Math.max(0, ...options.map(option => option.delta!));
    minLoss += detail.lossRange.low;
    maxLoss += detail.lossRange.high;
    evaluated++;
  }
  return {
    accuracy: evaluated ? Math.round(100 - loss / evaluated) : null,
    low: evaluated ? Math.floor(100 - maxLoss / evaluated) : 0,
    high: evaluated ? Math.ceil(100 - minLoss / evaluated) : 100,
    evaluated,
    total: prompts.size,
  };
}
