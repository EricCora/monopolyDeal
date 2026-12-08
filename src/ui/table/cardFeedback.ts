import { formatPropertyColor, type PropertyColor } from '../../cards/catalog';
import { gameVariant, isCompletePropertySet, propertySets, PROPERTY_COLORS, ruleset } from '../../engine/core';
import type { GameState, PlayerState } from '../../engine/types';

export interface CardFeedback {
  kind: 'complete' | 'transfer';
  amount?: string;
  title: string;
  route: string;
  ownerId: string;
  color: PropertyColor;
  fromId?: string;
  token: string;
}

function completedColors(player: PlayerState, color: PropertyColor, game: GameState) {
  const variant = gameVariant(game);
  return propertySets(player, color, variant).filter((set) => isCompletePropertySet(set.entries, color, variant));
}

/** Only announced from an actual, forward board update. No hands, replay, or speculative targets. */
export function resolveCardFeedback(before: GameState, after: GameState): CardFeedback | null {
  if (before.createdAt !== after.createdAt || after.winnerId || after.history.length <= before.history.length) return null;
  const boundary = before.history.length - 1;
  if (boundary >= 0) {
    const old = before.history[boundary];
    const current = after.history[boundary];
    if (old.timestamp !== current.timestamp || old.type !== current.type || old.message !== current.message) return null;
  }
  const token = `${after.createdAt}:${after.history.length}`;
  const steal = after.history.slice(boundary + 1).reverse()
    .find((event) => event.details?.kind === 'property_steal' && event.details.mode === 'deal_breaker')?.details;
  if (steal?.kind === 'property_steal') {
    const giver = before.players.find((player) => player.id === steal.targetPlayerId);
    const receiver = after.players.find((player) => player.id === steal.sourcePlayerId);
    const updatedGiver = after.players.find((player) => player.id === steal.targetPlayerId);
    const previousReceiver = before.players.find((player) => player.id === steal.sourcePlayerId);
    if (giver && receiver && updatedGiver && previousReceiver) {
      const cardIds = new Set(steal.cardIds);
      const belongsToSteal = (entries: { cardId: string }[]) => entries.length > 0 && entries.every(({ cardId }) => cardIds.has(cardId));
      const source = PROPERTY_COLORS.find((color) => completedColors(giver, color, before).some(({ entries }) => belongsToSteal(entries)));
      const destination = PROPERTY_COLORS.find((color) => completedColors(receiver, color, after).some(({ entries }) => belongsToSteal(entries)));
      const giverStillHasSet = source && completedColors(updatedGiver, source, after).some(({ entries }) => belongsToSteal(entries));
      const receiverAlreadyHadSet = destination && completedColors(previousReceiver, destination, before).some(({ entries }) => belongsToSteal(entries));
      if (source && destination && !giverStillHasSet && !receiverAlreadyHadSet) {
        return {
          kind: 'transfer', ownerId: receiver.id, fromId: giver.id, color: destination, token,
          title: `${formatPropertyColor(destination)} set stolen`, route: `${giver.name} → ${receiver.name}`,
        };
      }
    }
  }

  const completeColors = (player: PlayerState, game: GameState) =>
    PROPERTY_COLORS.filter((color) => completedColors(player, color, game).length > 0);
  const needed = ruleset(after).winCompleteSets;
  for (const player of after.players) {
    const prev = before.players.find(({ id }) => id === player.id);
    if (!prev) continue;
    const now = completeColors(player, after);
    if (now.length >= needed) return null; // The existing final reveal owns this transition.
    const previously = completeColors(prev, before);
    if (now.length <= previously.length) continue;
    const color = now.find((entry) => !previously.includes(entry));
    if (!color) continue;
    // The rule is unique completed colors, not the number of physical piles on the table.
    return {
      kind: 'complete', ownerId: player.id, color, token,
      title: `${formatPropertyColor(color)} set complete`, route: player.name, amount: `${now.length} of ${needed} sets`,
    };
  }
  return null;
}
