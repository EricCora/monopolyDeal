import { useEffect, useRef } from 'react';
import type { WinningPlay } from '../table/winningPlay';
import { CardView } from './CardView';
import { Icon } from './icons';
import './winningPlay.css';

const REVEAL_MS = 1400;

/** A top-layer dialog keeps the finished table visible but not interactive. */
export function WinningPlayReveal({ play, reducedMotion, onFinish }: {
  play: WinningPlay;
  reducedMotion: boolean;
  onFinish: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    if (node && !node.open) {
      if (typeof node.showModal === 'function') node.showModal();
      else node.setAttribute('open', '');
    }
    const timer = window.setTimeout(onFinish, REVEAL_MS);
    return () => {
      window.clearTimeout(timer);
      if (node?.open && typeof node.close === 'function') node.close();
    };
  }, [onFinish]);

  const wonOnSets = play.completeSets >= play.neededSets;
  return (
    <dialog
      ref={dialog}
      data-winning-play
      data-reduced-motion={reducedMotion}
      className="winning-play"
      aria-label="Winning play"
      aria-describedby="winning-play-result"
      onCancel={(event) => { event.preventDefault(); onFinish(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onFinish(); }}
    >
      <div className="winning-play-content">
        <p className="winning-play-kicker"><Icon name="trophy" /> {play.caption}</p>
        {play.set ? (
          <div className="winning-play-cards" aria-hidden="true">
            {play.set.entries.map((entry) => (
              <div key={entry.cardId} className="winning-play-card" data-arriving={play.set?.arriving.includes(entry.cardId) || undefined}>
                <CardView cardId={entry.cardId} assignedColor={entry.assignedColor} gameVariant={play.variant} width={60} decorative />
              </div>
            ))}
          </div>
        ) : null}
        <p className="winning-play-result" id="winning-play-result">
          <strong>{play.winner === 'You' ? 'You win!' : `${play.winner} wins!`}</strong>
          <span>{wonOnSets ? `${play.completeSets} of ${play.neededSets} sets` : `${play.completeSets} complete ${play.completeSets === 1 ? 'set' : 'sets'}`}</span>
        </p>
        <button type="button" className="winning-play-skip" onClick={onFinish}>Show results</button>
      </div>
    </dialog>
  );
}
