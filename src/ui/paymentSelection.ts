import { getCardDefinition, isEveryColorWild, type GameVariant } from '../cards/catalog';
import { applyAction, getSuggestedPaymentCards, type GameState } from '../engine';
import { boardLanes } from './table/boardModel';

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

/** Human Auto-Select only. Preserve the engine's bank-first and complete-set decisions,
 * but don't commit every bank card before pricing a mixed payment. Mirrors DealKit. */
export function autoSelectPayment(game: GameState): string[] {
  if (game.pending?.kind !== 'payment') return [];
  const { targetPlayerId: playerId, amount } = game.pending.payload;
  const payer = game.players.find(player => player.id === playerId);
  if (!payer) return [];
  const variant = game.variant ?? 'classic';
  const value = (id: string) => paymentCardValue(id, variant);
  const baseline = getSuggestedPaymentCards(game, playerId, amount);
  const ceiling = baseline.reduce((sum, id) => sum + value(id), 0);
  const bank = new Set(payer.bank);
  const propertyLimit = baseline.filter(id => !bank.has(id)).length;
  if (ceiling === amount || (ceiling > amount && !propertyLimit)) return baseline;

  const available = [...payer.bank];
  const candidates = [...payer.bank];
  for (const lane of boardLanes(payer, variant)) {
    const parents = new Set(lane.entries.map(entry => entry.attachedToCardId));
    for (const { cardId } of lane.entries) {
      available.push(cardId);
      // Allow another loose deed, never a new set break, Wild or attached building loss.
      if (baseline.includes(cardId) || (!lane.isComplete && !parents.has(cardId)
        && getCardDefinition(cardId, variant).kind === 'property')) candidates.push(cardId);
    }
  }
  const eligible = (id: string) => variant !== 'no_mercy' || !isEveryColorWild(id, variant);
  if (ceiling < amount) return available.filter(eligible);

  // One best subset per reachable dollar total, never a power set. On ties keep
  // fewer properties, then fewer banked actions, then fewer cards, then table order.
  const picks = new Map([[0, { ids: [] as string[], properties: 0, actions: 0 }]]);
  for (const id of candidates) {
    const worth = value(id);
    if (!eligible(id) || worth <= 0) continue;
    for (const [total, pick] of [...picks]) {
      const sum = total + worth;
      const properties = pick.properties + Number(!bank.has(id));
      if (total >= amount || sum >= ceiling || properties > propertyLimit) continue;
      const actions = pick.actions + Number(bank.has(id) && getCardDefinition(id, variant).kind !== 'money');
      const held = picks.get(sum);
      if (!held || properties < held.properties || (properties === held.properties &&
        (actions < held.actions || (actions === held.actions && pick.ids.length + 1 < held.ids.length)))) {
        picks.set(sum, { ids: [...pick.ids, id], properties, actions });
      }
    }
  }
  const best = Math.min(...[...picks.keys()].filter(total => total >= amount));
  const cards = picks.get(best)?.ids;
  if (!cards || applyAction(game, { type: 'pay_request', playerId, cards }).error) return baseline;
  return cards;
}
