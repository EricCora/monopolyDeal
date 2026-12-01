import { getCardDefinition, isEveryColorWild, PROPERTY_SET_SIZES } from '../cards/catalog';
import {
  DEFAULT_RULESET,
  getSetCompletionCount,
  getSuggestedPaymentCards,
  isCompletePropertySet,
  propertySets,
  type Action,
  type GameState,
  type LegalAction,
  type PlayerId,
} from '../engine';

export interface ScoredAction {
  action: Action;
  label: string;
  score: number;
  reason: string;
}

function moneyValue(cardId: string, variant: 'classic' | 'no_mercy' = 'classic'): number {
  const card = getCardDefinition(cardId, variant);
  return card.moneyValue ?? card.value;
}

function currentPlayerScore(state: GameState, playerId: PlayerId): number {
  const player = state.players.find((entry) => entry.id === playerId);
  if (!player) return 0;
  const sets = getSetCompletionCount(player, state.variant ?? 'classic');
  const bankValue = player.bank.reduce((sum, cardId) => sum + moneyValue(cardId, state.variant ?? 'classic'), 0);
  return sets * 100 + bankValue;
}

/**
 * How good a pile the property or Wild joins. Completing a set is best, then joining the
 * fullest open pile. An any-color Wild alone can never complete a set, so starting a new
 * color with one scores below anything else. Buildings score 0: this is only about piles.
 */
export function propertyPlacementScore(state: GameState, actorId: PlayerId, action: Extract<Action, { type: 'play_property' }>): number {
  const variant = state.variant ?? 'classic';
  const isProperty = (cardId: string) => {
    const kind = getCardDefinition(cardId, variant).kind;
    return kind === 'property' || kind === 'wild';
  };
  if (!isProperty(action.cardId)) return 0;
  const actor = state.players.find((entry) => entry.id === actorId);
  if (!actor) return 0;
  const required = PROPERTY_SET_SIZES[action.color];
  const everyColor = isEveryColorWild(action.cardId, variant);
  let best = 0;
  for (const set of propertySets(actor, action.color, variant)) {
    if (isCompletePropertySet(set.entries, action.color, variant)) continue;
    const pile = set.entries.filter((entry) => isProperty(entry.cardId));
    if (pile.length >= required) continue;
    const completes = pile.length + 1 >= required && (!everyColor || pile.some((entry) => !isEveryColorWild(entry.cardId, variant)));
    best = Math.max(best, completes ? 120 : pile.length * 25);
  }
  return best === 0 && everyColor ? -30 : best;
}

const HOLD_IN_HAND = new Set(['deal_breaker', 'just_say_no', 'sly_deal', 'forced_deal', 'super_sly_deal']);

