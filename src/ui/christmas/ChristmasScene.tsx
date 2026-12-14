import { useContext, useEffect, useRef, type CSSProperties } from 'react';
import { ChristmasTheme } from './theme';
import { winterLight, type Surface } from './light';

export function ChristmasScene({ surface, celebration }: { surface: Surface; celebration?: string }) {
  const theme = useContext(ChristmasTheme);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!theme || !canvas.current) return;
    return winterLight(canvas.current, surface, theme.pink, theme.still);
  }, [theme, surface]);
  if (!theme) return null;
  return (
    <div className={`christmas-scene is-${surface}${surface === 'room' ? ' christmas-sky' : ''}`} aria-hidden="true">
      <canvas ref={canvas} />
      {celebration && !theme.still && <div key={celebration} className="christmas-wave" />}
    </div>
  );
}

export function ChristmasScore({ count, goal, size = 16 }: { count: number; goal: number; size?: number }) {
  const theme = useContext(ChristmasTheme);
  if (!theme) return null;
  return (
    <span className="christmas-score" aria-hidden="true" style={{ '--bauble': `${size}px` } as CSSProperties}>
      {Array.from({ length: goal }, (_, index) => <span key={index} data-lit={index < count} />)}
    </span>
  );
}
