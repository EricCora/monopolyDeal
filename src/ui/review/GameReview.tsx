import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/icons';
import type { ReviewPhase } from './controller';
import {
  chartSeries, chartValue, choiceLabel, comparison, comparisonNote, coverage, displayedValue, frameAt,
  immediateResult, keyMoments, MIN_GRADED_DECISIONS, point, range, trialWins,
  type Qualification, type ReviewDecision, type ReviewEstimate, type ReviewResult, type ReviewSnapshot,
} from './model';
import './gameReview.css';

export type { ReviewPhase } from './controller';

interface GameReviewProps {
  phase: ReviewPhase;
  snapshot: ReviewSnapshot;
  index: number;
  prompt?: string;
  canPractice: boolean;
  busy: boolean;
  incomplete?: boolean;
  unsupported?: boolean;
  onPause?: () => void;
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
  const value = position?.terminal ? null : chartValue(position?.before, frame?.qualification);
  const raw = frame?.qualification === 'illustrative';
  const text = position?.terminal ? 'Result' : value != null ? displayedValue(position?.before, frame?.qualification) : busy && !position ? '…' : 'Review';
  const label = position?.terminal ? 'Match over' : value == null ? busy && !position ? 'Estimating win chance' : 'Open game review'
    : `${raw ? 'Simulated wins' : 'Estimated win chance'} ${text}, range ${range(position!.before)}`;
  return <button className="review-bar" type="button" onClick={onOpen} aria-label={`${label}. Show review details`}>
    <span><Icon name="trend" /> {value != null && (raw ? 'Sim ' : 'You ')}{text}</span>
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
  if (snapshot.qualification !== 'conditional' && snapshot.qualification !== 'illustrative') {
    return <section className="review-curve">
      <strong>Comparisons only</strong>
      <p className="review-caption">The model isn’t reliable enough for odds or a score under these rules.
        You can still inspect tested choices and immediate outcomes.</p>
    </section>;
  }
  const raw = snapshot.qualification === 'illustrative';
  return <section className="review-curve" aria-label={raw ? 'Trial win rate before each decision' : 'Win chance before each decision'}>
    <div className="review-line">
      <strong>{raw ? 'Trial win rate' : 'Model win chance'}</strong>
      <span className="review-caption">Slide to explore</span>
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
        {current >= 0 && <span className="review-cursor" style={{
          left: `${mark?.x ?? (decisions.length > 1 ? 100 * current / (decisions.length - 1) : 50)}%`,
        }} />}
        {series.length === 0 && <span className="review-empty-chart">No estimates yet</span>}
        {decisions.length > 1 && <input type="range" aria-label="Explore decisions" min={0} max={decisions.length - 1}
          value={Math.max(0, current)}
          aria-valuetext={selected ? `Turn ${selected.turn}, move ${index + 1}, ${selected.played}, ${odds ? displayedValue(odds, snapshot.qualification) : 'no estimate'}` : 'Select a decision'}
          onChange={(event) => onSelect(decisions[Number(event.target.value)].index)} />}
      </div>
    </div>
    <div className="review-ticks" aria-hidden="true">
      <span>Turn {decisions[0]?.turn}</span>
      <span className="review-legend">95% simulation range</span>
      {decisions.length > 1 && <span>Turn {decisions.at(-1)?.turn}</span>}
    </div>
  </section>;
}

function MomentList({ snapshot, index, onSelect, onShowAll }: Pick<GameReviewProps, 'snapshot' | 'index' | 'onSelect'> & { onShowAll: () => void }) {
  const highlights = keyMoments(snapshot);
  return <section className="review-moments" aria-label="Key moments">
    <button type="button" className="review-ledger-toggle" aria-label="See all decisions" onClick={onShowAll}>
      <span>Key moments</span><span>View all {snapshot.decisions.length} <Icon name="chevron" /></span>
    </button>
    {highlights.map((item) => {
      const frame = frameAt(snapshot, item.index);
      const gain = choiceLabel(frame, false);
      return <button key={item.index} type="button" aria-pressed={item.index === index}
        aria-label={`Turn ${item.turn}, move ${item.index + 1}, ${item.played}. ${gain.replace('pp', 'percentage points')}`}
        onClick={() => onSelect(item.index)}>
        <span className="review-turn">T{item.turn}</span>
        <strong title={item.played}>{item.played}</strong>
        <span>{gain}</span>
        <Icon name={item.index === index ? 'check' : 'chevron'} />
      </button>;
    })}
  </section>;
}

