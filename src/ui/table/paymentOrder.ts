import { getCardDefinition, type GameVariant } from '../../cards/catalog';

/** A Bank card's worth when paying: its money value, which for money cards is its face value. */
export function bankCardValue(cardId: string, variant: GameVariant): number {
  const card = getCardDefinition(cardId, variant);
  return card.moneyValue ?? card.value;
}

/**
 * Bank cards for the payment sheet, most valuable first. Cards of equal value keep their Bank
 * order. Mirrors `PaymentOrder.bankByValueDescending` in DealKit.
 */
export function bankByValueDescending(cardIds: readonly string[], variant: GameVariant): string[] {
  return cardIds
    .map((cardId, index) => ({ cardId, index, value: bankCardValue(cardId, variant) }))
    .sort((a, b) => b.value - a.value || a.index - b.index)
    .map(({ cardId }) => cardId);
}
