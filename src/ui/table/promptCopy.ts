import { formatPropertyColor, getCardDefinition, isEveryColorWild, type GameVariant, type PropertyColor } from '../../cards/catalog';
import { attachedPropertyCards, cardMoneyValue, isCompletePropertySet, movablePropertyCards, PROPERTY_COLORS, propertySets, totalPayableValue } from '../../engine/core';
import type { CounterRequest, GameEvent, GameState, LegalAction, PaymentRequest, PendingInteraction, PlayerState, TurnPrompt } from '../../engine/types';

// What a response window says. Mirrors PromptCopy.swift. A target is chosen after the
// response, so a card or set is named only when a single pick is possible.

const nameOf = (game: GameState, id: string) => game.players.find((player) => player.id === id)?.name ?? 'Player';

function joined(items: string[], last = 'or'): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${last} ${items[items.length - 1]}`;
}

interface Held { color: PropertyColor; cardId: string; shack?: boolean }

/** "Pink, Red ×2": counted by color, so a long list never has to drop anything. A Shack rides along. */
function byColor(held: Held[]): string[] {
  return PROPERTY_COLORS.flatMap((color) => {
    const group = held.filter((entry) => entry.color === color);
    if (group.length === 0) return [];
    const shacks = group.filter((entry) => entry.shack).length;
    const count = group.length > 1 ? ` ×${group.length}` : '';
    const rider = shacks === 0 ? '' : group.length === 1 ? ' with its Shack' : ` (${shacks} with ${shacks === 1 ? 'a Shack' : 'Shacks'})`;
    return [`${formatPropertyColor(color)}${count}${rider}`];
  });
}

const oneCard = (held: Held, variant: GameVariant) =>
  `${formatPropertyColor(held.color)} ${getCardDefinition(held.cardId, variant).kind === 'wild' ? 'Wild' : 'property'}${held.shack ? ' and its Shack' : ''}`;

function takesOne(held: Held[], variant: GameVariant): string {
  if (held.length === 0) return 'You have nothing they can take.';
  if (held.length === 1) return `Takes your ${oneCard(held[0], variant)}.`;
  return `Takes one of your properties: ${joined(byColor(held))}.`;
}

function tableProperties(player: PlayerState, variant: GameVariant): Held[] {
  return PROPERTY_COLORS.flatMap((color) => player.properties[color]
    .filter(({ cardId }) => ['property', 'wild'].includes(getCardDefinition(cardId, variant).kind))
    .map(({ cardId, setId }) => ({ color, cardId, shack: attachedPropertyCards(player, color, cardId, setId).length > 0 })));
}

function noMercyStake(game: GameState, request: CounterRequest, color: PropertyColor | undefined, effect: string): string {
  const variant = game.variant ?? 'classic';
  const source = game.players.find((player) => player.id === request.sourcePlayerId)!;
  const target = game.players.find((player) => player.id === request.targetPlayerId)!;
  const worth = (ids: string[]) => ids.reduce((sum, id) => sum + cardMoneyValue(id, variant), 0);
  switch (effect) {
    case 'heist': return target.bank.length === 1 ? `Takes your $${worth(target.bank)} card.` : 'Takes one of your Bank cards.';
    case 'market_crash': return takesOne(tableProperties(target, variant), variant);
    case 'super_sly_deal': {
      const matches = tableProperties(target, variant).filter(({ cardId }) => {
        const card = getCardDefinition(cardId, variant);
        return color !== undefined && (card.color === color || Boolean(card.colors?.includes(color)));
      });
      return matches.length === 1 ? `Takes your ${oneCard(matches[0], variant)}.`
        : `Takes all of these: ${joined(byColor(matches), 'and')}.`;
    }
    case 'repossession': {
      const held = tableProperties(target, variant).length;
      if (held === 0) return 'Nothing is taken: you have no properties.';
      return held === 1 ? 'Nothing is taken: you keep your only property.' : 'You keep one property; the rest go to other players.';
    }
    case 'tax_collector': return target.bank.length > 1 ? 'You keep one Bank card; the rest go to other players.' : 'You have only one Bank card or none, so you keep it.';
    case 'tough_luck': return 'Takes one card type from your hand.';
    case 'forced_debt': return 'Gives you a debt chip.';
    case 'unfair_trade': return source.bank.length > 0 ? `Swaps your $${worth(target.bank)} Bank for their $${worth(source.bank)} Bank.` : 'They have no Bank, so nothing changes.';
    default: return `${getCardDefinition(request.actionCardId, variant).name} will affect you.`;
  }
}

/** What a payment can really cost: cards on the table, plus a No Mercy debt chip for the rest. */
function paymentSplit(game: GameState, payment: PaymentRequest, payer: PlayerState): { paid: number; debt: number } {
  const variant = game.variant ?? 'classic';
  const paid = Math.min(payment.amount, totalPayableValue(payer, variant));
  const chipFree = (payer.debtChipsRemaining ?? 3) > 0 && (payer.debts ?? payer.debtsOwed ?? []).length < 3;
  return { paid, debt: variant === 'no_mercy' && chipFree ? payment.amount - paid : 0 };
}

function paymentStake(game: GameState, payment: PaymentRequest, payer: PlayerState): string {
  const { paid, debt } = paymentSplit(game, payment, payer);
  const reason = payment.reason.replace(/_/g, ' ');
  if (paid === payment.amount) return `${reason}: pay $${paid} unless you stop it.`;
  if (debt > 0) {
    return paid === 0 ? `${reason}: owe $${debt} as a debt, unless you stop it.`
      : `${reason}: pay $${paid}, all you have, and owe $${debt} as a debt, unless you stop it.`;
  }
  if (paid > 0) return `${reason}: pay $${paid}, all you have of the $${payment.amount}, unless you stop it.`;
  const cards = payableCards(game, payer);
  return cards === 0 ? `${reason}: you have nothing to pay the $${payment.amount} with.`
    : `${reason}: your $0 ${cards === 1 ? 'card still goes' : 'cards still go'} toward the $${payment.amount}, unless you stop it.`;
}

/** Cards that must go over even when together they are worth nothing, such as a Classic rainbow Wild. */
function payableCards(game: GameState, payer: PlayerState): number {
  const variant = game.variant ?? 'classic';
  return [...payer.bank, ...PROPERTY_COLORS.flatMap((color) => payer.properties[color].map((entry) => entry.cardId))]
    .filter((cardId) => !(variant === 'no_mercy' && isEveryColorWild(cardId, variant))).length;
}

/** What the target stands to lose. */
function stake(game: GameState, request: CounterRequest): string {
  const variant = game.variant ?? 'classic';
  const source = game.players.find((player) => player.id === request.sourcePlayerId)!;
  const target = game.players.find((player) => player.id === request.targetPlayerId)!;
  const { effect } = request;
  switch (effect.kind) {
    case 'payment': return paymentStake(game, effect.payload, target);
    case 'sly_deal': return takesOne(movablePropertyCards(target, variant), variant);
    case 'forced_deal': {
      const mine = movablePropertyCards(target, variant);
      const theirs = movablePropertyCards(source, variant);
      if (mine.length === 0 || theirs.length === 0) return 'Nothing can be swapped.';
      const give = mine.length === 1 ? `your ${formatPropertyColor(mine[0].color)}`
        : `one of yours (${joined(byColor(mine))})`;
      const get = theirs.length === 1 ? `their ${formatPropertyColor(theirs[0].color)}`
        : `one of theirs (${joined(byColor(theirs))})`;
      return `Swaps ${give} for ${get}.`;
    }
    case 'deal_breaker': {
      const complete = PROPERTY_COLORS.flatMap((color) => propertySets(target, color, variant)
        .filter((set) => isCompletePropertySet(set.entries, color, variant)).map((set) => ({ color, cardId: set.entries[0].cardId })));
      return complete.length === 1 ? `Takes your complete ${formatPropertyColor(complete[0].color)} set.`
        : `Takes one complete set: ${joined(byColor(complete))}.`;
    }
    case 'no_mercy': return noMercyStake(game, request, effect.payload.color, effect.payload.effect);
    default: return "They'll choose who pays rent.";
  }
}

function blocked(game: GameState, request: CounterRequest): string {
  const { effect } = request;
  switch (effect.kind) {
    case 'payment': {
      const payer = game.players.find((player) => player.id === request.targetPlayerId)!;
      const { paid, debt } = paymentSplit(game, effect.payload, payer);
      // With more than two seats others may still pay, or already have.
      const from = game.players.length > 2 ? ` from ${payer.name}` : '';
      if (paid === 0 && debt > 0) return `You won't collect a $${debt} debt${from}.`;
      const cards = payableCards(game, payer);
      if (paid === 0) return cards === 0 ? `${payer.name} had nothing to pay with.` : `You won't get ${payer.name}'s $0 ${cards === 1 ? 'card' : 'cards'}.`;
      return debt > 0 ? `You won't collect $${paid} now or a $${debt} debt${from}.` : `You won't collect $${paid}${from}.`;
    }
    case 'sly_deal': return "You won't take a property.";
    case 'forced_deal': return 'Nothing gets swapped.';
    case 'deal_breaker': return "You won't take a set.";
    default: return `It won't affect ${nameOf(game, request.targetPlayerId)}.`;
  }
}

