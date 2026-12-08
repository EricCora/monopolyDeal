import { formatPropertyColor, type GameVariant, type PropertyColor } from '../../cards/catalog';
import { gameVariant, countCompleteSets, isCompletePropertySet, propertySets, PROPERTY_COLORS, ruleset } from '../../engine/core';
import { isGameOver } from '../../engine/game';
import type { GameState, PlayerState, PropertyCardPlacement, PropertyStealEventDetails } from '../../engine/types';

export interface WinningPlay {
  winner: string;
  completeSets: number;
  neededSets: number;
  variant: GameVariant;
  set: { color: PropertyColor; entries: PropertyCardPlacement[]; arriving: string[] } | null;
  caption: string;
}

function completeSets(player: PlayerState, variant: GameVariant) {
  return PROPERTY_COLORS.flatMap((color) => propertySets(player, color, variant)
    .filter((set) => isCompletePropertySet(set.entries, color, variant))
    .map((set) => ({ color, entries: set.entries })));
}

function setKey({ color, entries }: ReturnType<typeof completeSets>[number]): string {
  return JSON.stringify([color, entries.map(({ cardId }) => cardId).sort()]);
}

/** A presentation-only model from a fresh move, never just a final snapshot. */
export function winningPlay(before: GameState, after: GameState): WinningPlay | null {
  if (before.createdAt !== after.createdAt || isGameOver(before).done) return null;
  const status = isGameOver(after);
  const winner = after.players.find(({ id }) => id === status.winnerId);
  const priorWinner = before.players.find(({ id }) => id === status.winnerId);
  if (!winner || !priorWinner) return null;

  const variant = gameVariant(after);
  const priorSets = new Set(completeSets(priorWinner, variant).map(setKey));
  const priorColors = new Map(Object.values(priorWinner.properties).flat()
    .map(({ cardId, assignedColor }) => [cardId, assignedColor]));
  const sets = completeSets(winner, variant);
  const newSets = sets.filter((set) => !priorSets.has(setKey(set))).map((set) => ({
    ...set,
    arriving: set.entries.filter(({ cardId }) => priorColors.get(cardId) !== set.color).map(({ cardId }) => cardId),
  }));
  const steal = after.history.slice(before.history.length).reverse()
    .map(({ details }) => details)
    .find((event): event is PropertyStealEventDetails => event?.kind === 'property_steal' && event.sourcePlayerId === winner.id);
  // Prefer the set involved in a logged transfer if several sets changed in the same action.
  const set = newSets.find(({ arriving }) => arriving.some((id) => steal?.cardIds.includes(id)))
    ?? newSets.find(({ arriving }) => arriving.length > 0) ?? newSets[0] ?? null;
  const color = set ? formatPropertyColor(set.color) : null;
  const isDealBreaker = steal?.mode === 'deal_breaker' && set?.arriving.some((id) => steal.cardIds.includes(id));

  return {
    winner: winner.name,
    completeSets: countCompleteSets(winner, variant),
    neededSets: ruleset(after).winCompleteSets,
    variant,
    set,
    caption: color ? (isDealBreaker ? `Deal Breaker · ${color} set stolen` : `${color} set complete`) : 'Match complete',
  };
}
