import { describe, expect, it, vi } from 'vitest';
import { ReviewController } from '../ui/review/controller';
import { coverage, type ReviewResult, type ReviewSession } from '../ui/review/model';
import { decisions as samples, exampleFrame } from './game-review-samples';

function harness(count = 4) {
  const decisions = Array.from({ length: count }, (_, index) => ({
    ...samples[0], index, turn: index + 1,
  }));
  const catalog: ReviewResult = { version: 1, qualification: 'conditional', status: 'ready', decisions };
  const frame = (index: number, preview = false): ReviewResult => {
    const choice = decisions[index] ?? { ...samples[0], index };
    const report = exampleFrame(choice, 44);
    if (preview || index === count) delete report.detail;
    if (index === count) report.position!.terminal = true;
    return { ...report, decisions: decisions[index] ? [choice] : [] };
  };
  const session = {
    review: vi.fn(async (index?: number) => index == null ? catalog : frame(index)),
    preview: vi.fn(async (index: number) => frame(index, true)),
    cached: vi.fn<ReviewSession['cached']>(() => undefined),
    cancel: vi.fn(), close: vi.fn(),
  } satisfies ReviewSession;
  return { session, controller: new ReviewController(() => session, count), frame, catalog };
}

function deferred() {
  let resolve!: (result: ReviewResult) => void;
  const promise = new Promise<ReviewResult>((complete) => { resolve = complete; });
  return { resolve, promise };
}

describe('review work stays attached only to the current finished-game lens', () => {
  it('ignores interrupted estimates after a fast seek; previews never count as completed decisions', async () => {
    const { session, controller, frame } = harness();
    const late = deferred();
    session.preview.mockImplementationOnce(() => late.promise);
    const first = controller.start(3);
    await Promise.resolve();
    expect(session.preview).toHaveBeenCalledWith(3);
    await controller.seek(0, 'playing');
    expect([...controller.snapshot().frames.keys()]).toEqual([0, 1, 2]);
    expect(coverage(controller.snapshot()).checked).toBe(0);
    late.resolve(frame(3, true));
    await first;
    expect(controller.snapshot().frames.has(3)).toBe(false);
    expect(controller.snapshot().index).toBe(0);
    expect(controller.snapshot().busy).toBe(false);
    await controller.seek(0, 'panel');
    expect(coverage(controller.snapshot()).checked).toBe(4);
    expect(session.review).toHaveBeenCalledWith(0);
  });

  it('limits a foreground sweep and reuses exact results on Continue', async () => {
    const { controller, session } = harness(48);
    await controller.start();
    expect(controller.snapshot().incomplete).toBe(true);
    expect(controller.snapshot().frames.size).toBe(32);
    expect(controller.snapshot().busy).toBe(false);
    await controller.seek(controller.snapshot().index);
    expect(controller.snapshot().incomplete).toBe(false);
    expect(coverage(controller.snapshot()).checked).toBe(48);
    const full = session.review.mock.calls.flatMap(([index]) => index == null ? [] : [index]);
    expect(full).toHaveLength(48);
    expect(new Set(full).size).toBe(48);
  });

  it('cleans up before a pending catalog resolves, without attaching stale work or leaking listeners', async () => {
    const { controller, session, catalog } = harness();
    const late = deferred();
    session.review.mockImplementationOnce(() => late.promise);
    const listener = vi.fn();
    const unsubscribe = controller.subscribe(listener);
    const pending = controller.start();
    unsubscribe();
    controller.close();
    late.resolve(catalog);
    await pending;
    expect(session.close).toHaveBeenCalledOnce();
    expect(listener).toHaveBeenCalledOnce();
    expect(session.preview).not.toHaveBeenCalled();
    expect(controller.snapshot().decisions).toHaveLength(0);
  });

  it('retains proven positions but never authorizes an unexpected qualification change', async () => {
    const { controller, session, frame, catalog } = harness();
    session.review.mockResolvedValueOnce(catalog).mockResolvedValueOnce({ ...frame(3), qualification: 'illustrative' });
    await controller.start(3);
    expect(controller.snapshot().frames.get(3)?.detail).toBeUndefined();
    expect(controller.snapshot().incomplete).toBe(true);
    await controller.seek(3);
    expect(coverage(controller.snapshot()).checked).toBe(4);
    expect(controller.snapshot().incomplete).toBe(false);
  });

  it('resumes an interrupted request but never retries a truly unsupported position', async () => {
    const { controller, session, catalog } = harness();
    session.review.mockResolvedValueOnce(catalog).mockResolvedValueOnce({ ...catalog, decisions: [], status: 'unsupported' })
      .mockRejectedValueOnce(new Error('private details must stay out of the view'));
    await controller.start(3);
    expect(controller.snapshot().incomplete).toBe(true);
    expect(controller.snapshot().skipped.has(3)).toBe(true);
    await controller.seek(2);
    expect(coverage(controller.snapshot()).checked).toBe(3);
    expect(session.review.mock.calls.filter(([i]) => i === 3)).toHaveLength(1);
    expect(controller.snapshot().incomplete).toBe(false);
  });

  it('pausing mid-flight does not consume the remaining comparison queue', async () => {
    const { controller, session, catalog, frame } = harness();
    const late = deferred();
    session.review.mockResolvedValueOnce(catalog).mockImplementationOnce(() => late.promise);
    const pending = controller.start(3);
    await Promise.resolve();
    await Promise.resolve();
    expect(session.review).toHaveBeenCalledWith(3);
    controller.pause();
    late.resolve(frame(3));
    await pending;
    expect(coverage(controller.snapshot()).checked).toBe(0);
    expect(controller.snapshot().incomplete).toBe(true);
    expect(session.review).toHaveBeenCalledTimes(2);
  });
});
