import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { GameReview, ReviewBar } from '../ui/review/GameReview';
import { chartSeries, comparison, coverage, frameAt, keyMoments, point, trialWins } from '../ui/review/model';
import { decisions, estimate, exampleFrame, exampleSnapshot } from './game-review-samples';

const selected = decisions[8].index;
function props() {
  return {
    phase: 'ready' as const, index: selected, snapshot: exampleSnapshot(), canPractice: true, busy: false,
    onSelect: vi.fn(), onWatch: vi.fn(), onPractice: vi.fn(), onRetry: vi.fn(), onClose: vi.fn(),
  };
}

describe('post-match decision review', () => {
  it('keeps paired regret separate from new information, including ranges, count and direct action indices', () => {
    const options = props();
    render(<GameReview {...options} />);
    const panel = screen.getByRole('dialog', { name: 'Game Review' });
    const detail = within(panel).getByRole('region', { name: 'Decision comparison' });
    expect(detail).toHaveTextContent('Turn 5 · Move 26');
    expect(detail).toHaveTextContent('26 pp estimated regret');
    expect(detail).toHaveTextContent('18–34 percentage points');
    expect(detail).toHaveTextContent('Before the move56%50–62%');
    expect(detail).toHaveTextContent('After your choicePay with a property32%26–38%');
    expect(detail).toHaveTextContent('Best supported alternativePay from the bank58%52–64%');
    expect(detail).toHaveTextContent('320 simulations');
    expect(panel).toHaveTextContent('Blunder');
    expect(panel).toHaveTextContent('86% accuracy');
    expect(panel).toHaveTextContent('Perfect play may differ');
    fireEvent.click(screen.getByRole('button', { name: 'Compare tested moves' }));
    expect(detail).toHaveTextContent('Next position · 29%');
    expect(detail).toHaveTextContent('Excluded from regret');
    expect(detail).toHaveTextContent('Difference +26 pp · Range +18 to +34 pp');
    fireEvent.click(screen.getByRole('button', { name: 'Back to move estimates' }));
    fireEvent.click(screen.getByRole('button', { name: 'See in replay' }));
    fireEvent.click(screen.getByRole('button', { name: 'Try another move' }));
    expect(options.onWatch).toHaveBeenCalledWith(selected);
    expect(options.onPractice).toHaveBeenCalledWith(selected);
    expect(within(screen.getByRole('region', { name: 'Key moments' })).getAllByRole('button', { name: /^Turn/ })).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: /Block the action/ }));
    expect(options.onSelect).toHaveBeenCalledWith(decisions[4].index);
    fireEvent.change(screen.getByRole('slider', { name: 'Explore decisions' }), { target: { value: '1' } });
    expect(options.onSelect).toHaveBeenLastCalledWith(decisions[1].index);
    fireEvent.click(screen.getByRole('button', { name: 'Close review' }));
    expect(options.onClose).toHaveBeenCalledOnce();
  });

  it('only shows an earned label, never the most flattering outcome of a noisy search', () => {
    const options = props();
    const index = decisions[4].index;
    const frame = options.snapshot.frames.get(index)!;
    expect(comparison(frame).award).toBe('Brilliant');
    frame.detail!.alternatives[0].status = 'uncertain';
    frame.detail!.alternatives[0].high = 2;
    const { rerender } = render(<GameReview {...options} index={index} canPractice={false} />);
    expect(screen.queryByText('Brilliant')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try another move' })).toBeNull();
    expect(screen.getByText(/Too close to call/)).toBeVisible();
    const thin = options.snapshot.frames.get(selected)!;
    thin.detail!.after = estimate(null);
    rerender(<GameReview {...options} snapshot={{ ...options.snapshot, summary: undefined }} />);
    expect(screen.getByText(/Too little evidence/)).toBeVisible();
    expect(screen.queryByText(/estimated regret/)).toBeNull();
    expect(screen.queryByText('Blunder')).toBeNull();
    expect(screen.getByText('Accuracy withheld')).toBeVisible();
    expect(screen.queryByText('Pay from the bank')).toBeNull();
  });

  it('lets the player jump directly to every choice and distinguishes pending evidence', () => {
    const options = props();
    const frames = new Map(options.snapshot.frames);
    frames.delete(decisions[0].index);
    render(<GameReview {...options} snapshot={{ ...options.snapshot, frames }} prompt="Before Double Rent · $2" />);
    expect(screen.getByText('Before Double Rent · $2')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'See all decisions' }));
    const ledger = within(screen.getByRole('region', { name: 'All decisions' }));
    expect(ledger.getByText('Blunders 1 · Brilliant 1')).toBeVisible();
    expect(ledger.getAllByRole('button', { pressed: false })).toHaveLength(decisions.length - 1);
    const first = ledger.getByRole('button', { name: /Build your bank/ });
    expect(first).toHaveTextContent('Not checked');
    fireEvent.click(first);
    expect(options.onSelect).toHaveBeenCalledWith(decisions[0].index);
    expect(screen.queryByRole('region', { name: 'All decisions' })).toBeNull();
  });

  it('refuses stale evidence and breaks the curve at gaps and withheld values', () => {
    const snapshot = exampleSnapshot();
    expect(keyMoments(snapshot)[0].index).toBe(selected);
    expect(coverage(snapshot).accuracy).toBe(86);
    const frames = new Map(snapshot.frames);
    frames.delete(decisions[2].index);
    frames.set(selected, exampleFrame(decisions[0], 70));
    frames.get(decisions[5].index)!.position!.before = estimate(null);
    const partial = { ...snapshot, frames };
    expect(frameAt(partial, selected)).toBeUndefined();
    expect(coverage(partial).accuracy).toBeUndefined();
    expect(chartSeries(partial).map((run) => run.length)).toEqual([2, 2, 2, 2]);
    expect(point({ ...estimate(60), low: 62 })).toBeNull();
    expect(point({ ...estimate(60), censored: 320 })).toBeNull();
    expect(point({ ...estimate(60), percent: Number.NaN })).toBeNull();
  });

  it.each([0, 1, 2, 3])('keeps %i graded choices distinct from checked moves and gates numeric accuracy', (evaluated) => {
    const options = props();
    const { snapshot } = options;
    snapshot.summary = { ...snapshot.summary!, evaluated, accuracy: evaluated ? 100 : null, low: 81, high: 100 };
    const { total } = coverage(snapshot);
    expect(coverage(snapshot).evaluated).toBe(evaluated);
    expect(coverage(snapshot).accuracy).toBe(evaluated < 3 ? undefined : 100);
    render(<GameReview {...options} />);
    const panel = screen.getByRole('dialog');
    expect(panel).toHaveTextContent(`${evaluated}/${total} graded`);
    if (evaluated < 3) {
      expect(panel).toHaveTextContent('Accuracy withheld');
      expect(panel).toHaveTextContent('Need 3');
      expect(panel).not.toHaveTextContent('100% accuracy');
    } else {
      expect(panel).toHaveTextContent('100% accuracy');
      expect(panel).toHaveTextContent('81–100%');
    }
    fireEvent.click(screen.getByRole('button', { name: 'How to read this review' }));
    expect(screen.getByRole('region', { name: 'How to read this review' }))
      .toHaveTextContent(`${evaluated < 3 ? 'Accuracy withheld' : '100% accuracy'} · ${evaluated} of ${total} graded`);
  });

  it('does not turn unsupported alternatives, uncertainty or model disagreement into regret', () => {
    for (const status of ['uncertain', 'insufficient', 'sensitive', 'worse'] as const) {
      const frame = exampleSnapshot().frames.get(selected)!;
      frame.detail!.alternatives[0].status = status;
      expect(comparison(frame)).toEqual({});
    }
    const frame = exampleSnapshot().frames.get(selected)!;
    frame.detail!.alternatives[0].low = 0;
    expect(comparison(frame).alternative).toBeUndefined();
  });

  it('shows a provable win now separately from a statistically supported blunder', () => {
    const options = props();
    const frame = options.snapshot.frames.get(selected)!;
    const certain = { percent: 100, low: 100, high: 100, simulations: 0, censored: 0 };
    expect(point(certain)).toBe(100);
    expect(point({ ...certain, low: 99 })).toBeNull();
    expect(point({ ...certain, low: 50, high: 50, percent: 50 })).toBeNull();
    frame.position!.before = certain;
    frame.detail!.after = estimate(89);
    frame.detail!.alternatives = [{
      label: 'Finish the set', estimate: certain, status: 'uncertain', delta: 11, low: 0, high: 18,
    }];
    frame.detail!.best = null;
    delete frame.detail!.award;
    render(<GameReview {...options} />);
    expect(screen.getByText('You had an immediate win.')).toBeVisible();
    expect(screen.getByText('Finish the set')).toBeVisible();
    expect(screen.queryByText('Blunder')).toBeNull();
    expect(screen.queryByText(/^0 simulations/)).toBeNull();
    expect(screen.getByText(/^320 simulations/)).toBeVisible();
  });

  it('presents trial wins rather than smoothed odds for an illustrative game, including on the replay meter', () => {
    const { snapshot, ...options } = props();
    snapshot.qualification = 'illustrative';
    const original = snapshot.frames.get(selected)!;
    original.qualification = 'illustrative';
    const before = { percent: 97, low: 88, high: 100, simulations: 48, censored: 0, wins: 47 };
    original.position!.before = before;
    original.detail = {
      index: selected, after: before, best: null,
      alternatives: [
        { label: 'Orange', estimate: { ...before, percent: 99, wins: 48 }, status: 'uncertain', delta: 2, low: -12, high: 21 },
        { label: 'Utility', estimate: { percent: 0, low: 0, high: 0, simulations: 0, censored: 0 },
          status: 'worse', delta: -97, low: -100, high: -85 },
      ],
    };
    expect(coverage(snapshot).graded).toBeUndefined();
    expect(chartSeries(snapshot)[0][0].estimate.percent).toBeCloseTo(100 * 47 / 48);
    expect(trialWins({ ...before, wins: 49 })).toBeUndefined();
    expect(trialWins({ ...before, censored: 2 })).toBeUndefined();
    expect(trialWins({ ...before, wins: undefined })).toBeUndefined();
    render(<><GameReview {...options} snapshot={snapshot} /><ReviewBar frame={original} busy={false} onOpen={vi.fn()} /></>);
    const panel = screen.getByRole('dialog');
    expect(panel).toHaveTextContent('Simulation only');
    expect(panel).toHaveTextContent('47/48');
    expect(panel).not.toHaveTextContent('97%');
    expect(panel).not.toHaveTextContent('% accuracy');
    expect(panel).toHaveTextContent('One option loses immediately.');
    expect(panel).toHaveTextContent('Utility');
    expect(panel).toHaveTextContent('Loses now');
    expect(screen.getByRole('button', { name: /Simulated wins 47\/48/ })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Compare tested moves' }));
    expect(panel).toHaveTextContent('Your seat won 47/48 trials');
    expect(panel).toHaveTextContent('48/48');
    expect(panel).toHaveTextContent('Difference +2 pp');
    expect(panel).not.toHaveTextContent('99%');
  });

  it('withholds scores, awards, forecasts and chart when model qualification is missing or withheld', () => {
    for (const tier of ['withhold', undefined] as const) {
      const { snapshot, ...options } = props();
      snapshot.qualification = tier;
      for (const item of snapshot.frames.values()) { item.qualification = tier; }
      const frame = snapshot.frames.get(selected)!;
      expect(comparison(frame).award).toBeUndefined();
      expect(coverage(snapshot).graded).toBeUndefined();
      expect(chartSeries(snapshot)).toEqual([]);
      const { unmount } = render(<><GameReview {...options} snapshot={snapshot} /><ReviewBar frame={frame} busy={false} onOpen={vi.fn()} /></>);
      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveTextContent('Odds withheld');
      expect(dialog).toHaveTextContent('Pay from the bank');
      expect(dialog).not.toHaveTextContent(/%|Blunder|Brilliant/);
      expect(screen.queryByRole('slider')).toBeNull();
      expect(screen.getByRole('button', { name: /Show review details/ })).not.toHaveTextContent('%');
      unmount();
    }
  });

  it('offers cancel, safe failure recovery and watch-only paths without showing sample odds', () => {
    const options = props();
    const { rerender } = render(<GameReview {...options} phase="loading" />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(options.onClose).toHaveBeenCalled();
    rerender(<GameReview {...options} phase="failed" />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(options.onRetry).toHaveBeenCalledOnce();
    rerender(<GameReview {...options} phase="unavailable" />);
    expect(screen.getByText('Watch only')).toBeVisible();
    expect(screen.queryByText(/%/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Watch Replay' }));
    expect(options.onWatch).toHaveBeenCalledWith(0);
  });

  it('shows only exact estimates on the bar, and terminal facts have no odds', () => {
    const onOpen = vi.fn();
    const frame = exampleSnapshot().frames.get(selected)!;
    const { rerender } = render(<ReviewBar frame={frame} busy={false} onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('button', { name: /Estimated win chance 56%/ }));
    expect(onOpen).toHaveBeenCalledOnce();
    rerender(<ReviewBar busy onOpen={onOpen} />);
    expect(screen.queryByText(/%/)).toBeNull();
    frame.position!.terminal = true;
    rerender(<ReviewBar frame={frame} busy={false} onOpen={onOpen} />);
    expect(screen.queryByText(/%/)).toBeNull();
  });
});
