import { useEffect, useState } from 'react';

/** A phone on its side: wider than tall and short. Mirrors `isLandscape` in `TableView.swift`. */
export const LANDSCAPE_PHONE_QUERY = '(orientation: landscape) and (max-height: 520px)';

/** Whether the table should use the landscape layout: opponents along the top, a large hand at the bottom. */
export function useLandscapePhone(): boolean {
  return useMedia(LANDSCAPE_PHONE_QUERY);
}

/** Wide web views also have space for the opponent strip and action dock. */
export function useWideCircuit(): boolean {
  return useMedia('(orientation: landscape) and (min-width: 900px) and (min-height: 521px)');
}

function useMedia(media: string): boolean {
  const query = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(media) : null;
  const [matches, setMatches] = useState(() => query?.matches ?? false);
  useEffect(() => {
    if (!query) return undefined;
    const sync = () => setMatches(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
    // The query string never changes, so one listener is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return matches;
}

// Lower corners of a tilted card extend below its baseline; leave room for the arc
// and rotation rather than putting any card copy below the viewport.
export const LANDSCAPE_HAND_BOTTOM_CLEARANCE = 18;

/** Keep enough height for the hand and the turn controls on a short screen. */
export function landscapeHandWidth(height: number): number {
  return Math.max(48, Math.min(128, Math.round(height * 0.27), Math.round((height - 96) * 0.36)));
}