function Ledger({ snapshot, index, onSelect, onBack }: Pick<GameReviewProps, 'snapshot' | 'index' | 'onSelect'> & {
  onBack: () => void;
}) {
  const rows = snapshot.decisions.map((item) => {
    const frame = frameAt(snapshot, item.index);
    return { item, frame, result: choiceLabel(frame, true) };
  });
  const blunders = rows.filter((row) => row.result === 'Blunder').length;
  const brilliants = rows.filter((row) => row.result === 'Brilliant').length;
  return <section className="review-ledger" aria-label="All decisions">
    <div className="review-line">
      <button type="button" onClick={onBack}><Icon name="back" /> Back to review</button>
      {(snapshot.qualification === 'conditional' || snapshot.qualification === 'illustrative') &&
        <strong>Blunders {blunders} · Brilliant {brilliants}</strong>}
    </div>
    <p className="review-caption">Your moves in order · {snapshot.qualification === 'conditional' ? 'Model win chance after your choice' :
      snapshot.qualification === 'illustrative' ? 'Simulated wins after your choice' : 'Comparisons only'} · Select one to inspect</p>
    <div className="review-rows">
      {rows.map(({ item, frame, result }) => <button type="button" key={item.index}
        aria-pressed={index === item.index} onClick={() => onSelect(item.index)}>
        <span className="review-turn">T{item.turn} · #{item.index + 1}</span>
        <strong>{item.played}</strong>
        <span>{frame?.detail ? displayedValue(frame.detail.after, snapshot.qualification) : '—'}</span>
        <span>{result}</span>
        <Icon name="chevron" />
      </button>)}
    </div>
  </section>;
}

function EstimateRow({ label, title, estimate, tier, highlight = false }: {
  label: string; title?: string; estimate: ReviewEstimate; tier?: Qualification; highlight?: boolean;
}) {
  const value = displayedValue(estimate, tier);
  return <div className="review-option" data-highlight={highlight}>
    <div className="review-option-copy">
      <span>{label}</span>
      {title && <strong>{title}</strong>}
    </div>
    <div className="review-numbers">
      <strong>{value}</strong>
      {value !== 'Withheld' && <span>{immediateResult(estimate) ?? range(estimate)}</span>}
    </div>
  </div>;
}

const alternativeStatus = {
  worse: 'Your move ahead', sensitive: 'Models disagree', uncertain: 'No clear edge',
  supported: 'Alternative ahead', insufficient: 'Too little evidence',
};

function ComparedMoves({ detail, tier }: { detail: NonNullable<ReviewResult['detail']>; tier?: Qualification }) {
  const signed = (n: number) => n > 0 ? `+${n}` : n === 0 ? '0' : `−${-n}`;
  return <section className="review-others" aria-label="Compare tested moves">
    <h3>Compared with your choice</h3>
    <p>{trialWins(detail.after) && (tier === 'conditional' || tier === 'illustrative') ? `Your seat won ${trialWins(detail.after)} trials. ` : ''}
      Smoothed differences in percentage points (pp). A range across zero is inconclusive.</p>
    {detail.alternatives.map((alt, i) => <div className="review-other" key={i}>
      <EstimateRow label={alternativeStatus[alt.status]} title={alt.label} estimate={alt.estimate} tier={tier} />
      {tier === 'conditional' && trialWins(alt.estimate) && <p>{trialWins(alt.estimate)} trials won</p>}
      {alt.delta != null && point(alt.estimate) != null && alt.status !== 'insufficient' &&
        <p>Difference {signed(alt.delta)} pp · Range {signed(alt.low)} to {signed(alt.high)} pp</p>}
      {alt.estimate.censored > 0 && <p>{alt.estimate.censored} of {alt.estimate.simulations} unfinished</p>}
    </div>)}
    {detail.lossRange && <p>Regret for this move: {detail.lossRange.low}–{detail.lossRange.high} pp (match-wide range).</p>}
    {detail.after.censored > 0 && <p>Your move: {detail.after.censored} of {detail.after.simulations} unfinished.</p>}
  </section>;
}

