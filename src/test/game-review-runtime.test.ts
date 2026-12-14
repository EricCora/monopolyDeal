import { afterEach, describe, expect, it, vi } from 'vitest';
import { completedGame } from './game-review-recording';
import { createGameReviewSession, type ReviewResult } from '../review/runtime';
import { decodeRecording, decodeReport, encodeRecording, MAX_ACTIONS, MAX_REQUEST_BYTES } from '../review/transport';

// Synthetic values exercise the transport only. The parity harness uses the real evaluator.
const withheld = { percent: null, low: 0, high: 100, simulations: 8, censored: 8 };
function report(index: number): ReviewResult {
  return {
    version: 1, status: 'ready',
    decisions: [{ index: 27, turn: 4, kind: 'payment', played: 'Pay with Hotel', choices: 2 }],
    position: { index, before: withheld, terminal: false },
    ...(index === 27 ? { detail: {
      index, after: withheld, best: null, alternatives: [{
        estimate: withheld, label: 'Pay with Utility', low: -100, high: 100, delta: null, status: 'insufficient' as const,
      }],
    } } : {}),
  };
}

class ControlledWorker {
  static instances: ControlledWorker[] = [];
  onmessage?: (event: { data: string }) => void;
  onmessageerror?: () => void;
  postMessage = vi.fn();
  terminate = vi.fn();
  constructor() { ControlledWorker.instances.push(this); }
  reply(value: ReviewResult) { this.onmessage?.({ data: JSON.stringify(value) }); }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  ControlledWorker.instances = [];
});

