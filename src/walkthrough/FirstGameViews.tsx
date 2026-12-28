import { useEffect, useState } from 'react';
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
  const moment = firstGameTip(game, prompt, viewerId);
  const [shown, setShown] = useState(moment);
  if (moment !== shown) {
    // Adjusting state while rendering, as React suggests in place of an effect.
    setShown(moment);
    if (shown) setSeen((tips) => [...tips, shown]);
  }
  const tip = moment && !seen.includes(moment) ? moment : null;
  const finished = seen.length >= Object.keys(FIRST_GAME_TIPS).length;
  useEffect(() => {
    if (finished) onEnd();
  }, [finished, onEnd]);
  if (!tip) return null;
  return (
    <aside className="first-game-tip glass-panel" aria-label="First game tip">
      <p role="status">{FIRST_GAME_TIPS[tip]}</p>
      <div>
        <button type="button" className="primary-button" onClick={() => setSeen((tips) => [...tips, tip])}>Got it</button>
        <button type="button" className="secondary-button" onClick={onEnd}>Stop tips</button>
      </div>
    </aside>
  );
}