function Evidence({ snapshot, frame, index, decision, busy, data, prompt }: {
  snapshot: ReviewSnapshot; frame: ReviewResult; index: number; decision?: ReviewDecision; busy: boolean; data: boolean; prompt?: string;
}) {
  const { position, detail } = frame;
  if (!position) return null;
  if (position.terminal) {
    return <p>The match is over. The final result is known. Select a decision to review it.</p>;
  }
  const { alternative, award } = comparison(frame);
  const next = frameAt(snapshot, index + 1)?.position;
  const simulations = Math.max(position.before.simulations, detail?.after.simulations ?? 0,
    ...(detail?.alternatives.map((alt) => alt.estimate.simulations) ?? []));
  const canCompare = detail && point(detail.after) != null && point(position.before) != null;
  const tested = canCompare ? detail.alternatives.filter((alt) => alt !== alternative) : [];
  const win = detail?.alternatives.find((alt) => immediateResult(alt.estimate) === 'Wins now');
  const trap = detail?.alternatives.find((alt) => immediateResult(alt.estimate) === 'Loses now');
  const contender = !alternative ? win ?? trap ?? tested.find((alt) => alt.status !== 'insufficient') : undefined;
  const tier = snapshot.qualification;
  if (data && detail) return <>
    <ComparedMoves detail={detail} tier={tier} />
    {next && !next.terminal && chartValue(next.before, tier) != null && (
      <p className="review-new-info"><strong>Next position · {displayedValue(next.before, tier)}</strong> ({range(next.before)}).
        {' '}Includes newly visible information. Excluded from regret.</p>
    )}
  </>;
  return <>
    <div className="review-verdict" aria-live="polite" aria-atomic="true">
      {award && <span className="review-award"><Icon name={award === 'Brilliant' ? 'sparkles' : 'flag'} />{award}</span>}
      {!detail && decision ? <h3>{busy ? 'Comparing your move…' : 'Comparison paused'}</h3> : alternative ? <>
        <h3>{alternative.delta} pp <span>estimated regret</span></h3>
        <p>{win ? `You had an immediate win · ${alternative.low}–${alternative.high} pp ahead` :
          <>Alternative ahead by {alternative.low}–{alternative.high} <span className="review-points">percentage points</span>
            <abbr className="review-unit" title="percentage points">pp</abbr></>}</p>
      </> : <h3>{comparisonNote(frame)}</h3>}
    </div>
    <div className="review-options">
      <EstimateRow label={prompt ?? 'Before the move'} estimate={position.before} tier={tier} />
      {detail && <EstimateRow label="After your choice" title={decision?.played} estimate={detail.after} tier={tier} />}
      {alternative && <EstimateRow label="Best supported alternative" title={alternative.label} estimate={alternative.estimate} tier={tier} highlight />}
      {contender && <EstimateRow tier={tier} label={win ? 'Immediate win' : trap ? 'Immediate loss' : `Also tested · ${alternativeStatus[contender.status]}`}
        title={contender.label} estimate={contender.estimate} highlight={Boolean(win)} />}
    </div>
    <p className="review-caption">{simulations ? `${simulations} simulations` : 'Known outcome'}
      {position.before.censored ? ` · ${position.before.censored} unfinished` : ''}
      {detail && decision ? ` · ${detail.alternatives.length} of ${Math.max(0, decision.choices - 1)} alternatives tested` : ''}</p>
  </>;
}