export function counterCopy(game: GameState, request: CounterRequest, viewerId: string): { heading: string; detail: string } {
  const card = getCardDefinition(request.actionCardId, game.variant ?? 'classic').name;
  if (request.chain.length > 0 && viewerId === request.sourcePlayerId) {
    const holds = game.players.find((player) => player.id === viewerId)?.hand
      .some((id) => getCardDefinition(id, game.variant ?? 'classic').actionKind === 'just_say_no');
    return {
      heading: `${nameOf(game, request.targetPlayerId)} blocked your ${card}`,
      detail: `${blocked(game, request)} ${holds ? 'Answer with Just Say No, or let it stand.' : 'Let it stand.'}`,
    };
  }
  const source = nameOf(game, request.sourcePlayerId);
  return {
    heading: request.chain.length > 0 ? `${source} countered your Just Say No` : `${source} played ${card}`,
    detail: stake(game, request),
  };
}

/** What a steal cost the viewer, once the pick is made. Null for every other event. */
export function lossLine(game: GameState, event: GameEvent, viewerId: string | null | undefined): string | null {
  const details = event.details;
  if (details?.kind !== 'property_steal' || details.targetPlayerId !== viewerId) return null;
  const variant = game.variant ?? 'classic';
  const source = nameOf(game, details.sourcePlayerId);
  const spoken = (id: string) => {
    const card = getCardDefinition(id, variant);
    return card.kind === 'property' ? `${formatPropertyColor(card.color!)} property` : card.name;
  };
  if (details.mode === 'forced_deal') return `${source} took your ${spoken(details.cardIds[1])} and gave you their ${spoken(details.cardIds[0])}.`;
  if (details.mode === 'sly_deal') return `${source} took your ${spoken(details.cardIds[0])}.`;
  const owner = game.players.find((player) => player.id === details.sourcePlayerId);
  const color = PROPERTY_COLORS.find((candidate) => owner?.properties[candidate].some(({ cardId }) => details.cardIds.includes(cardId)));
  return `${source} took your complete ${color ? `${formatPropertyColor(color)} ` : ''}set.`;
}

