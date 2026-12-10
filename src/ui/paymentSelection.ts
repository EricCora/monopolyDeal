import { getCardDefinition, type GameVariant } from '../cards/catalog';

export function paymentCardValue(cardId: string, variant: GameVariant): number {
  const card = getCardDefinition(cardId, variant);
  return card.moneyValue ?? card.value;
}

/** When the payer cannot cover the amount, the choice is compulsory, not just a dollar total.
 * Classic's $0 Wilds still transfer in a shortfall; No Mercy already excludes them from payable IDs. */
export function paymentSelection(
  payableIds: string[], selectedIds: string[], amount: number | null, variant: GameVariant,
) {
  const total = (ids: string[]) => ids.reduce((sum, id) => sum + paymentCardValue(id, variant), 0);
  const totalPayableValue = total(payableIds);
  const shortfall = amount != null && totalPayableValue < amount;
  const cards = shortfall ? payableIds : selectedIds.filter((id) => payableIds.includes(id));
  const selectedTotal = total(cards);
  return { cards, selectedTotal, totalPayableValue, canSubmit: amount != null && (shortfall || (cards.length > 0 && selectedTotal >= amount)) };
}
