import { useEffect, useRef } from 'react';
import { Icon } from '../components/icons';
import {
  chartSeries, comparison, comparisonNote, coverage, frameAt, keyMoments, percent, point, range,
  type ReviewDecision, type ReviewEstimate, type ReviewResult, type ReviewSnapshot,
} from './model';
import './gameReview.css';

export type ReviewPhase = 'loading' | 'ready' | 'unavailable' | 'failed';

interface GameReviewProps {
  phase: ReviewPhase;
  snapshot: ReviewSnapshot;
  index: number;
  canPractice: boolean;
  busy: boolean;
  onSelect: (index: number) => void;
  onWatch: (index: number) => void;
  onPractice: (index: number) => void;
  onRetry: () => void;
  onClose: () => void;
}

export function ReviewButton({ onOpen }: { onOpen: () => void }) {
  return <button type="button" className="secondary-button review-entry" onClick={onOpen}>
    <Icon name="trend" /> Review Match
  </button>;
}

/** No previous-position fallback. A blank track means no estimate at this exact scrub position. */
export function ReviewBar({ frame, busy, onOpen }: {
  frame?: ReviewResult; busy: boolean; onOpen: () => void;
}) {
  const position = frame?.position;
  const value = position?.terminal ? null : point(position?.before);
  const text = position?.terminal ? 'Result' : value != null ? `${value}%` : busy ? '…' : 'View';
  const label = value == null ? busy ? 'Estimating win chance' : 'Open game review' : `Estimated win chance ${text}`;
  return <button className="review-bar" type="button" onClick={onOpen} aria-label={`${label}. Show review details`}>
    <span><Icon name="trend" /> {text}</span>
    <span className="review-track" aria-hidden="true">
      {value != null && position ? <>
        <span style={{ width: `${value}%` }} />
        <i style={{ left: `${position.before.low}%`, width: `${position.before.high - position.before.low}%` }} />
      </> : null}
    </span>
  </button>;
}

function OddsCurve({ snapshot, index, onSelect }: Pick<GameReviewProps, 'snapshot' | 'index' | 'onSelect'>) {
  const { decisions } = snapshot;
  const series = chartSeries(snapshot);
  const current = decisions.findIndex((choice) => choice.index === index);
  const selected = decisions[current];
  const odds = frameAt(snapshot, index)?.position?.before;
  const mark = series.flat().find((item) => item.index === index);
  return <section className="review-curve" aria-label="Win chance before each decision">
    <div className="review-line">
      <strong>Your win chance</strong>
      <span className="review-caption">Shading shows the range</span>
    </div>
    <div className="review-plot">
      <div className="review-axis" aria-hidden="true"><span>100%</span><span>50%</span><span>0%</span></div>
      <div className="review-graph">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 0H100 M0 50H100 M0 100H100" className="review-grid-lines" />
          {series.map((run) => {
            const edge = (key: 'low' | 'high' | 'percent', reverse = false) =>
              (reverse ? run.slice().reverse() : run).map(({ x, estimate }) => `${x},${100 - estimate[key]!}`).join(' ');
            return <g key={run[0].index}>
              {run.length > 1 ? <>
                <polygon points={`${edge('high')} ${edge('low', true)}`} className="review-band" />
                <polyline points={edge('percent')} className="review-trend" />
              </> : <line x1={run[0].x} y1={100 - run[0].estimate.low} x2={run[0].x} y2={100 - run[0].estimate.high} className="review-whisker" />}
            </g>;
          })}
        </svg>
        {series.flat().map(({ index: id, estimate, x }) => (
          <span key={id} className="review-dot" data-current={id === index} style={{ left: `${x}%`, top: `${100 - estimate.percent!}%` }} />
        ))}
        {mark && <span className="review-cursor" style={{ left: `${mark.x}%` }} />}
        {series.length === 0 && <span className="review-empty-chart">No estimates yet</span>}
        {decisions.length > 1 && <input type="range" aria-label="Explore decisions" min={0} max={decisions.length - 1}
          value={Math.max(0, current)}
          aria-valuetext={selected ? `Turn ${selected.turn}, move ${index + 1}, ${selected.played}, ${odds ? percent(odds) : 'no estimate'}` : 'Select a decision'}
          onChange={(event) => onSelect(decisions[Number(event.target.value)].index)} />}
      </div>
    </div>
    <div className="review-ticks" aria-hidden="true">
      <span>Turn {decisions[0]?.turn}</span>
      {decisions.length > 1 && <span>Turn {decisions.at(-1)?.turn}</span>}
    </div>
  </section>;
}