/** A status line short enough never to truncate. The engine's prompt stays as it is, for replays and rooms. */
export function selectionHeadline(pending: PendingInteraction | null | undefined): string | null {
  switch (pending?.kind) {
    case 'sly_deal': return 'Steal a property';
    case 'forced_deal': return 'Swap properties';
    case 'deal_breaker': return 'Steal a set';
    case 'rent': return 'Choose who pays';
    case 'debt_card': return 'Use the debt card';
    case 'no_mercy': {
      const { step } = pending.payload;
      if (step === 'heist_pick') return 'Take a Bank card';
      if (step === 'market_crash_pick') return 'Take a property';
      if (step === 'tough_luck_choice') return 'Pick a card type';
      return step?.endsWith('_distribute') ? 'Choose who gets it' : 'Resolve the card';
    }
    default: return null;
  }
}

/** Only a rent target is picked before anything else can happen, so only that play can be taken back. */
export function canCancelPick(pending: PendingInteraction | null | undefined, canUndo: boolean): boolean {
  return pending?.kind === 'rent' && canUndo;
}

export interface ActionPreview {
  previewText: string;
  hideRiskBadge: boolean;
}

/**
 * Concrete preview text for targeted actions, suppressing the "Big play" badge when
 * a Debt Collector can collect nothing ($0 and no No Mercy debt chip). Mirrors `PromptCopy.actionPreview`.
 */
