import { ChristmasScore } from '../christmas/ChristmasScene';
import { useEffect, useRef, useState } from 'react';
import type { WinningPlay } from '../table/winningPlay';
import { CardView } from './CardView';
import { Icon } from './icons';
import './winningPlay.css';

const SETS_AT_MS = 610;
const SCORE_AT_MS = 920;
const REVEAL_MS = 1850;

/** A top-layer dialog keeps the finished table visible but not interactive. */
export function WinningPlayReveal({ play, reducedMotion, onFinish }: {
  play: WinningPlay;
  reducedMotion: boolean;
  onFinish: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [phase, setPhase] = useState<'play' | 'sets' | 'score'>('play');
  const showSets = reducedMotion || !play.set || phase !== 'play';
  const setCount = reducedMotion || !play.set || phase === 'score' ? play.completeSets : play.previousCompleteSets;

  useEffect(() => {
    const node = dialog.current;
    if (node && !node.open) {
      if (typeof node.showModal === 'function') node.showModal();
      else node.setAttribute('open', '');
    }
    const timers = [
      window.setTimeout(() => setPhase('sets'), SETS_AT_MS),
      window.setTimeout(() => setPhase('score'), SCORE_AT_MS),
      window.setTimeout(onFinish, REVEAL_MS),
    ];
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      if (node?.open && typeof node.close === 'function') node.close();
    };
  }, [onFinish]);

  const wonOnSets = play.completeSets >= play.neededSets;
  return (
    <dialog
      ref={dialog}
      data-winning-play
      data-reduced-motion={reducedMotion}
      data-phase={showSets ? 'sets' : 'play'}
      className="winning-play"
      aria-label="Winning play"
      aria-describedby="winning-play-result"
      onCancel={(event) => { event.preventDefault(); onFinish(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onFinish(); }}
    >
      <div className="winning-play-content">
        <p className="winning-play-kicker"><Icon name={play.botWon ? 'flag' : 'trophy'} /> {play.caption}</p>
        {!showSets && play.set ? (
          <div className="winning-play-cards" aria-hidden="true">
            {play.set.entries.map((entry) => (
              <div key={entry.cardId} className="winning-play-card" data-arriving={play.set?.arriving.includes(entry.cardId) || undefined}>
                <CardView cardId={entry.cardId} assignedColor={entry.assignedColor} gameVariant={play.variant} width={60} decorative />
              </div>
            ))}
          </div>
        ) : showSets && play.winnerSets.length > 0 ? (
          <ul className="winning-play-stacks" aria-label="Winner’s completed sets">
            {play.winnerSets.map((set) => (
              <li
                key={set.entries[0]?.cardId}
                className="winning-play-stack"
                data-decisive={set.isDecisive || undefined}
                aria-label={set.isDecisive ? `${set.label}, winning set` : set.label}
              >
                <div className="winning-play-stack-cards" aria-hidden="true">
                  {set.entries.map((entry, index) => (
                    <div key={entry.cardId} className="winning-play-thumbnail" style={{ zIndex: set.entries.length - index }}>
                      <CardView cardId={entry.cardId} assignedColor={entry.assignedColor} gameVariant={play.variant} width={34} decorative />
                    </div>
                  ))}
                </div>
                <span>{set.label}</span>
              </li>
            ))}
          </ul>
        ) : null}
        <p className="winning-play-result" id="winning-play-result">
          <strong>{play.botWon ? `${play.winner} wins` : play.winner === 'You' ? 'You win!' : `${play.winner} wins!`}</strong>
          <ChristmasScore count={setCount} goal={play.neededSets} size={22} />
          <span className="winning-play-count" key={setCount} data-set-count={setCount}>
            {wonOnSets ? `${setCount} of ${play.neededSets} sets` : `${setCount} complete ${setCount === 1 ? 'set' : 'sets'}`}
          </span>
        </p>
        <button type="button" className="winning-play-skip" onClick={onFinish}>Show results</button>
      </div>
    </dialog>
  );
}
