// Exploratory UX check: do full-length games yield supported conclusions at
// ordinary settings? Use consecutive control deals, not highlights, and never
// count dependent turns as independent games for predictive validation.
import type { Action } from '../../src/engine';
import { reviewGame, summarizeReview, type ReviewDetail } from '../../src/gameReview';
import { latency, randomStream, requireCondition } from './metrics';
import { recording } from './recordings';
import { followUp, grid, opening, play } from './synthetic';

export function matches(games = 8) {
  const timings: number[] = [];
  const cell = grid[0];
  const records = [];
  let unfinished = 0;
  for (let i = 0; i < games; i++) {
    const viewer = i % 2;
    const initial = opening(cell, 'control', 9000 + i, viewer);
    const actions: Action[] = [];
    const future = play(initial, viewer, 'symmetric', randomStream(13000000 + i), followUp, actions);
    if (!future.state.winnerId) { unfinished++; continue; }
    const { log, source } = recording(initial, actions, future.state, 0);
    const catalog = reviewGame({ log, source });
    requireCondition(catalog.status === 'ready' && catalog.qualification === 'conditional',
      'Whole-match fixture was not qualified');
    const details: ReviewDetail[] = [];
    let firstSupported: number | null = null;
    let firstGraded: number | null = null;
    let supportedChoices = 0;
    let sensitiveChoices = 0;
    let missed = 0;
    let awards = 0;
    const started = performance.now();
    for (const [offset, decision] of catalog.decisions.entries()) {
      const at = performance.now();
      const result = reviewGame({ log, source, index: decision.index });
      timings.push(performance.now() - at);
      if (result.status !== 'ready' || !result.detail) { missed++; continue; }
      const { detail } = result;
      if (detail.award) awards++;
      if (detail.alternatives.some(a => a.status === 'sensitive')) sensitiveChoices++;
      if (detail.alternatives.some(a => a.status === 'supported' || a.status === 'worse')) {
        firstSupported ??= offset + 1;
        supportedChoices++;
      }
      details.push(detail);
      const summary = summarizeReview(catalog.decisions, details, catalog.qualification);
      if (summary.evaluated) firstGraded ??= offset + 1;
    }
    const summary = summarizeReview(catalog.decisions, details, catalog.qualification);
    requireCondition(summary.evaluated <= supportedChoices && summary.total === catalog.decisions.length,
      'Summary counted an unsupported decision');
    requireCondition(summary.accuracy === null || summary.low <= summary.accuracy && summary.accuracy <= summary.high,
      'Score outside display bounds');
    records.push({ decisions: summary.total, missed, sensitiveChoices, supportedChoices, awards, graded: summary.evaluated,
      firstSupported, firstGraded, scoreWidth: summary.accuracy === null ? null : summary.high - summary.low,
      elapsedMs: performance.now() - started });
  }
  return { ...cell, attempts: games, unfinished, records, detail: latency(timings) };
}
