import { getDeckDefinitions, type GameVariant } from '../cards/catalog';
import { wildMovesThisTurn } from '../ai/heuristic';
import { PROPERTY_COLORS, type GameState, type PendingInteraction } from '../engine';

const HIDDEN = '__hidden__';

export function catalogIds(variant: GameVariant): string[] {
  return getDeckDefinitions(variant).flatMap(card =>
    Array.from({ length: card.quantity }, (_, i) => card.id + '#' + (i + 1)));
}

function visiblePending(pending: PendingInteraction | null, viewer: string): PendingInteraction | null {
  if (pending?.kind !== 'debt_card') return pending;
  const { debtorPlayerId, creditorPlayerId } = pending.payload;
  return viewer === debtorPlayerId || viewer === creditorPlayerId ? pending
    : { kind: 'debt_card', payload: { ...pending.payload, cardId: HIDDEN } };
}

/**
 * The only game state passed to candidate ranking or a policy. Public arrays are
 * read-only to the policy. In particular, never pass log messages (a debt event
 * may name a private card), analytics, timestamps, real names or hidden order.
 */
export function actorView(state: GameState, actor: string): GameState {
  return {
    version: 1, createdAt: 0, updatedAt: 0, deckVersion: 'v1', variant: state.variant, ruleset: state.ruleset,
    players: state.players.map((player, i) => ({
      id: player.id, name: 'Seat ' + (i + 1), controller: player.controller, botDifficulty: player.botDifficulty,
      hand: player.id === actor ? player.hand : Array<string>(player.hand.length).fill(HIDDEN),
      bank: player.bank, properties: player.properties,
      debts: player.debts, debtsOwed: player.debtsOwed, debtChipsRemaining: player.debtChipsRemaining,
      debtChipsHeld: player.debtChipsHeld, debtChips: player.debtChips,
    })),
    drawPile: Array<string>(state.drawPile.length).fill(HIDDEN),
    discardPile: state.discardPile, currentPlayerIndex: state.currentPlayerIndex, turn: state.turn,
    pending: visiblePending(state.pending, actor), turnCount: state.turnCount,
    history: Array.from({ length: wildMovesThisTurn(state) }, () => ({ type: 'wild_move', timestamp: 0, message: '' })),
  };
}

/** Pending actions and counter chains point to discards. Only these two zones hold extra physical cards. */
function inTransit(pending: PendingInteraction | null): string[] {
  if (!pending) return [];
  switch (pending.kind) {
    case 'debt_card': return [pending.payload.cardId];
    case 'no_mercy': return (pending.payload.redistribution ?? []).map(entry => entry.cardId);
    case 'counter': case 'payment': case 'sly_deal': case 'forced_deal': case 'deal_breaker': case 'rent': return [];
    default: throw new Error('Unsupported zone');
  }
}

/** Catalog minus known physical cards. Never derive the sampling pool from the actual hidden zones. */
export function unknownCards(view: GameState, viewer: string): string[] {
  const remaining = new Set(catalogIds(view.variant ?? 'classic'));
  const take = (id: string) => {
    if (!remaining.delete(id)) throw new Error('Unknown, duplicate or private card');
  };
  let expected = view.drawPile.length;
  view.discardPile.forEach(take);
  inTransit(view.pending).forEach(take);
  for (const player of view.players) {
    if (player.id === viewer) player.hand.forEach(take);
    else expected += player.hand.length;
    player.bank.forEach(take);
    for (const color of PROPERTY_COLORS) player.properties[color].forEach(entry => take(entry.cardId));
  }
  if (remaining.size !== expected) throw new Error('Card counts disagree');
  return [...remaining];
}
