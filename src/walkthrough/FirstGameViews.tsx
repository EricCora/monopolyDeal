import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { GameState, TurnPrompt } from '../engine';
import { FIRST_GAME_TIPS, firstGameTip, type FirstGameTip } from './firstGame';
import './firstGame.css';

export function FirstGameOffer({ onStart, onSkip }: { onStart: () => void; onSkip: () => void }) {
  return (
    <section className="first-game-offer glass-panel" aria-label="First game">
      <p><strong>New to Monopoly Deal?</strong> Play an easy game with short tips.</p>
      <div>
        <button type="button" className="primary-button" onClick={onStart}>Guided first game</button>
        <button type="button" className="secondary-button" onClick={onSkip}>Not now</button>
      </div>
    </section>
  );
}

/** One tip at a time. A tip is spent once the player dismisses it or moves past its moment. */
export function FirstGameTips({ game, prompt, viewerId, onEnd }: { game: GameState; prompt: TurnPrompt; viewerId: string; onEnd: () => void }) {
  const [seen, setSeen] = useState<FirstGameTip[]>([]);
  const moment = firstGameTip(game, prompt, viewerId, seen);
  const [shown, setShown] = useState(moment);
  if (moment !== shown) {
    // Adjusting state while rendering, as React suggests in place of an effect.
    setShown(moment);
    // An attack can be answered for the player before it can be read, so only Got it spends that tip.
    if (shown && shown !== 'charged') setSeen((tips) => [...tips, shown]);
  }
  const tip = moment;
  const finished = seen.length >= Object.keys(FIRST_GAME_TIPS).length;
  useEffect(() => {
    if (finished) onEnd();
  }, [finished, onEnd]);
  // The table moves down by the tip's height, so the tip covers nothing.
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) return;
    const root = document.documentElement.style;
    const measure = () => root.setProperty('--first-game-tip-space', `${element.offsetTop + element.offsetHeight}px`);
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(element);
    return () => {
      observer?.disconnect();
      root.removeProperty('--first-game-tip-space');
    };
  }, [tip]);
  if (!tip) return null;
  return (
    <aside ref={panel} className="first-game-tip glass-panel" aria-label="First game tip">
      <p role="status">{FIRST_GAME_TIPS[tip]}</p>
      <div>
        <button type="button" className="primary-button" onClick={() => setSeen((tips) => [...tips, tip])}>Got it</button>
        <button type="button" className="secondary-button" onClick={onEnd}>Stop tips</button>
      </div>
    </aside>
  );
}