function Method({ snapshot }: { snapshot: ReviewSnapshot }) {
  const { evaluated, graded, total } = coverage(snapshot);
  return <section className="review-method" aria-label="How to read this review">
    {snapshot.qualification !== 'conditional' && <p>{snapshot.qualification === 'illustrative' ?
      'Simulation only. These rules or bots don’t have enough validation to show calibrated odds or an accuracy score. The chart shows trial win rates; counts are wins over trials.' :
      'Comparisons only. This model is not reliable enough for odds, grades or awards under these rules.'}</p>}
    <h3>What did you know at the time?</h3>
    <p>Each dot is one of your decisions. Before the move, the model plays from your seat. After your choice, it plays
      your move first on the same possible deals. No peeking at the actual draw or other hands.</p>
    <p>Shading and ranges show 95% simulation intervals, not guaranteed odds against a person. Each estimate uses the
      displayed number of possible deals. Two styles of play test how comparisons depend on the whole table’s choices.
      Unseen cards are sampled from compatible deals. The model assumes blind draws and can miss clues.
      Gaps mean no usable estimate yet.</p>
    <p>Odds and differences use the usual bot model. Comparison ranges also allow for more aggressive play.
      A supported difference means both styles agree on the direction, not the size.</p>
    <p>Smoothed odds = (wins + ½) ÷ (trials + 1), rounded to whole percentages and limited to 1–99%.
      That’s why differences can vary slightly from raw win rates. Only a known outcome earns 0% or 100%.</p>
    <h3>What else could you have played?</h3>
    <p>Regret is the estimated chance of winning you gave up versus the strongest supported alternative tested.
      One percentage point (pp) is the gap from 50% to 51%. New information at the next position is separate.</p>
    <p>Wins now or Loses now means the move itself visibly ends the game. This needs no simulation.
      A winning move can exist without a blunder: another move might still win later.</p>
    <p>Blunder means at least 10 points were at stake, even after allowing for uncertainty across the match.
      Brilliant requires an unexpected play that clearly beats every other choice by at least 10 points.
      Close calls get neither label.</p>
    <h3>{graded ? `${graded.accuracy}% accuracy` : 'Accuracy withheld'}
      {snapshot.qualification === 'conditional' ? ` · ${evaluated} of ${total} graded` : ''}</h3>
    <p>Start at 100 and subtract the average points left on the table against tested moves.
      Only complete comparisons with a clear difference and stable results across both styles count.
      Close options still contribute to that decision’s range. The range accounts for
      uncertainty across the match. A score needs at least {MIN_GRADED_DECISIONS} graded choices and covers only
      those choices. A high score does not mean perfect play.</p>
    <p>Only finished solo games are reviewed. Try another move to practice from the original position.
      Your result, history and stats stay the same.</p>
  </section>;
}

