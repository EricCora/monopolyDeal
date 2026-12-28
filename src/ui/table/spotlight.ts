import { getCardDefinition } from '../../cards/catalog';
import { isGameOver } from '../../engine';
import type { GameEvent, GameState, PlayerState } from '../../engine/types';

export interface PlaySpotlightCue {
  cardId: string;
  playerId: string;
  playerName: string;
  isJustSayNo: boolean;
}

function actorFromEventDetails(event: GameEvent, players: PlayerState[]): string | null {
  const details = event.details;
  if (details && 'playerId' in details && details.playerId && players.some((p) => p.id === details.playerId)) {
    return details.playerId;
  }
  if (details && 'sourcePlayerId' in details && details.sourcePlayerId && players.some((p) => p.id === details.sourcePlayerId)) {
    return details.sourcePlayerId;
  }
  return null;
}

function actorFromNamePrefix(event: GameEvent, players: PlayerState[], preferredSeat?: string | null): string | null {
  const sorted = [...players].sort((a, b) => b.name.length - a.name.length);
  const matched = sorted.find(
    (p) => event.message.startsWith(`${p.name} played`) || event.message.startsWith(`${p.name} gets another turn`),
  );
  if (!matched) return null;
  const sameName = players.filter((p) => p.name === matched.name);
  if (sameName.length > 1 && preferredSeat && sameName.some((p) => p.id === preferredSeat)) {
    return preferredSeat;
  }
  return sameName.length === 1 ? sameName[0].id : null;
}

function pendingActionSource(pending: GameState['pending'], cardId: string): string | null {
  if (!pending) return null;
  const payload = pending.payload as { sourcePlayerId?: string; actionCardId?: string };
  if (payload.actionCardId === cardId && payload.sourcePlayerId) return payload.sourcePlayerId;
  return null;
}

/**
 * Decides whether a state transition should announce a played action card and who played it.
 * Attributes from events, pending action payloads, and the acting seat — never from the discard
 * pile alone. Discards never announce a play in either Classic or No Mercy.
 * Mirrors `apps/ios/DealKit/Sources/DealStats/PlaySpotlightResolver.swift`.
 */
export function resolveSpotlight(
  before: GameState | null,
  after: GameState,
  viewerId: string | null | undefined,
  schoolCounterActor?: string,
): PlaySpotlightCue | null {
  if (!before || before.createdAt !== after.createdAt || isGameOver(after).done) return null;
  if (after.history.length < before.history.length) return null;

  // A room poll may include several moves. A discard ends the previous play,
  // even when an earlier action and its discard arrive in the same update.
  const events = after.history.slice(before.history.length);
  const types = events.map(event => event.type);
  const turnBoundary = types.lastIndexOf('turn_passed');
  const newEvents = events.slice(Math.max(turnBoundary, types.lastIndexOf('discard')) + 1);
  const hasNewDiscardCard = after.discardPile.length > before.discardPile.length;
  if (newEvents.length === 0 && !hasNewDiscardCard) return null;

  const variant = after.variant ?? 'classic';

  // Just Say No can be played by a defender who isn't the current player.
  const counterEvent = [...newEvents].reverse().find(
    (event) => event.type === 'counter' && event.message.includes('played Just Say No'),
  );
  if (counterEvent) {
    const chainActor = after.pending?.kind === 'counter'
      ? after.pending.payload.chain[after.pending.payload.chain.length - 1]?.playerId
      : undefined;
    const actorId = schoolCounterActor
      ?? chainActor
      ?? actorFromEventDetails(counterEvent, after.players)
      ?? actorFromNamePrefix(counterEvent, after.players);
    if (!actorId) return null;
    const cardId = [...after.discardPile].reverse().find(
      (id) => getCardDefinition(id, variant).actionKind === 'just_say_no',
    ) ?? 'just_say_no';
    const playerName = after.players.find((p) => p.id === actorId)?.name ?? actorId;
    return { cardId, playerId: actorId, playerName, isJustSayNo: true };
  }

  // Discards never announce a play, regardless of card kind or variant.
  const actionEvent = [...newEvents].reverse().find(
    (event) => event.type === 'action' || event.type === 'go_again',
  );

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
  // Pass Go can shuffle itself straight back into the deck. Its public draw
  // event identifies the face without looking at the player's hand.
  if (!cardId && actionEvent?.details?.kind === 'draw' && actionEvent.details.reason === 'pass_go') {
    cardId = variant === 'no_mercy' ? 'pass_go_go_go' : 'pass_go';
  }
  if (!cardId) return null;

  const pendingActor = pendingActionSource(after.pending, cardId);
  const isRealPlay = Boolean(actionEvent) || Boolean(pendingActor) || newEvents.some((event) => event.type === 'heist');
  if (!isRealPlay) return null;

  const actingSeat = turnBoundary < 0 ? before.players[before.currentPlayerIndex]?.id : null;
  const validActingSeat = actingSeat && after.players.some((p) => p.id === actingSeat) ? actingSeat : null;
  const actorId = pendingActor
    ?? (actionEvent ? actorFromEventDetails(actionEvent, after.players) : null)
    ?? (actionEvent ? actorFromNamePrefix(actionEvent, after.players, validActingSeat) : null)
    ?? validActingSeat;
  if (!actorId || actorId === viewerId) return null;

  // A card awaiting the viewer's own counter response already appears large in front of them.
  if (after.pending?.kind === 'counter' && after.pending.payload.awaitingPlayerId === viewerId) {
    return null;
  }

  const playerName = after.players.find((p) => p.id === actorId)?.name ?? actorId;
  return { cardId, playerId: actorId, playerName, isJustSayNo: false };
}