function MomentList({ snapshot, index, onSelect }: Pick<GameReviewProps, 'snapshot' | 'index' | 'onSelect'>) {
  const highlights = keyMoments(snapshot);
  return <section className="review-moments" aria-label="Key moments">
    <div className="review-line"><h3>Key moments</h3><span className="review-caption">Potential gain</span></div>
    {highlights.map((item) => {
      const frame = frameAt(snapshot, item.index);
      const { alternative, award } = comparison(frame);
      const gain = alternative ? `+${alternative.delta} pp` : award ?? (frame ? 'No call' : 'View');
      return <button key={item.index} type="button" aria-pressed={item.index === index}
        aria-label={`Turn ${item.turn}, move ${item.index + 1}, ${item.played}. ${gain.replace('pp', 'percentage points')}`}
        onClick={() => onSelect(item.index)}>
        <span className="review-turn">T{item.turn}</span>
        <strong>{item.played}</strong>
        <span>{gain}</span>
        <Icon name={item.index === index ? 'check' : 'chevron'} />
      </button>;
    })}
  </section>;
}

function EstimateRow({ label, title, estimate, highlight = false }: {
  label: string; title?: string; estimate: ReviewEstimate; highlight?: boolean;
}) {
  const value = point(estimate);
  return <div className="review-option" data-highlight={highlight}>
    <div className="review-option-copy">
      <span>{label}</span>
      {title && <strong>{title}</strong>}
    </div>
    <div className="review-numbers">
      <strong>{percent(estimate)}</strong>
      {value != null && <span>{range(estimate)}</span>}
    </div>
  </div>;
}

function Evidence({ snapshot, frame, index, decision }: {
  snapshot: ReviewSnapshot; frame: ReviewResult; index: number; decision?: ReviewDecision;
}) {
  const { position, detail } = frame;
  if (!position) return null;
  if (position.terminal) {
    return <p>The match is over. The final result is known. Select a decision to review it.</p>;
  }
  const { alternative, award } = comparison(frame);
  const next = frameAt(snapshot, index + 1)?.position;
  const sample = detail?.after ?? position.before;
  return <>
    <div className="review-verdict" aria-live="polite" aria-atomic="true">
      {award && <span className="review-award"><Icon name={award === 'Brilliant' ? 'sparkles' : 'flag'} />{award}</span>}
      {alternative ? <>
        <h3>{alternative.delta} pp <span>estimated regret</span></h3>
        <p>Alternative ahead by {alternative.low}–{alternative.high} percentage points</p>
      </> : <h3>{comparisonNote(frame)}</h3>}
    </div>
    <div className="review-options">
      <EstimateRow label="Before the move" estimate={position.before} />
      {detail && <EstimateRow label="After your choice" title={decision?.played} estimate={detail.after} />}
      {alternative && <EstimateRow label="Best supported alternative" title={alternative.label} estimate={alternative.estimate} highlight />}
    </div>
    <p className="review-caption">{sample.simulations} simulations{sample.censored ? ` · ${sample.censored} unfinished` : ''}
      {detail && decision ? ` · ${detail.alternatives.length} of ${Math.max(0, decision.choices - 1)} alternatives tested` : ''}</p>
    {next && !next.terminal && point(next.before) != null && (
      <p className="review-new-info"><strong>Next position · {percent(next.before)}</strong> ({range(next.before)}).
        {' '}Includes newly visible information. Excluded from regret.</p>
    )}
  </>;
}