export function GameReview({ phase, snapshot, index, prompt, canPractice, busy, incomplete, unsupported, onPause,
  onSelect, onWatch, onPractice, onRetry, onClose }: GameReviewProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [help, setHelp] = useState(false);
  const [dataIndex, setDataIndex] = useState<number | null>(null);
  const [ledger, setLedger] = useState(false);
  const { decisions } = snapshot;
  const decision = decisions.find((item) => item.index === index);
  const previous = [...decisions].reverse().find((item) => item.index < index);
  const next = decisions.find((item) => item.index > index);
  const frame = frameAt(snapshot, index);
  const canExpand = Boolean(frame?.detail?.alternatives.length);
  const data = canExpand && index === dataIndex;
  const select = (target: number) => { setLedger(false); setDataIndex(null); onSelect(target); };
  const { checked, total, evaluated, graded } = coverage(snapshot);
  const ready = phase === 'ready' && total > 0;
  const unavailable = phase === 'unavailable' || (phase === 'ready' && !total);
  const title = phase === 'loading' ? 'Finding your decisions…' : unavailable ? 'Watch only' : 'Review interrupted';
  useEffect(() => {
    const el = dialog.current;
    if (el?.showModal) el.showModal();
    else el?.setAttribute('open', '');
    return () => el?.close?.();
  }, []);
  useEffect(() => { dialog.current?.scrollTo?.({ top: 0 }); }, [ledger, help]);
  return <dialog ref={dialog} className="game-review" aria-labelledby="game-review-title"
    onCancel={(event) => {
      event.preventDefault();
      if (help) setHelp(false);
      else if (ledger) setLedger(false);
      else if (data) setDataIndex(null);
      else onClose();
    }}>
    <header>
      <Icon name="trend" />
      <h2 id="game-review-title">Game Review</h2>
      {ready && <>
        <span className="review-count">
          <span>{checked} of {total} checked</span>
          <progress value={checked} max={total} aria-label="Decisions checked" />
        </span>
        {busy && onPause ? <button className="review-progress" type="button" onClick={onPause} aria-label="Pause review">
          <Icon name="pause" /><span>Pause</span>
        </button> : incomplete ? <button className="review-progress" type="button" onClick={onRetry} aria-label="Continue review">
          <Icon name="play" /><span>Continue</span>
        </button> : null}
        <div className="review-accuracy">
          {snapshot.qualification === 'conditional' ? <>
            <strong>{graded ? `${graded.accuracy}% ${checked < total ? 'early ' : ''}accuracy` : 'Accuracy withheld'}</strong>
            <span>{graded ? `${graded.low}–${graded.high}% · ${evaluated}/${total} graded`
              : `${evaluated}/${total} graded · Need ${MIN_GRADED_DECISIONS}`}</span>
          </> : snapshot.qualification === 'illustrative' ? <>
            <strong>Simulation only</strong><span>Wins / trials · No score</span>
          </> : <><strong>Odds withheld</strong><span>Comparisons only</span></>}
        </div>
        <button className="icon-button review-help" type="button" aria-label={help ? 'Back to decisions' : 'How to read this review'}
          aria-pressed={help} onClick={() => setHelp(!help)}><Icon name={help ? 'back' : 'info'} /></button>
      </>}
      <button className="icon-button review-close" type="button" aria-label="Close review" onClick={onClose}><Icon name="close" /></button>
    </header>
    {!ready ? <section className="review-message">
      <Icon name={phase === 'loading' ? 'hourglass' : unavailable ? 'play' : 'info'} />
      <h3 role="status">{title}</h3>
      <p>{phase === 'loading' ? 'Checking this finished game on your device.' : unavailable
        ? 'This recording has no supported decisions to review. You can still watch the replay.'
        : 'The estimates could not load. Your result is safe.'}</p>
      {phase === 'failed' && <button type="button" className="primary-button is-accent" onClick={onRetry}>Try again</button>}
      {phase !== 'loading' && <button type="button" className="secondary-button" onClick={() => onWatch(0)}>Watch Replay</button>}
      <button type="button" className="secondary-button" onClick={onClose}>{phase === 'loading' ? 'Cancel' : 'Back'}</button>
    </section> : help ? <Method snapshot={snapshot} /> : ledger ?
      <Ledger snapshot={snapshot} index={index} onSelect={select} onBack={() => setLedger(false)} /> : <div className="review-body">
      <div className="review-overview">
        <OddsCurve snapshot={snapshot} index={index} onSelect={select} />
        <MomentList snapshot={snapshot} index={index} onSelect={select} onShowAll={() => setLedger(true)} />
        <p className="review-scope">Model estimates. Perfect play may differ.</p>
      </div>
      <section className="review-detail" aria-label="Decision comparison">
        <div className="review-index">
          <button type="button" onClick={() => previous && select(previous.index)}
            disabled={!previous} aria-label="Previous decision"><Icon name="back" /></button>
          <strong>{decision ? `Turn ${decision.turn} · Move ${index + 1}` : `Replay position ${index}`}</strong>
          <button type="button" onClick={() => next && select(next.index)}
            disabled={!next} aria-label="Next decision"><Icon name="chevron" /></button>
        </div>
        <div className="review-evidence" key={`${index}:${data}`} tabIndex={0} role="region"
          aria-label={data ? 'Comparison details' : 'Move estimates'}>
          {frame ? <Evidence snapshot={snapshot} frame={frame} index={index} decision={decision} busy={busy} data={data} prompt={prompt} />
            : <div className="review-missing">
              {decision && <h3>{decision.played}</h3>}
              <p role="status">{unsupported ? 'Not enough visible information to evaluate this position.'
                : busy ? 'Simulating possible deals on your device…' : 'No estimate for this position.'}</p>
              {!busy && !unsupported && <button type="button" className="secondary-button" onClick={onRetry}>Try again</button>}
            </div>}
        </div>
        <div className="review-actions">
          {canExpand && <button type="button" className="review-data" aria-pressed={data}
            aria-label={data ? 'Back to move estimates' : 'Compare tested moves'}
            onClick={() => setDataIndex(data ? null : index)}>
            <Icon name={data ? 'back' : 'list'} /><span>{data ? 'Back' : 'Data'}</span>
          </button>}
          <button type="button" onClick={() => onWatch(index)}><Icon name="play" /> See in replay</button>
          {decision && canPractice && <button type="button" className="review-practice" onClick={() => onPractice(index)}
            aria-description="Continue in a practice copy without changing your result or stats.">
            <Icon name="undo" /> Try another move
          </button>}
        </div>
      </section>
    </div>}
  </dialog>;
}
