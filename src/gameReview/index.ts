import { inspectReplay } from './replay';
import { evaluate } from './rollout';
import type { ReviewRequest, ReviewResult } from './types';

export type { Alternative, Estimate, ReviewDecision, ReviewDetail, ReviewOptions, ReviewPosition, ReviewRequest, ReviewResult, ReviewSummary } from './types';
export { summarizeReview } from './summary';

/** Local, post-match only. Call in a worker. The result is safe to display without a replay or engine context. */
export function reviewGame(request: ReviewRequest): ReviewResult {
  const unavailable: ReviewResult = { version: 1, status: 'unavailable', decisions: [] };
  try {
    const replay = inspectReplay(request);
    if (!replay) return unavailable;
    const result: ReviewResult = { version: 1, status: 'ready', decisions: replay.decisions };
    const { index, options } = request;
    if (index === undefined) return result;
    if (replay.terminal !== undefined) {
      const percent = replay.terminal ? 100 : 0;
      result.position = { index, before: { percent, low: percent, high: percent, simulations: 0, censored: 0 }, terminal: true };
      return result;
    }
    if (!replay.prompt) return { ...unavailable, status: 'unsupported' };
    return { ...result, ...evaluate(replay.prompt, index, options) };
  } catch {
    // Neither rule error text nor the recorded input can cross this boundary.
    return unavailable;
  }
}
