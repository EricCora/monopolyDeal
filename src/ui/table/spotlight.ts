import { getCardDefinition } from '../../cards/catalog';
import { isGameOver } from '../../engine';
import type { GameEvent, GameState, PlayerState } from '../../engine/types';

export interface PlaySpotlightCue {
  cardId: string;
  playerId: string;
  playerName: string;
  isJustSayNo: boolean;
}

function actorFromEvent(event: GameEvent, players: PlayerState[]): string | null {
  const details = event.details;
  if (details && 'playerId' in details && details.playerId && players.some((p) => p.id === details.playerId)) {
    return details.playerId;
  }
  if (details && 'sourcePlayerId' in details && details.sourcePlayerId && players.some((p) => p.id === details.sourcePlayerId)) {
    return details.sourcePlayerId;
  }
  const sorted = [...players].sort((a, b) => b.name.length - a.name.length);
  for (const player of sorted) {
    if (event.message.startsWith(`${player.name} played`)) return player.id;
  }
  return null;
}

/**
 * Decides whether a state transition should announce a played action card and who played it.
 * Never attributes from the discard pile or currentPlayerIndex alone; discards never announce.
 * Mirrors `apps/ios/DealKit/Sources/DealStats/PlaySpotlightResolver.swift`.
 */
export function resolveSpotlight(
  before: GameState | null,
  after: GameState,
  viewerId: string | null | undefined,
  schoolCounterActor?: string,
): PlaySpotlightCue | null {
  if (!before || before.createdAt !== after.createdAt || isGameOver(after).done) return null;
  if (after.history.length <= before.history.length) return null;

  const newEvents = after.history.slice(before.history.length);
  const variant = after.variant ?? 'classic';

  // Just Say No can be played by a defender who isn't the current player.
  const counterEvent = [...newEvents].reverse().find(
    (event) => event.type === 'counter' && event.message.includes('played Just Say No'),
  );
  if (counterEvent) {
    const chainActor = after.pending?.kind === 'counter'
      ? after.pending.payload.chain[after.pending.payload.chain.length - 1]?.playerId
      : undefined;
    const actorId = schoolCounterActor ?? chainActor ?? actorFromEvent(counterEvent, after.players);
    if (!actorId) return null;
    const cardId = [...after.discardPile].reverse().find(
      (id) => getCardDefinition(id, variant).actionKind === 'just_say_no',
    ) ?? 'just_say_no';
    const playerName = after.players.find((p) => p.id === actorId)?.name ?? actorId;
    return { cardId, playerId: actorId, playerName, isJustSayNo: true };
  }

  // Only real action events announce a play; discards never do.
  const actionEvent = [...newEvents].reverse().find((event) => event.type === 'action');
  if (!actionEvent) return null;
  const actorId = actorFromEvent(actionEvent, after.players);
  if (!actorId || actorId === viewerId) return null;

  // A card awaiting the viewer's own counter response already appears large in front of them.
  if (after.pending?.kind === 'counter' && after.pending.payload.awaitingPlayerId === viewerId) {
    return null;
  }

  const added = after.discardPile.slice(Math.min(before.discardPile.length, after.discardPile.length));
  let cardId = [...added].reverse().find((id) => {
    const def = getCardDefinition(id, variant);
    return def.kind === 'action' && def.actionKind !== 'just_say_no';
  });
  if (!cardId) {
    const top = after.discardPile[after.discardPile.length - 1];
    const prevTop = before.discardPile[before.discardPile.length - 1];
    if (top && top !== prevTop) {
      const def = getCardDefinition(top, variant);
      if (def.kind === 'action' && def.actionKind !== 'just_say_no') cardId = top;
    }
  }
  if (!cardId) return null;

  const playerName = after.players.find((p) => p.id === actorId)?.name ?? actorId;
  return { cardId, playerId: actorId, playerName, isJustSayNo: false };
}
