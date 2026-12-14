import type { ReviewResult } from '../gameReview/types';
import type { GameReplayLog } from '../persistence/replays';
import type { MatchRecordV1 } from '../stats/types';
import { decodeReport, encodeRecording, inRange, unavailable } from './transport';

export type { ReviewResult } from '../gameReview/types';

export interface GameReviewSession {
  review(index?: number): Promise<ReviewResult>;
  cached(index?: number): ReviewResult | undefined;
  cancel(): void;
  close(): void;
}

interface Pending {
  index?: number;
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

  function review(index?: number): Promise<ReviewResult> {
    if (closed) return Promise.reject(new DOMException('Review closed', 'AbortError'));
    if (pending && pending.index === index) return pending.promise;
    cancel();
    if (input === undefined || (index !== undefined && !inRange(index, 0, last))) return Promise.resolve(unavailable());
    const hit = cache.get(index);
    if (hit) return Promise.resolve(hit);

    let resolve!: (value: ReviewResult) => void;
    let reject!: (reason: Error) => void;
    const promise = new Promise<ReviewResult>((done, fail) => {
      resolve = done;
      reject = fail;
    });
    function finish(result: ReviewResult) {
      if (pending?.promise !== promise) return;
      clearTimeout(pending.timer);
      pending = undefined;
      if (result.status === 'unavailable') stop();
      else {
        cache.set(index, result);
        if (cache.size > 32) cache.delete(cache.keys().next().value);
      }
      resolve(result);
    }
    const fail = () => finish(unavailable());
    pending = { index, promise, reject, timer: setTimeout(fail, 30000) };
    try {
      const opening = worker ? null : input;
      worker ??= new Worker(new URL('./review.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event) => finish(decodeReport(event.data, index, last));
      worker.onerror = (event) => { event.preventDefault(); fail(); };
      worker.onmessageerror = fail;
      worker.postMessage({ opening, index: index ?? null });
    } catch { fail(); }
    return promise;
  }

  return {
    review,
    cached: (index) => cache.get(index),
    cancel,
    close() {
      closed = true;
      cancel();
      stop();
      input = undefined;
      cache.clear();
    },
  };
}