describe('finished review transport', () => {
  it('passes a bounded snapshot, preserves quotes as data and rejects broken recordings', () => {
    const { log, source } = completedGame();
    log.initial.players[0].name = source.players[0] = "'); throw Error('literal') // 😃";
    const json = encodeRecording(log, source)!;
    const input = decodeRecording(json);
    expect(input?.log.initial.players[0].name).toBe(source.players[0]);
    expect(input?.log.actions[27]).toEqual(log.actions[27]);
    for (const bad of [
      '{', '{"version":1}', JSON.stringify({ ...input, version: 2 }),
      JSON.stringify({ ...input, nested: JSON.parse('{"__proto__":{}}') }),
      ' '.repeat(MAX_REQUEST_BYTES) + json,
      JSON.stringify({ ...input, surprise: [[[[[[[[[[[[[]]]]]]]]]]]]] }),
    ]) expect(decodeRecording(bad)).toBeUndefined();
    expect(encodeRecording({ ...log, actions: Array(MAX_ACTIONS + 1).fill(log.actions[0]) }, source)).toBeUndefined();
    expect(encodeRecording({ ...log, actions: [] }, source)).toBeUndefined();
    expect(encodeRecording(log, { ...source, id: 'x'.repeat(1000) })).toBeUndefined();
  });

  it('never opens a worker for unmatched, daily, online, shared or out-of-range requests', async () => {
    const { log, source } = completedGame();
    vi.stubGlobal('Worker', ControlledWorker);
    for (const record of [
      { ...source, startedAt: source.startedAt + 1 }, { ...source, viewerWon: !source.viewerWon },
      { ...source, roomCode: 'ABC123' }, { ...source, winnerId: undefined },
      { ...source, mode: 'live_online' as const }, { ...source, mode: 'daily_challenge' as const },
      { ...source, surface: 'multiplayer' as const },
    ]) expect((await createGameReviewSession(log, record).review()).status).toBe('unavailable');
    const session = createGameReviewSession(log, source);
    for (const index of [-1, 2.5, log.actions.length + 1, NaN]) expect((await session.review(index)).status).toBe('unavailable');
    log.initial.players[1].controller = 'human';
    expect((await createGameReviewSession(log, source).review()).status).toBe('unavailable');
    expect(ControlledWorker.instances).toHaveLength(0);
  });

  it('rejects bad versions, information leaks, misaligned prompts and invalid paired evidence', () => {
    const valid = report(27);
    expect(decodeReport(JSON.stringify(valid), 27, 40)).toEqual(valid);
    for (const bad of [
      { ...valid, version: 2 }, { ...valid, debug: ['secret'] }, { ...valid, position: undefined },
      { ...valid, qualification: 'invented' },
      ...[undefined, 'withhold', 'illustrative'].map(qualification => ({
        ...valid, qualification, summary: { accuracy: 96, low: 85, high: 100, evaluated: 1, total: 1 },
      })),
      { ...valid, decisions: [{ ...valid.decisions[0], played: 'hotel#2' }] },
      { ...valid, decisions: [...valid.decisions, ...valid.decisions] },
      { ...valid, position: { ...valid.position, before: { ...withheld, percent: 101 } } },
      { ...valid, position: { ...valid.position, before: { ...withheld, censored: 9 } } },
      { ...valid, position: { ...valid.position, index: 26 } },
      { ...valid, detail: { ...valid.detail, index: 28 } },
      { ...valid, detail: { ...valid.detail, best: 0 } },
      { ...valid, detail: { ...valid.detail, best: 4 } },
    ]) expect(decodeReport(JSON.stringify(bad), 27, 40)).toEqual({ version: 1, status: 'unavailable', decisions: [] });
    expect(decodeReport('{bad', 27, 40).status).toBe('unavailable');
  });

  it('does not manufacture confidence from an interrupted simulation or a cold cache entry', async () => {
    const valid = report(27);
    const same = (position: NonNullable<ReviewResult['position']>) =>
      decodeReport(JSON.stringify({ ...valid, position }), 27, 40);
    const position = valid.position!;
    for (const before of [
      { ...withheld, percent: 65 },
      { ...withheld, wins: 3 },
      { percent: 99, low: 90, high: 100, simulations: 48, censored: 0, wins: 49 },
      { percent: 100, low: 100, high: 100, simulations: 0, censored: 0, wins: 0 },
      { percent: 41, low: 41, high: 41, simulations: 0, censored: 0 },
      { percent: 100, low: 95, high: 100, simulations: 0, censored: 0 },
    ]) expect(same({ ...position, before }).status).toBe('unavailable');
    for (const percent of [0, 100]) {
      const before = { percent, low: percent, high: percent, simulations: 0, censored: 0 };
      expect(same({ ...position, before }).status).toBe('ready');
    }
    const { log, source } = completedGame();
    vi.stubGlobal('Worker', ControlledWorker);
    const session = createGameReviewSession(log, source);
    const worker = session.review(27);
    ControlledWorker.instances[0].reply({ ...valid, summary: { accuracy: null, low: 0, high: 100, evaluated: 0, total: 1 } });
    await worker;
    const unsupported = session.review(26);
    const unscored = { version: 1, status: 'unsupported', decisions: [] } as const;
    ControlledWorker.instances[0].reply({ ...unscored, decisions: [] });
    expect(await unsupported).toEqual(unscored);
    expect(session.cached(26)).toEqual(unscored);
    session.close();
  });

  it('supersedes scrub requests, reuses only aligned hits, and forgets everything on close', async () => {
    const { log, source } = completedGame();
    const snapshot = JSON.stringify({ log, source });
    vi.stubGlobal('Worker', ControlledWorker);
    const session = createGameReviewSession(log, source);
    expect(ControlledWorker.instances).toHaveLength(0);
    const first = session.review(26);
    const old = ControlledWorker.instances[0];
    const moved = session.review(27);
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    expect(session.review(27)).toBe(moved);
    expect(old.terminate).toHaveBeenCalledOnce();
    old.reply(report(26));
    expect(session.cached(26)).toBeUndefined();
    const worker = ControlledWorker.instances[1];
    expect(worker.postMessage.mock.calls[0][0]).toEqual({ opening: encodeRecording(log, source), index: 27 });
    worker.reply(report(27));
    expect(await moved).toEqual(report(27));
    expect(session.cached(27)).toEqual(report(27));
    const next = session.review(28);
    expect(worker.postMessage.mock.calls[1][0]).toEqual({ opening: null, index: 28 });
    expect(await session.review(27)).toEqual(report(27));
    await expect(next).rejects.toMatchObject({ name: 'AbortError' });
    worker.reply(report(28));
    expect(session.cached(28)).toBeUndefined();
    expect(JSON.stringify({ log, source })).toBe(snapshot);
    const last = session.review();
    session.close();
    session.close();
    await expect(last).rejects.toMatchObject({ name: 'AbortError' });
    await expect(session.review(27)).rejects.toMatchObject({ name: 'AbortError' });
    expect(session.cached(27)).toBeUndefined();
  });

  it('recovers from a missing worker, a dropped message and an evaluation timeout without a main-thread fallback', async () => {
    const { log, source } = completedGame();
    const session = createGameReviewSession(log, source);
    vi.stubGlobal('Worker', undefined);
    expect((await session.review()).status).toBe('unavailable');
    vi.stubGlobal('Worker', ControlledWorker);
    const bad = session.review(27);
    ControlledWorker.instances[0].onmessageerror?.();
    expect((await bad).status).toBe('unavailable');
    vi.useFakeTimers();
    const timed = session.review(27);
    vi.advanceTimersByTime(30000);
    expect((await timed).status).toBe('unavailable');
    const retry = session.review(27);
    ControlledWorker.instances[2].reply(report(27));
    expect(await retry).toEqual(report(27));
    session.close();
  });

  it('does not treat a preview as scored evidence, and restores only finished details after cancellation', async () => {
    const { log, source } = completedGame();
    vi.stubGlobal('Worker', ControlledWorker);
    const session = createGameReviewSession(log, source);
    const frame = session.preview(27);
    const worker = ControlledWorker.instances[0];
    expect(worker.postMessage.mock.calls[0][0].preview).toBe(true);
    worker.reply({ ...report(27), detail: undefined });
    expect((await frame).detail).toBeUndefined();
    expect(session.cached(27)).toBeUndefined();
    const full = session.review(27);
    expect(worker.postMessage).toHaveBeenCalledTimes(2);
    expect(session.preview(27)).toBe(full);
    worker.reply(report(27));
    expect(await full).toEqual(report(27));
    const moved = session.preview(28);
    session.cancel();
    await expect(moved).rejects.toMatchObject({ name: 'AbortError' });
    const target = session.preview(26);
    const replacement = ControlledWorker.instances[1];
    expect(replacement.postMessage.mock.calls[0][0].history).toEqual([JSON.stringify(report(27))]);
    replacement.reply(report(26));
    expect((await target).position?.index).toBe(26);
    session.close();
  });
});

it('rejects a stored replay from a different match or mode before dropping its storage metadata', () => {
  const { log, source } = completedGame();
  const replay = { ...log, id: source.id, mode: source.mode, endedAt: source.endedAt, title: 'You won' };
  expect(encodeRecording(replay, source)).toBeDefined();
  for (const mismatch of [
    { ...replay, id: 'different' }, { ...replay, mode: 'daily_challenge' },
    { ...replay, endedAt: replay.endedAt + 1 }, { ...replay, turnBased: true },
  ]) expect(encodeRecording(mismatch, source) === undefined).toBe(true);
});
