import type { ReviewResult } from '../gameReview/types';
import type { GameReplayLog } from '../persistence/replays';
import type { MatchRecordV1 } from '../stats/types';
import { decodeReport, encodeRecording, inRange, unavailable } from './transport';

export type { ReviewResult } from '../gameReview/types';

export interface GameReviewSession {
  review(index?: number): Promise<ReviewResult>;
  /** Same baseline worlds, without the more expensive paired comparison. */
  preview(index: number): Promise<ReviewResult>;
  cached(index?: number): ReviewResult | undefined;
  cancel(): void;
  close(): void;
}

interface Pending {
  index?: number;
  preview: boolean;
  promise: Promise<ReviewResult>;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

// One isolated worker per open review. Superseding a synchronous evaluation
// terminates it, so a fling never queues all the intermediate calculations.
export function createGameReviewSession(log: GameReplayLog, source: MatchRecordV1): GameReviewSession {
  const last = log?.actions?.length;
  let input = encodeRecording(log, source);
  let worker: Worker | undefined;
  let pending: Pending | undefined;
  let closed = false;
  const cache = new Map<number | undefined, ReviewResult>();
  const previews = new Map<number | undefined, ReviewResult>();
  // Only the validated, display-safe output, not additional replay copies.
  const completed = new Map<number, string>();
  let summary: ReviewResult['summary'];

  function cached(index?: number, preview = false) {
    const hit = cache.get(index) ?? (preview ? previews.get(index) : undefined);
    return hit?.status === 'ready' && summary ? { ...hit, summary } : hit;
  }

  function stop() {
    worker?.terminate();
    worker = undefined;
  }

  function cancel() {
    if (!pending) return;
    clearTimeout(pending.timer);
    pending.reject(new DOMException('Review cancelled', 'AbortError'));
    pending = undefined;
    stop();
  }

  function review(index?: number, preview = false): Promise<ReviewResult> {
    if (closed) return Promise.reject(new DOMException('Review closed', 'AbortError'));
    if (pending && pending.index === index && (preview || !pending.preview)) return pending.promise;
    cancel();
    if (input === undefined || (index !== undefined && !inRange(index, 0, last))) return Promise.resolve(unavailable());
    const hit = cached(index, preview);
    if (hit) return Promise.resolve(hit);

    let resolve!: (value: ReviewResult) => void;
    let reject!: (reason: Error) => void;
    const promise = new Promise<ReviewResult>((done, fail) => {
      resolve = done;
      reject = fail;
    });
    function finish(result: ReviewResult, text?: string) {
      if (pending?.promise !== promise) return;
      clearTimeout(pending.timer);
      pending = undefined;
      if (result.status === 'unavailable') stop();
      else {
        const target = preview ? previews : cache;
        target.set(index, result);
        if (target.size > 32) target.delete(target.keys().next().value);
        if (result.summary) summary = result.summary;
        if (result.detail && text) completed.set(result.detail.index, text);
      }
      resolve(result);
    }
    const fail = () => finish(unavailable());
    pending = { index, preview, promise, reject, timer: setTimeout(fail, 30000) };
    try {
      const opening = worker ? null : input;
      worker ??= new Worker(new URL('./review.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event) => finish(decodeReport(event.data, index, last), event.data);
      worker.onerror = (event) => { event.preventDefault(); fail(); };
      worker.onmessageerror = fail;
      worker.postMessage({
        opening, index: index ?? null,
        ...(preview ? { preview: true } : {}),
        ...(opening && completed.size ? { history: [...completed.values()] } : {}),
      });
    } catch { fail(); }
    return promise;
  }

  return {
    review,
    preview: (index) => review(index, true),
    cached: (index) => cached(index),
    cancel,
    close() {
      closed = true;
      cancel();
      stop();
      input = undefined;
      cache.clear();
      previews.clear();
      completed.clear();
      summary = undefined;
    },
  };
}