export function actionPreview(game: GameState, legal: LegalAction): ActionPreview | null {
  const { action } = legal;
  if (action.type !== 'play_action' || !action.cardId || !action.targetPlayerId) return null;
  const target = game.players.find((player) => player.id === action.targetPlayerId);
  if (!target) return null;
  const variant = game.variant ?? 'classic';
  const kind = getCardDefinition(action.cardId, variant).actionKind;
  if (kind === 'debt_collector' || kind === 'yoink') {
    const demand = kind === 'yoink' ? 10 : 5;
    const payable = totalPayableValue(target, variant);
    const paid = Math.min(demand, payable);
    const chipFree = (target.debtChipsRemaining ?? 3) > 0 && (target.debts ?? target.debtsOwed ?? []).length < 3;
    const debt = variant === 'no_mercy' && chipFree ? demand - paid : 0;
    const cards = payableCards(game, target);
    if (paid >= demand) return { previewText: `Collects $${demand} from ${target.name}.`, hideRiskBadge: false };
    if (debt > 0) {
      return {
        previewText: paid === 0
          ? `Gives ${target.name} a $${debt} debt chip.`
          : `Collects $${paid} and gives a $${debt} debt chip.`,
        hideRiskBadge: false,
      };
    }
    if (paid > 0) return { previewText: `Collects up to $${paid} of $${demand} (all they have).`, hideRiskBadge: false };
    if (cards > 0) {
      return {
        previewText: `Collects their $0 ${cards === 1 ? 'card' : 'cards'} (worth $0).`,
        hideRiskBadge: true,
      };
    }
    return { previewText: 'They have nothing to pay with ($0).', hideRiskBadge: true };
  }
  if (kind === 'sly_deal') {
    const movable = movablePropertyCards(target, variant);
    if (movable.length === 1) return { previewText: `Steals ${target.name}'s ${oneCard(movable[0], variant)}.`, hideRiskBadge: false };
    return { previewText: `Steals 1 of ${target.name}'s ${movable.length} eligible properties.`, hideRiskBadge: false };
  }
  if (kind === 'deal_breaker') {
    const complete = PROPERTY_COLORS.flatMap((color) => propertySets(target, color, variant)
      .filter((set) => isCompletePropertySet(set.entries, color, variant))
      .map((set) => ({ color, cardId: set.entries[0].cardId })));
    if (complete.length === 1) return { previewText: `Steals ${target.name}'s complete ${formatPropertyColor(complete[0].color)} set.`, hideRiskBadge: false };
    return { previewText: `Steals 1 of ${target.name}'s complete sets (${joined(byColor(complete))}).`, hideRiskBadge: false };
  }
  if (kind === 'forced_deal') {
    const theirs = movablePropertyCards(target, variant);
    if (theirs.length === 0) return null;
    return { previewText: `Swaps 1 of yours for ${target.name}'s ${joined(byColor(theirs))}.`, hideRiskBadge: false };
  }
  return null;
}

/** Public-only pass-the-device detail line. Never reads any player's private hand. Mirrors `PromptCopy.handoffDetail`. */
export function handoffDetail(game: GameState, prompt: Pick<TurnPrompt, 'kind' | 'playerId'>): string {
  const turn = game.turnCount;
  const variant = game.variant ?? 'classic';
  switch (prompt.kind) {
    case 'draw':
      return `Turn ${turn}: draw to start your turn.`;
    case 'main': {
      const remaining = Math.max(0, (game.ruleset?.maxPlaysPerTurn ?? 3) - game.turn.playsUsed);
      if (remaining <= 0) return `Turn ${turn}: no plays left. End your turn.`;
      return `Turn ${turn}: ${remaining} ${remaining === 1 ? 'play' : 'plays'} left.`;
    }
    case 'payment':
      if (game.pending?.kind === 'payment') {
        const reason = game.pending.payload.reason.replace(/_/g, ' ');
        return `Turn ${turn}: owe $${game.pending.payload.amount} for ${reason}.`;
      }
      return `Turn ${turn}: a payment is due.`;
    case 'response':
      if (game.pending?.kind === 'counter') {
        const request = game.pending.payload;
        const card = getCardDefinition(request.actionCardId, variant).name;
        if (request.chain.length > 0 && prompt.playerId === request.sourcePlayerId) {
          return `Turn ${turn}: ${nameOf(game, request.targetPlayerId)} blocked your ${card}.`;
        }
        return `Turn ${turn}: ${nameOf(game, request.sourcePlayerId)} played ${card}.`;
      }
      return `Turn ${turn}: respond to an action.`;
    case 'selection': {
      const headline = selectionHeadline(game.pending);
      return headline ? `Turn ${turn}: ${headline}.` : `Turn ${turn}: a choice is waiting.`;
    }
    case 'discard': {
      const limit = game.ruleset?.maxHandAtEndTurn ?? 7;
      const count = game.players.find((player) => player.id === prompt.playerId)?.hand.length ?? 0;
      const over = Math.max(0, count - limit);
      if (over > 0) return `Turn ${turn}: discard ${over} ${over === 1 ? 'card' : 'cards'} to end your turn.`;
      return `Turn ${turn}: discard to end the turn.`;
    }
    case 'debt':
      return `Turn ${turn}: repay a debt.`;
    default:
      return `Turn ${turn}`;
  }
}