function actionScore(state: GameState, actorId: PlayerId, item: LegalAction): ScoredAction {
  const { action } = item;

  if (action.type === 'draw_cards') {
    return { action, label: item.label, score: 900, reason: 'Drawing unlocks the whole turn.' };
  }

  if (action.type === 'discard_card') {
    const value = moneyValue(action.cardId, state.variant ?? 'classic');
    return {
      action,
      label: item.label,
      score: 80 - value,
      reason: `Discarding a lower-value card preserves stronger options.` ,
    };
  }

  if (action.type === 'counter_response') {
    if (action.useJustSayNo) {
      return { action, label: item.label, score: 500, reason: 'Countering can fully cancel the incoming effect.' };
    }
    return { action, label: item.label, score: 260, reason: 'Passing on the counter preserves cards for later.' };
  }

  if (action.type === 'pay_request') {
    const paid = action.cards.reduce((sum, cardId) => sum + moneyValue(cardId, state.variant ?? 'classic'), 0);
    const amount = state.pending?.kind === 'payment' ? state.pending.payload.amount : 0;
    const sensible = getSuggestedPaymentCards(state, actorId, amount).sort((left, right) => left.localeCompare(right)).join('|');
    return {
      action,
      label: item.label,
      score: [...action.cards].sort((left, right) => left.localeCompare(right)).join('|') === sensible ? 300 : 250 - paid,
      reason: 'Prefer lower-cost payment options when resolving debt.' ,
    };
  }

  if (action.type === 'play_property') {
    const actor = state.players.find((entry) => entry.id === actorId);
    const beforeSets = actor ? getSetCompletionCount(actor, state.variant ?? 'classic') : 0;
    const card = getCardDefinition(action.cardId, state.variant ?? 'classic');
    const base = card.kind === 'property' ? 420 : 340;
    const completionBonus = beforeSets >= 2 ? 180 : 40;
    return {
      action,
      label: item.label,
      score: base + completionBonus + propertyPlacementScore(state, actorId, action),
      reason: 'Playing property directly improves set progress and win pressure.' ,
    };
  }

  if (action.type === 'move_wild') {
    return {
      action,
      label: item.label,
      // Wild repositioning is a free maintenance action. Keep it below Pass
      // so bots cannot oscillate a wild between two legal lanes forever.
      score: 5,
      reason: 'Moving a wild can optimize set completion and future rent value.' ,
    };
  }

  if (action.type === 'play_to_bank') {
    const value = moneyValue(action.cardId, state.variant ?? 'classic');
    const actor = state.players.find((entry) => entry.id === actorId);
    const handLimit = state.ruleset?.maxHandAtEndTurn ?? DEFAULT_RULESET.maxHandAtEndTurn;
    const kind = getCardDefinition(action.cardId, state.variant ?? 'classic').actionKind;
    // Banked, a Deal Breaker is only $5. Hold it for a target, unless the hand has to shrink.
    if (kind && HOLD_IN_HAND.has(kind) && (actor?.hand.length ?? 0) <= handLimit) {
      return { action, label: item.label, score: 10, reason: 'This card is worth more played later than banked now.' };
    }
    return {
      action,
      label: item.label,
      score: 200 + value * 6,
      reason: 'Banking increases payment resilience and future spend flexibility.' ,
    };
  }

  if (action.type === 'play_action') {
    const card = getCardDefinition(action.cardId, state.variant ?? 'classic');
    const kind = card.actionKind;
    const actionKindScore: Record<string, number> = {
      deal_breaker: 650,
      forced_deal: 560,
      sly_deal: 500,
      debt_collector: 450,
      its_my_birthday: 430,
      rent: 410,
      rent_wild: 410,
      just_say_no: 230,
      pass_go: 380,
      house: 360,
      hotel: 330,
      double_rent: 340,
      forced_debt: 520,
      go_again: 480,
      heist: 500,
      market_crash: 560,
      repossession: 540,
      shack: 320,
      super_sly_deal: 620,
      tax_collector: 500,
      tough_luck: 470,
      unfair_trade: 360,
      yoink: 460,
    };
    const score = (kind ? actionKindScore[kind] : 300) + (item.requiresPropertyTransfer ? 40 : 0);
    return {
      action,
      label: item.label,
      score,
      reason: card.name + ' is a high-leverage action in this position.',
    };
  }

  if (action.type === 'sly_deal_pick' || action.type === 'forced_deal_pick' || action.type === 'deal_breaker_pick' || action.type === 'no_mercy_pick') {
    return {
      action,
      label: item.label,
      score: 520,
      reason: 'Resolving a targeted property selection can swing set control.' ,
    };
  }

  if (action.type === 'repay_debt' || action.type === 'resolve_debt_card') {
    return {
      action,
      label: item.label,
      score: 540,
      reason: 'Clearing a required debt step keeps the turn moving legally.',
    };
  }

  if (action.type === 'pass_turn') {
    const maxPlaysPerTurn = state.ruleset?.maxPlaysPerTurn ?? DEFAULT_RULESET.maxPlaysPerTurn;
    const playBudgetSpent = state.turn.playsUsed >= maxPlaysPerTurn;
    const base = playBudgetSpent ? 210 : 20;
    return {
      action,
      label: item.label,
      score: base,
      reason: playBudgetSpent ? 'Play budget is spent; passing is efficient.' : 'Passing early can avoid overextending.' ,
    };
  }

  return {
    action,
    label: item.label,
    score: 100,
    reason: 'Fallback strategic baseline.',
  };
}

export function rankHeuristicActions(state: GameState, actorId: PlayerId, legalActions: LegalAction[]): ScoredAction[] {
  return legalActions
    .map((item) => actionScore(state, actorId, item))
    .sort((left, right) => right.score - left.score);
}

export function chooseHeuristicAction(state: GameState, actorId: PlayerId, legalActions: LegalAction[]): ScoredAction | null {
  if (legalActions.length === 0) return null;
  const ranked = rankHeuristicActions(state, actorId, legalActions);
  const top = ranked[0];
  const actorStrength = currentPlayerScore(state, actorId);
  if (top.action.type === 'pass_turn' && actorStrength < 180) {
    const better = ranked.find((entry) => entry.action.type !== 'pass_turn' && entry.action.type !== 'move_wild' && entry.score >= top.score);
    if (better) return better;
  }
  return top;
}
