import { formatPropertyColor, getCardDefinition, PROPERTY_SET_SIZES, type GameVariant, type PropertyColor } from '../../cards/catalog';
import { cardMoneyValue, isCompletePropertySet, PROPERTY_COLORS, propertySets } from '../../engine/core';
import { applyAction } from '../../engine/game';
import type { GameState, LegalAction, PlayerState } from '../../engine/types';

// What a choice does to property sets. Mirrors RivalSets.swift.

const completeSets = (player: PlayerState, color: PropertyColor, variant: GameVariant) =>
  propertySets(player, color, variant).filter((set) => isCompletePropertySet(set.entries, color, variant)).length;

/**
 * Colors in which paying these cards gives the collector another complete set.
 * The engine makes the transfer on a throwaway copy, so Wild colors, buildings and
 * combinations come out exactly as they will for real.
 */
export function setsCompleted(game: GameState, cards: string[]): PropertyColor[] {
  if (cards.length === 0 || game.pending?.kind !== 'payment') return [];
  const variant = game.variant ?? 'classic';
  const request = game.pending.payload;
  // The order the Pay button submits.
  const ordered = [...cards].sort((left, right) => cardMoneyValue(left, variant) - cardMoneyValue(right, variant) || left.localeCompare(right));
  const trial: GameState = { ...game, history: [], pending: { kind: 'payment', payload: { ...request, amount: 0 } } };
  const result = applyAction(trial, { type: 'pay_request', playerId: request.targetPlayerId, cards: ordered });
  const before = game.players.find((player) => player.id === request.sourcePlayerId);
  const after = result.state.players.find((player) => player.id === request.sourcePlayerId);
  if (result.error || !before || !after) return [];
  return PROPERTY_COLORS.filter((color) => completeSets(after, color, variant) > completeSets(before, color, variant));
}

/** Colors this card completes on top of the other picked cards, so each card is credited only with its own. */
export function setsAdded(game: GameState, card: string, selected: string[]): PropertyColor[] {
  const others = selected.filter((id) => id !== card);
  const without = setsCompleted(game, others);
  return setsCompleted(game, [...others, card]).filter((color) => !without.includes(color));
}

/** Cards that complete one of their sets, alone or along with what is already picked. */
export function completingCards(game: GameState, payable: string[], selected: string[]): Set<string> {
  return new Set(payable.filter((card) => setsAdded(game, card, selected).length > 0));
}

export function setsWarning(colors: PropertyColor[]): string | null {
  const names = colors.map(formatPropertyColor);
  if (names.length === 0) return null;
  if (names.length === 1) return `This completes their ${names[0]} set`;
  return `This completes their ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} sets`;
}

/** Cards in the player's set of this color that is still being built, else in the finished one. */
export function colorProgress(player: PlayerState, color: PropertyColor, variant: GameVariant, excluding?: string): { have: number; need: number } {
  const sets = propertySets(player, color, variant);
  const count = (entries: (typeof sets)[number]['entries']) => entries.filter(({ cardId }) => (
    cardId !== excluding && ['property', 'wild'].includes(getCardDefinition(cardId, variant).kind)
  )).length;
  const building = Math.max(0, ...sets.filter((set) => !isCompletePropertySet(set.entries, color, variant)).map((set) => count(set.entries)));
  const have = building > 0 ? building : Math.max(0, ...sets.map((set) => count(set.entries)));
  const need = PROPERTY_SET_SIZES[color];
  return { have: Math.min(have, need), need };
}

/** "You have 2 of 3". A card that could go to several colors names the closest one. */
export function progressCaption(viewer: PlayerState, variant: GameVariant, cardId: string, colors: PropertyColor[], excluding?: string): string {
  let best: { color: PropertyColor; have: number; need: number } | null = null;
  for (const color of PROPERTY_COLORS.filter((candidate) => colors.includes(candidate))) {
    const next = { color, ...colorProgress(viewer, color, variant, excluding) };
    if (!best || next.have * best.need > best.have * next.need) best = next;
  }
  if (!best) return '';
  return getCardDefinition(cardId, variant).kind === 'wild'
    ? `${formatPropertyColor(best.color)}: ${best.have} of ${best.need}`
    : `You have ${best.have} of ${best.need}`;
}

export interface ForcedDealPick { side: 'give' | 'take'; cardId: string; color: PropertyColor }

/**
 * The first pick is kept; picking the other side returns the swaps to perform.
 * Picking the same side switches cards, and picking the same card clears it.
 */
export function forcedDealTap(selection: ForcedDealPick | null, tapped: ForcedDealPick, legal: LegalAction[]): { selection: ForcedDealPick | null; matches: LegalAction[] } {
  if (!selection || selection.side === tapped.side) {
    return { selection: selection?.cardId === tapped.cardId ? null : tapped, matches: [] };
  }
  const [give, take] = selection.side === 'give' ? [selection, tapped] : [tapped, selection];
  return {
    selection,
    matches: legal.filter(({ action }) => action.type === 'forced_deal_pick'
      && action.giveCardId === give.cardId && action.giveColor === give.color
      && action.takeCardId === take.cardId && action.takeColor === take.color),
  };
}
