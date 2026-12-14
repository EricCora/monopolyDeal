import { getCardDefinition, getDeckDefinitions, type GameVariant } from '../cards/catalog';
import { getPlayer, getRentAmount, PROPERTY_COLORS, type Action, type GameState } from '../engine';
import { unknownCards } from './visibility';

export const PROPERTY = 1;
export const MONEY = 2;
export const ACTION = 4;
export const ANY = PROPERTY | MONEY | ACTION;

export function category(id: string, variant: GameVariant): number {
  const { kind } = getCardDefinition(id, variant);
  return kind === 'money' ? MONEY : kind === 'property' || kind === 'wild' ? PROPERTY : ACTION;
}

export interface Slot {
  pool: number;
  allowed: number;
  known?: string;
}

function fresh(pool: number): Slot {
  return { pool, allowed: ANY };
}

/**
 * Public constraints accrued from a prefix. A card held over a reshuffle
 * cannot have come from the newly recycled discards. A property discard
 * proves an all-property hand, and Tough Luck moves a whole category.
 */
export class Knowledge {
  readonly viewer: string;
  readonly variant: GameVariant;
  readonly hands = new Map<string, Slot[]>();
  readonly recycled = new Map<string, number>();
  readonly rents = new Map<string, Set<string>[]>();
  pool = 0;
  supported = true;

  constructor(opening: GameState, viewer: string) {
    this.viewer = viewer;
    this.variant = opening.variant ?? 'classic';
    for (const player of opening.players) {
      if (player.id !== viewer) this.hands.set(player.id, Array.from({ length: player.hand.length }, () => fresh(0)));
    }
  }

  /** Prefer satisfying an existing forced slot. Refuse ambiguous, incompatible histories. */
  private remove(player: string, id: string): Slot {
    const slots = this.hands.get(player)!;
    const pool = this.recycled.get(id) ?? 0;
    const kind = category(id, this.variant);
    const eligible = slots.filter(s => !s.known && s.pool === pool && (s.allowed & kind));
    const removed = slots.find(s => s.known === id)
      ?? eligible.find(s => eligible.every(other => (s.allowed & other.allowed) === s.allowed));
    if (!removed) throw new Error('Incompatible hand history');
    slots.splice(slots.indexOf(removed), 1);
    const rents = this.rents.get(player);
    if (rents) this.rents.set(player, rents.filter(set => !set.has(id)));
    return removed;
  }

  private toughLuck(before: GameState, after: GameState, action: Extract<Action, { type: 'no_mercy_pick' }>) {
    if (before.pending?.kind !== 'no_mercy' || !action.choice) throw new Error('Missing selection');
    const source = action.playerId;
    const target = before.pending.payload.targetPlayerId!;
    const kind = action.choice === 'property' ? PROPERTY : action.choice === 'money' ? MONEY : ACTION;
    const oldHand = getPlayer(before, target)!.hand;
    const newHand = getPlayer(after, target)!.hand;
    if (target === this.viewer) {
      for (const id of oldHand.filter(id => !newHand.includes(id))) {
        this.hands.get(source)!.push({ pool: this.recycled.get(id) ?? 0, allowed: kind, known: id });
      }
      return;
    }
    const slots = this.hands.get(target)!;
    if (source === this.viewer) {
      const held = new Set(getPlayer(before, source)!.hand);
      for (const id of getPlayer(after, source)!.hand) if (!held.has(id)) this.remove(target, id);
    } else {
      // Only a type and the change in hand counts are public between two opponents.
      const possible = slots.filter(s => s.allowed & kind);
      const forced = possible.filter(s => s.allowed === kind);
      const optional = possible.filter(s => s.allowed !== kind);
      const needed = oldHand.length - newHand.length - forced.length;
      if (needed < 0 || needed > optional.length) throw new Error('Inconsistent transfer');
      if (needed > 0 && needed < optional.length
        && optional.some(s => s.pool !== optional[0].pool || s.allowed !== optional[0].allowed)) {
        throw new Error('Ambiguous transfer across pools');
      }
      for (const slot of [...forced, ...optional.slice(0, needed)]) {
        slots.splice(slots.indexOf(slot), 1);
        this.hands.get(source)!.push({ ...slot, allowed: kind });
      }
    }
    for (const slot of slots) slot.allowed &= ~kind;
  }

  /** Classic Double Rent is legal only with at least one playable rent still in hand. */
  private requireRent(view: GameState, actor: string) {
    const player = getPlayer(view, actor)!;
    const colors = PROPERTY_COLORS.filter(color => getRentAmount(player, color, this.variant) > 0);
    const types = new Set(getDeckDefinitions(this.variant)
      .filter(c => (c.actionKind === 'rent' || c.actionKind === 'rent_wild') && colors.some(color => c.rentMatrix?.[color]))
      .map(c => c.id));
    const ids = unknownCards(view, this.viewer).filter(id => types.has(getCardDefinition(id, this.variant).id));
    this.rents.set(actor, [...(this.rents.get(actor) ?? []), new Set(ids)]);
  }

  /** Both inputs are already masked. Only the public part of the action is consumed. */
  observe(before: GameState, after: GameState, action: Action, drawn: number) {
    if (!this.supported) return;
    try {
      const actor = action.playerId;
      const slots = this.hands.get(actor);
      if (before.pending?.kind === 'debt_card' && action.type === 'resolve_debt_card') {
        const debt = before.pending.payload;
        if (debt.debtorPlayerId !== this.viewer && debt.creditorPlayerId !== this.viewer) {
          // The third party learns this card only when it reaches the table.
          this.remove(debt.debtorPlayerId, action.cardId);
        }
      }
      if (action.type === 'no_mercy_pick' && action.choice) this.toughLuck(before, after, action);
      if (slots) {
        if (action.type === 'play_property' || action.type === 'play_to_bank' || action.type === 'discard_card'
          || (action.type === 'play_action' && !before.pending)
          || (action.type === 'repay_debt' && (after.pending?.kind !== 'debt_card' || after.pending.payload.creditorPlayerId === this.viewer))
          || (action.type === 'counter_response' && action.useJustSayNo)) {
          this.remove(actor, action.cardId!);
        }
        if (action.type === 'discard_card' && category(action.cardId, this.variant) === PROPERTY) {
          for (const slot of slots) slot.allowed &= PROPERTY;
        }
        if (this.variant === 'classic' && action.type === 'play_action' && !before.pending
          && getCardDefinition(action.cardId, this.variant).actionKind === 'double_rent') this.requireRent(after, actor);
      }
      const fromOld = Math.min(drawn, before.drawPile.length);
      for (let i = 0; i < fromOld; i++) slots?.push(fresh(this.pool));
      if (drawn > fromOld) {
        this.pool++;
        const discards = [...before.discardPile];
        if (action.type === 'play_action' || action.type === 'resolve_debt_card') discards.push(action.cardId);
        for (const id of discards) {
          this.recycled.set(id, this.pool);
          for (const rents of this.rents.values()) for (const set of rents) set.delete(id);
        }
        for (let i = fromOld; i < drawn; i++) slots?.push(fresh(this.pool));
      }
    } catch {
      this.supported = false;
    }
  }
}
