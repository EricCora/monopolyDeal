import { useEffect, useRef, useState } from 'react';
import { formatPropertyColor } from '../../cards/catalog';
import { CardView } from '../../ui/components/CardView';
import { finalPlayUrl, type FinalPlay } from './replay';
import './finalPlay.css';

function ShareReplay({ replay }: { replay: FinalPlay }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'manual'>('idle');
  const url = finalPlayUrl(replay, window.location.origin);

  async function share() {
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Watch the final play', url });
        return;
      }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setStatus('copied');
    } catch {
      setStatus('manual');
    }
  }

  return (
    <>
      <button type="button" className="secondary-button" onClick={() => void share()}>Share replay</button>
      {status === 'copied' ? <span role="status">Replay link copied.</span> : null}
      {status === 'manual' ? <input aria-label="Replay link" readOnly value={url} onFocus={(event) => event.target.select()} /> : null}
    </>
  );
}

export function FinalPlayActions({ replay, onWatch }: { replay: FinalPlay; onWatch: () => void }) {
  return (
    <div className="final-play-actions">
      <button type="button" className="secondary-button" onClick={onWatch}>Watch final play</button>
      <ShareReplay replay={replay} />
    </div>
  );
}

export function FinalPlayView({ replay, reducedMotion, onClose, onRematch, leadIn, rematchLabel, rematchStatus, rematchPending, shared }: {
  replay: FinalPlay;
  reducedMotion: boolean;
  onClose: () => void;
  onRematch?: () => void;
  leadIn?: string[];
  rematchLabel?: string;
  rematchStatus?: string;
  rematchPending?: boolean;
  shared?: boolean;
}) {
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(true);
  const dialog = useRef<HTMLDialogElement>(null);
  const transferStep = replay.counters + 1;
  const finalStep = transferStep + 1;
  const transferred = step >= transferStep;
  const finished = step === finalStep;
  const counter = step > 0 && step <= replay.counters;
  const caption = finished ? `${replay.winner} wins!`
    : transferred ? `${replay.winner} takes the ${formatPropertyColor(replay.color)} set.`
      : counter ? `${step % 2 ? replay.rival : replay.winner} plays Just Say No.`
        : `${replay.winner} plays Deal Breaker on ${replay.rival}.`;

  useEffect(() => {
    if (shared) return;
    const node = dialog.current;
    if (!node || node.open) return;
    if (typeof node.showModal === 'function') node.showModal();
    else node.setAttribute('open', '');
  }, [shared]);

  useEffect(() => {
    if (!playing || finished) return;
    const timer = window.setTimeout(() => setStep(step + 1), transferred ? 1450 : 1650);
    return () => window.clearTimeout(timer);
  }, [finished, playing, step, transferred]);

  const panel = (
    <div className="final-play-panel" data-reduced-motion={reducedMotion}>
      <div className="final-play-title">
        <h1>Final play</h1>
        <button type="button" className="secondary-button" disabled={rematchPending} onClick={onClose}>{shared ? 'Back to game' : 'Close'}</button>
      </div>
      {leadIn?.length ? <section className="closing-turn"><h2>Earlier this turn</h2>
        <ol>{leadIn.map((line, i) => <li key={i}>{line}</li>)}</ol></section> : null}
      <p role="status" className="final-play-caption">{caption}</p>
      <div className="final-play-exchange">
        {transferred ? <strong>{replay.winningSets} complete sets</strong>
          : <CardView key={step} cardId={counter ? 'just_say_no' : 'deal_breaker'} gameVariant={replay.variant} width={64} decorative />}
      </div>
      <div className="final-play-board" aria-label="Stolen set ownership">
        {[replay.rival, replay.winner].map((name, index) => (
          <section key={index} className="final-play-seat" aria-label={index ? 'Attacker' : 'Defender'}>
            <h2>{name}</h2>
            {(transferred ? index === 1 : index === 0) ? (
              <div className="final-play-set" data-transferred={transferred} key={transferred ? 'stolen' : 'held'} role="group" aria-label={`${formatPropertyColor(replay.color)} set`}>
                {replay.cards.map((id, cardIndex) => (
                  <CardView key={cardIndex} cardId={id} assignedColor={replay.color} gameVariant={replay.variant} width={48} decorative />
                ))}
              </div>
            ) : <p>{transferred ? 'Set stolen' : `${replay.winningSets - 1} complete sets`}</p>}
          </section>
        ))}
      </div>
      <div className="final-play-actions">
        <button type="button" className="secondary-button" onClick={() => {
          if (finished) { setStep(0); setPlaying(true); }
          else setPlaying(!playing);
        }}>{finished ? 'Play again' : playing ? 'Pause' : 'Resume'}</button>
        <ShareReplay replay={replay} />
        {onRematch ? <button type="button" className="primary-button" disabled={rematchPending} onClick={onRematch}>{rematchLabel ?? 'Rematch'}</button> : null}
      </div>
      {rematchStatus ? <p role="status">{rematchStatus}</p> : null}
      {shared && replay.match && /iPad|iPhone|iPod/.test(navigator.userAgent) ? (
        <a href={`monopolydeal://rematch?match=${replay.match}`}>Rematch in the iPhone app</a>
      ) : null}
    </div>
  );

  if (shared) return <main className="final-play-page">{panel}</main>;
  return (
    <dialog ref={dialog} aria-label="Final play" className="final-play-dialog" onCancel={(event) => {
      event.preventDefault();
      if (!rematchPending) onClose();
    }}>
      {panel}
    </dialog>
  );
}
