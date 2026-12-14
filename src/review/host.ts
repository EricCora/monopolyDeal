import { reviewGame } from '../gameReview';
import { decodeRecording, inRange, unavailable, validReport, type Recording } from './transport';

// Each worker or JSContext has its own copy. There is no game-store accessor,
// persisted cache, incoming script source, or caller-controlled work budget.
let recording: Recording | undefined;
const failed = JSON.stringify(unavailable());

export function request(opening: string | null, position: number | null): string {
  try {
    if (opening !== null) recording = decodeRecording(opening);
    if (!recording) return failed;
    const { log, source } = recording;
    const index = position ?? undefined;
    if (index !== undefined && !inRange(index, 0, log.actions.length)) return failed;
    const result = reviewGame({ log, source, index });
    if (validReport(result, index, log.actions.length)) return JSON.stringify(result);
  } catch { /* No raw replay details in logs, errors or messages. */ }
  return failed;
}
