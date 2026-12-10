import { formatPropertyColor, type GameVariant, type PropertyColor } from '../../cards/catalog';
import { getRentAmount } from '../../engine/core';
import type { GameEvent, LegalAction, PendingInteraction, PendingRent, PlayerState } from '../../engine/types';
import { PROPERTY_COLORS, type BoardLane } from './boardModel';

export type RentContext = Pick<PendingRent, 'color' | 'sourcePlayerId' | 'amount' | 'rentMultiplier'>;

function rentColor(reason: string): PropertyColor | undefined {
  return PROPERTY_COLORS.find((color) => reason === `Rent (${color})` || reason === `Double Rent (${color})`);
}

/** State, not a predicted rent amount or a message, drives the in-progress display. */
export function pendingRentContext(pending: PendingInteraction | null): RentContext | null {
  if (pending?.kind === 'rent') return pending.payload;
  const payment = pending?.kind === 'payment' ? pending.payload
    : pending?.kind === 'counter' && pending.payload.effect.kind === 'payment' ? pending.payload.effect.payload : null;
  if (!payment) return null;
  const color = rentColor(payment.reason);
  return color ? { color, sourcePlayerId: payment.sourcePlayerId, amount: payment.amount,
    ...(payment.rentMultiplier ? { rentMultiplier: payment.rentMultiplier } : {}) } : null;
}

export function doubleRentBreakdown(amount: number, multiplier?: number): string | null {
  return multiplier && Number.isSafeInteger(multiplier) && multiplier > 1 && amount % multiplier === 0
    ? `Double Rent: $${amount / multiplier} ×${multiplier} = $${amount}` : null;
}

export function rentContextLabel(rent: RentContext, includeModifier = true): string {
  return `${formatPropertyColor(rent.color)} rent · ${(includeModifier ? doubleRentBreakdown(rent.amount, rent.rentMultiplier) : null) ?? `$${rent.amount}`}`;
}

/** Only replace the existing panel if every legal option has one reachable seat. */
export function rentSeatActions(rent: PendingRent, actions: LegalAction[], opponentIds: string[]): Map<string, LegalAction> | null {
  if (actions.length === 0) return null;
  const targets = new Map<string, LegalAction>();
  for (const item of actions) {
    const { action } = item;
    if (action.type !== 'play_action' || action.playerId !== rent.sourcePlayerId || action.cardId !== rent.actionCardId
      || action.color !== rent.color || !action.targetPlayerId || action.targetPlayerId === rent.sourcePlayerId
      || !opponentIds.includes(action.targetPlayerId) || targets.has(action.targetPlayerId)) return null;
    targets.set(action.targetPlayerId, item);
  }
  return targets;
}

export function isRentSourceLane(rent: RentContext | null, player: PlayerState, lane: BoardLane, variant: GameVariant): boolean {
  if (player.id !== rent?.sourcePlayerId || lane.color !== rent.color) return false;
  const laneOnly = { ...player, properties: { ...player.properties, [lane.color]: lane.entries } };
  const amount = getRentAmount(laneOnly, lane.color, variant);
  return amount > 0 && amount === getRentAmount(player, lane.color, variant);
}

/** Render only events the engine logged, never the entire requested amount as collected. */
export function rentResultText(history: GameEvent[], includeModifier = true): string | null {
  const event = history[history.length - 1];
  if (!event) return null;
  if (event.type === 'pay') {
    const suffix = event.message.match(/ \(((?:Double )?Rent \([a-z_]+\))\)\.$/);
    if (!suffix || suffix.index === undefined) return null;
    const color = rentColor(suffix[1]);
    if (!color) return null;
    const paid = event.message.slice(0, suffix.index);
    const result = paid.endsWith(' $0') ? `No value was collected for ${formatPropertyColor(color)} rent.`
      : `${paid} in ${formatPropertyColor(color)} rent.`;
    const charge = includeModifier && event.rentCharge && doubleRentBreakdown(event.rentCharge.amount, event.rentCharge.multiplier);
    return charge ? `${result} ${charge}.` : result;
  }
  if (event.type !== 'counter' || event.message !== 'Action canceled by Just Say No chain.') return null;
  // Walk back through the current counter/payment sequence, never across a new move.
  for (let index = history.length - 2; index >= 0; index -= 1) {
    const start = history[index];
    if (start.type === 'counter' || start.type === 'pay') continue;
    if (start.type === 'rent_target' || (start.type === 'action' && / played (?:Double Rent|rent) for .+ at \$\d+\.$/.test(start.message))) {
      return 'Rent blocked by Just Say No.';
    }
    break;
  }
  return null;
}
