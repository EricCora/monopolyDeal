/** The background run's own records: what each piece is called, and progress that survives an interruption. */
import { renameSync, writeFileSync } from 'node:fs';

/** What Queue Watch shows for a piece. It is saved with the result, so it needs nothing else to be read later. */
export function chunkLabel(chunk, chunks) {
  if (chunk.kind === 'dealkit') return 'Full test of the Swift game code';
  const [device, index] = chunk.key.split(':');
  const parts = chunks.filter((c) => c.key.startsWith(`${device}:`)).length;
  return `Full test on ${device === 'pad' ? 'iPad' : 'iPhone'}, part ${Number(index) + 1} of ${parts}`;
}

/** Replaces the file in one step. Half a file would read as no progress and no baseline to compare failures with. */
export function writeState(file, value) {
  const next = `${file}.${process.pid}.tmp`;
  writeFileSync(next, `${JSON.stringify(value, null, 1)}\n`);
  renameSync(next, file);
}

/** Saves new failures with the finished run, so they are handed over again until the watcher says they are filed. */
export const keepReport = (state, summary) => (Object.keys(summary.newFailures ?? {}).length ? { ...state, unfiled: summary } : state);
