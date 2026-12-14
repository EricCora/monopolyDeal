import { reviewGame, summarizeReview, type ReviewDetail, type ReviewResult } from '../gameReview';
import { decodeHistory, decodeRecording, inRange, unavailable, validReport, type Recording } from './transport';

// Each worker or JSContext has its own copy. There is no game-store accessor,
// persisted cache, incoming script source, or caller-controlled work budget.
let recording: Recording | undefined;
let list: ReviewResult | undefined;
let completed = new Map<number, ReviewDetail>();
const failed = JSON.stringify(unavailable());

export function request(opening: string | null, position: number | null, preview = false, history: string[] = []): string {
  try {
    if (opening !== null) {
      list = undefined;
      completed.clear();
      recording = decodeRecording(opening);
      if (!recording) return failed;
      const { log, source } = recording;
      const catalog = reviewGame({ log, source });
      if (!validReport(catalog, undefined, log.actions.length) || catalog.status !== 'ready') return failed;
      completed = decodeHistory(history, catalog, log.actions.length);
      list = catalog;
    }
    if (!recording || !list) return failed;
    const { log, source } = recording;
    const index = position ?? undefined;
    if (index !== undefined && !inRange(index, 0, log.actions.length)) return failed;
    // Same worlds and horizon for a scrub and its detailed comparison. Only
    // the policies for the alternative moves are skipped on the faster path.
    const result = index === undefined ? { ...list } : reviewGame({
      log, source, index, options: preview ? { maxAlternatives: 0 } : undefined,
    });
    if (result.status === 'ready') {
      if (result.qualification !== list.qualification) return failed;
      if (result.detail) completed.set(result.detail.index, result.detail);
      result.summary = summarizeReview(list.decisions, [...completed.values()], result.qualification ?? 'withhold');
    }
    if (validReport(result, index, log.actions.length)) return JSON.stringify(result);
  } catch { /* No raw replay details in logs, errors or messages. */ }
  return failed;
}