function Method({ snapshot }: { snapshot: ReviewSnapshot }) {
  const { accuracy } = coverage(snapshot);
  return <details className="review-method">
    <summary><Icon name="info" /> How to read this review <Icon name="chevron" /></summary>
    <p>The model simulates possible deals and bot responses using information available before each move.
      It can miss clues from earlier plays. The ranges show sampling uncertainty and unfinished games. They cannot cover every way people play.</p>
    <p>Regret is the estimated chance you gave up versus the strongest supported alternative tested in the same deals.
      One percentage point (pp) is the gap from 50% to 51%. The next position can change with new information.</p>
    <p>Each dot is a decision in order. Gaps have no usable estimate. Estimates apply to this match and assume model play.
      {accuracy == null ? ' Accuracy and move labels need stronger evidence.' : ' Accuracy covers graded choices only.'}
      {' '}History and stats stay the same.</p>
  </details>;
}

export function GameReview({ phase, snapshot, index, canPractice, busy, onSelect, onWatch, onPractice, onRetry, onClose }: GameReviewProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const decision = snapshot.decisions.find((item) => item.index === index);
  const frame = frameAt(snapshot, index);
  const { checked, total, accuracy } = coverage(snapshot);
  const ready = phase === 'ready' && total > 0;
  const unavailable = phase === 'unavailable' || (phase === 'ready' && !total);
  const title = phase === 'loading' ? 'Finding your decisions…' : unavailable ? 'Watch only' : 'Review interrupted';
  useEffect(() => {
    const el = dialog.current;
    if (el?.showModal) el.showModal();
    else el?.setAttribute('open', '');
    return () => el?.close?.();
  }, []);
  return <dialog ref={dialog} className="game-review" aria-labelledby="game-review-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header>
      <Icon name="trend" />
      <h2 id="game-review-title">Game Review</h2>
      {ready && <span className="review-count">{checked} of {total} decisions checked</span>}
      <button className="icon-button" type="button" aria-label="Close review" onClick={onClose}><Icon name="close" /></button>
    </header>
    {!ready ? <section className="review-message">
      <Icon name={phase === 'loading' ? 'hourglass' : unavailable ? 'play' : 'info'} />
      <h3 role="status">{title}</h3>
      <p>{phase === 'loading' ? 'Checking this finished game on your device.' : unavailable
        ? 'This recording has no supported decisions to review. You can still watch the replay.'
        : 'The estimates could not load. Your result is safe.'}</p>
      {phase === 'failed' && <button type="button" className="primary-button is-accent" onClick={onRetry}>Try again</button>}
      {unavailable && <button type="button" className="primary-button is-accent" onClick={() => onWatch(0)}>Watch Replay</button>}
      <button type="button" className="secondary-button" onClick={onClose}>{phase === 'loading' ? 'Cancel' : 'Back'}</button>
    </section> : <div className="review-body">
      <div className="review-overview">
        <OddsCurve snapshot={snapshot} index={index} onSelect={onSelect} />
        <MomentList snapshot={snapshot} index={index} onSelect={onSelect} />
        <div className="review-scope">
          <strong>{accuracy == null ? 'Accuracy withheld' : `${accuracy}% accuracy`}</strong>
          <span>Model estimates. Perfect play may differ.</span>
        </div>
        <Method snapshot={snapshot} />
      </div>
      <section className="review-detail" aria-label="Decision comparison">
        <div className="review-evidence" key={index}>
          <div className="review-line review-index">
            <strong>{decision ? `Turn ${decision.turn} · Move ${index + 1}` : `Replay position ${index}`}</strong>
            {busy && frame && <span>Checking more…</span>}
          </div>
          {frame ? <Evidence snapshot={snapshot} frame={frame} index={index} decision={decision} />
            : busy ? <p role="status">Estimating this position…</p>
              : <div className="review-missing"><p role="status">No estimate for this position.</p>
                <button type="button" onClick={onRetry}>Try again</button></div>}
        </div>
        <div className="review-actions">
          <button type="button" onClick={() => onWatch(index)}><Icon name="play" /> See in replay</button>
          {decision && canPractice && <button type="button" className="review-practice" onClick={() => onPractice(index)}>
            <Icon name="undo" /> Try another move
          </button>}
        </div>
      </section>
    </div>}
  </dialog>;
}
