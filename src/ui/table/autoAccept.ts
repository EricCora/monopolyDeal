import { useEffect, useRef, useState } from 'react';
import type { CounterRequest, GameState, LegalAction } from '../../engine/types';
import { counterCopy, lossLine } from './promptCopy';

// Against bots, a response with only one answer is given for you, out loud. Mirrors SkipAccept.swift.

export const SKIP_ACCEPT_DELAY_MS = 900;
const NOTICE_MS = 4000;

/** The one answer to give, or null when the player should be asked. */
export function autoAccept(game: GameState, viewerId: string, legal: LegalAction[]): LegalAction | null {
  if (game.pending?.kind !== 'counter' || game.pending.payload.awaitingPlayerId !== viewerId) return null;
  // Another person must never learn anything from how fast an answer came.
  const onlyBots = game.players.every((player) => (player.id === viewerId ? player.controller !== 'bot' : player.controller === 'bot'));
  const [only] = legal;
  return onlyBots && legal.length === 1 && only.action.type === 'counter_response' && !only.action.useJustSayNo ? only : null;
}

export function skipNotice(game: GameState, request: CounterRequest, viewerId: string): string {
  const { heading } = counterCopy(game, request, viewerId);
  return request.chain.length === 0 ? `${heading} on you.` : `${heading}.`;
}

/**
 * Answers after a short, visible pause. Anything that changes the table, pauses it or hides
 * the page restarts or cancels the wait, so the answer is given at most once.
 */
export function useAutoAccept({ game, viewerId, legalActions, enabled, onRun }: {
  game: GameState;
  viewerId: string | undefined;
  legalActions: LegalAction[];
  enabled: boolean;
  onRun: (action: LegalAction['action'], legal: LegalAction) => void;
}): { skipping: boolean; notice: string | null } {
  const legal = viewerId ? autoAccept(game, viewerId, legalActions) : null;
  const key = legal ? `${game.createdAt}:${game.history.length}` : null;
  const line = legal && viewerId && game.pending?.kind === 'counter' ? skipNotice(game, game.pending.payload, viewerId) : null;
  const [asked, setAsked] = useState<{ key: string; text: string; createdAt: number; at: number; done?: boolean } | null>(null);
  const shown = asked && !asked.done ? asked : null;
  // A steal names no card until the bot picks it, so the line is replaced once it has.
  const loss = shown && viewerId && shown.createdAt === game.createdAt
    ? game.history.slice(shown.at).map((event) => lossLine(game, event, viewerId)).find(Boolean)
    : null;
  const text = shown ? loss ?? shown.text : null;
  const noticeKey = shown ? `${shown.key}|${text}` : null;
  /** An answer the table didn't take: ask for it instead of trying again. */
  const [refused, setRefused] = useState<string | null>(null);
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden');
  const run = useRef(() => {});
  useEffect(() => {
    run.current = () => { if (legal) onRun(legal.action, legal); };
  });

  if (key && line && refused !== key && (asked?.key !== key || asked.done)) setAsked({ key, text: line, createdAt: game.createdAt, at: game.history.length });
  /** A request still on its way must not be sent twice, even if the table was blocked meanwhile. */
  const sent = useRef<string | null>(null);
  // Once the response is over, a rematch or a loaded game may reach the same point again.
  const responding = game.pending?.kind === 'counter';
  if (!responding && refused !== null) setRefused(null);
  useEffect(() => {
    if (!responding) sent.current = null;
  }, [responding]);

  useEffect(() => {
    const onChange = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);

  const waiting = Boolean(key) && enabled && visible && refused !== key;
  useEffect(() => {
    if (!waiting || !key) return undefined;
    let check = 0;
    const giveUp = () => { check = window.setTimeout(() => setRefused(key), NOTICE_MS); };
    const timer = window.setTimeout(() => {
      if (sent.current !== key) {
        sent.current = key;
        run.current();
      }
      giveUp();
    }, SKIP_ACCEPT_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(check);
    };
  }, [waiting, key]);

  // The notice only starts to run out once its answer has gone, so a paused table keeps it.
  const unanswered = Boolean(shown) && key === shown?.key && refused !== key;
  useEffect(() => {
    if (!noticeKey || unanswered) return undefined;
    const timer = window.setTimeout(() => setAsked((current) => current && { ...current, done: true }), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [noticeKey, unanswered]);

  return { skipping: Boolean(key) && refused !== key, notice: text };
}
