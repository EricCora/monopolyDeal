import { getCardDefinition, isEveryColorWild, PROPERTY_SET_SIZES, type PropertyColor } from '../cards/catalog';
import {
  DEFAULT_RULESET,
  PROPERTY_COLORS,
  canCardBePlacedInColor,
  countCompleteSets,
  getRentAmount,
  getSetCompletionCount,
  getSuggestedPaymentCards,
  isCompletePropertySet,
  movablePropertyCards,
  propertySets,
  totalBankValue,
  totalPayableValue,
  type Action,
  type CounterRequest,
  type GameState,
  type LegalAction,
  type PlayerId,
  type PlayerState,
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

/** No Mercy effects worth a Just Say No whatever else is at stake. */
const ALWAYS_BLOCK = new Set(['repossession', 'tax_collector', 'tough_luck', 'super_sly_deal']);

/** How many times a bot may reposition Wilds in one turn. */
export const MAX_WILD_MOVES_PER_TURN = 2;

function isPileCard(cardId: string, variant: 'classic' | 'no_mercy'): boolean {
  const kind = getCardDefinition(cardId, variant).kind;
  return kind === 'property' || kind === 'wild';
}

function playerById(state: GameState, playerId: PlayerId | undefined): PlayerState | undefined {
  return playerId === undefined ? undefined : state.players.find((entry) => entry.id === playerId);
}

export function wildMovesThisTurn(state: GameState): number {
  let wildMoves = 0;
  for (let index = state.history.length - 1; index >= 0; index -= 1) {
    const { type } = state.history[index];
    if (type === 'draw' || type === 'turn_passed' || type === 'go_again') break;
    if (type === 'wild_move') wildMoves += 1;
  }
  return wildMoves;
}

/** The other property cards in the pile that holds `cardId`. */
function pileMates(player: PlayerState, color: PropertyColor, cardId: string, variant: 'classic' | 'no_mercy'): number {
  const set = propertySets(player, color, variant).find((candidate) => candidate.entries.some((entry) => entry.cardId === cardId));
  return set ? set.entries.filter((entry) => entry.cardId !== cardId && isPileCard(entry.cardId, variant)).length : 0;
}

function placementOf(state: GameState, actorId: PlayerId, cardId: string, color: PropertyColor): number {
  return propertyPlacementScore(state, actorId, { type: 'play_property', playerId: actorId, cardId, color });
}

/** Taking a card: how well it joins the bot's piles, how much it sets the owner back, and its worth. */
function takeValue(state: GameState, actorId: PlayerId, owner: PlayerState, cardId: string, sourceColor: PropertyColor, destination: PropertyColor): number {
  const variant = state.variant ?? 'classic';
  return placementOf(state, actorId, cardId, destination) + 10 * pileMates(owner, sourceColor, cardId, variant) + moneyValue(cardId, variant);
}

/** Giving a card away: what its own pile loses, and its worth. */
function giveCost(state: GameState, actor: PlayerState, cardId: string, color: PropertyColor): number {
  const variant = state.variant ?? 'classic';
  return 30 * pileMates(actor, color, cardId, variant) + moneyValue(cardId, variant);
}

function bestTake(state: GameState, actorId: PlayerId, owner: PlayerState): number | null {
  const variant = state.variant ?? 'classic';
  let best: number | null = null;
  for (const movable of movablePropertyCards(owner, variant)) {
    const definition = getCardDefinition(movable.cardId, variant);
    for (const color of PROPERTY_COLORS) {
      if (!canCardBePlacedInColor(definition, color)) continue;
      const value = takeValue(state, actorId, owner, movable.cardId, movable.color, color);
      if (best === null || value > best) best = value;
    }
  }
  return best;
}

function setWorth(player: PlayerState, color: PropertyColor, setId: string | undefined, variant: 'classic' | 'no_mercy'): number {
  const set = propertySets(player, color, variant).find((candidate) => setId === undefined || candidate.setId === setId);
  return set ? set.entries.reduce((sum, entry) => sum + moneyValue(entry.cardId, variant), 0) : 0;
}

/** What the payers can actually hand over for a charge of `amount` each. */
function collectible(state: GameState, payers: PlayerState[], amount: number, onePayer: boolean): number {
  const variant = state.variant ?? 'classic';
  let total = 0;
  let best = 0;
  for (const payer of payers) {
    const paid = Math.min(amount, totalPayableValue(payer, variant));
    total += paid;
    best = Math.max(best, paid);
  }
  return onePayer ? best : total;
}

function rentCollection(state: GameState, actor: PlayerState, kind: string, color: PropertyColor, multiplier: number): number {
  const variant = state.variant ?? 'classic';
  const opponents = state.players.filter((entry) => entry.id !== actor.id);
  return collectible(state, opponents, getRentAmount(actor, color, variant) * multiplier, variant === 'classic' && kind === 'rent');
}

/** The most the rent cards in hand could collect, at the given multiplier. */
function bestRentInHand(state: GameState, actor: PlayerState, excludedCardId: string, multiplier: number): number {
  const variant = state.variant ?? 'classic';
  let best = 0;
  for (const cardId of actor.hand) {
    if (cardId === excludedCardId) continue;
    const card = getCardDefinition(cardId, variant);
    if (card.actionKind !== 'rent' && card.actionKind !== 'rent_wild') continue;
    for (const color of PROPERTY_COLORS) {
      if (!card.rentMatrix?.[color]) continue;
      best = Math.max(best, rentCollection(state, actor, card.actionKind, color, multiplier));
    }
  }
  return best;
}

/** What a charge card is expected to collect, or null if the action isn't a charge. */
function expectedCollection(state: GameState, actor: PlayerState, action: Extract<Action, { type: 'play_action' }>): number | null {
  const variant = state.variant ?? 'classic';
  const target = playerById(state, action.targetPlayerId);
  if (state.pending?.kind === 'rent') return target ? collectible(state, [target], state.pending.payload.amount, true) : 0;
  const kind = getCardDefinition(action.cardId, variant).actionKind;
  const opponents = state.players.filter((entry) => entry.id !== actor.id);
  const multiplier = state.pending ? 1 : state.turn.doubleRentMultiplier;
  if (kind === 'rent' || kind === 'rent_wild') return action.color ? rentCollection(state, actor, kind, action.color, multiplier) : 0;
  if (kind === 'double_rent' && variant === 'no_mercy') return action.color ? rentCollection(state, actor, kind, action.color, 2) : 0;
  if (kind === 'its_my_birthday') return collectible(state, opponents, 2, false);
  if (kind === 'debt_collector') return target ? collectible(state, [target], 5, true) : 0;
  if (kind === 'yoink') return target ? collectible(state, [target], 10, true) : 0;
  return null;
}

/** Charging nobody who can pay wastes the card; otherwise each dollar collected counts. */
function chargeScore(expected: number): number {
  return expected <= 0 ? 150 : 410 + 10 * expected;
}

/** What the bot stands to lose (or, answering a counter to its own card, to gain). */
function counterStake(state: GameState, request: CounterRequest): number {
  const variant = state.variant ?? 'classic';
  const defending = request.awaitingPlayerId === request.targetPlayerId;
  const effect = request.effect;
  if (effect.kind === 'payment') {
    const target = playerById(state, effect.payload.targetPlayerId);
    if (!target) return 0;
    if (!defending) return collectible(state, [target], effect.payload.amount, true);
    const cards = getSuggestedPaymentCards(state, target.id, effect.payload.amount);
    return cards.reduce((sum, cardId) => sum + moneyValue(cardId, variant) + (isPileCard(cardId, variant) ? 3 : 0), 0);
  }
  if (effect.kind === 'deal_breaker') return 20;
  if (effect.kind === 'sly_deal') return 5;
  if (effect.kind === 'forced_deal') return 4;
  if (effect.kind === 'no_mercy') {
    const kind = effect.payload.effect;
    if (ALWAYS_BLOCK.has(kind)) return 20;
    if (kind === 'forced_debt') return 3;
    if (kind === 'unfair_trade') return 4;
    return 5;
  }
  return 4;
}

/**
 * Board strength a Wild move must raise: a complete set, then how full the fullest open
 * pile is (squared, so gathering cards beats spreading them), then rent. Colors add up
 * independently, and a move counts only if it raises the total, so moves can't cycle.
 */
function colorPotential(player: PlayerState, color: PropertyColor, variant: 'classic' | 'no_mercy'): number {
  let complete = false;
  let open = 0;
  for (const set of propertySets(player, color, variant)) {
    if (isCompletePropertySet(set.entries, color, variant)) complete = true;
    else open = Math.max(open, set.entries.filter((entry) => isPileCard(entry.cardId, variant)).length);
  }
  return (complete ? 100 : 0) + 10 * open * open + getRentAmount(player, color, variant);
}

/** Per-ranking memo of color potentials, since many Wild moves share a source or a color. */
type PotentialCache = Map<string, number>;

function wildMoveGain(state: GameState, actorId: PlayerId, action: Extract<Action, { type: 'move_wild' }>, cache: PotentialCache): number {
  const variant = state.variant ?? 'classic';
  const actor = playerById(state, actorId);
  if (!actor) return 0;
  const memo = (key: string, compute: () => number) => {
    let value = cache.get(key);
    if (value === undefined) {
      value = compute();
      cache.set(key, value);
    }
    return value;
  };
  const before = (color: PropertyColor) => memo(`${actorId}|${color}`, () => colorPotential(actor, color, variant));
  const fromAfter = memo(`${actorId}|${action.fromColor}|-${action.cardId}`, () => colorPotential({
    ...actor,
    properties: { ...actor.properties, [action.fromColor]: actor.properties[action.fromColor].filter((entry) => entry.cardId !== action.cardId) },
  }, action.fromColor, variant));
  const toAfter = colorPotential({
    ...actor,
    properties: { ...actor.properties, [action.toColor]: [...actor.properties[action.toColor], { cardId: action.cardId, assignedColor: action.toColor, setId: action.setId }] },
  }, action.toColor, variant);
  return fromAfter - before(action.fromColor) + toAfter - before(action.toColor);
}

/** Repay a debt with the card that costs least to lose: money, then other actions, then properties, key cards last. */
function repayScore(cardId: string, variant: 'classic' | 'no_mercy'): number {
  const card = getCardDefinition(cardId, variant);
  const key = (card.actionKind !== undefined && HOLD_IN_HAND.has(card.actionKind)) || isEveryColorWild(cardId, variant);
  const tier = key ? 3 : card.kind === 'money' ? 0 : card.kind === 'property' || card.kind === 'wild' ? 2 : 1;
  return 540 - 20 * tier - moneyValue(cardId, variant);
}

function pickScore(state: GameState, actorId: PlayerId, action: Action): number {
  const variant = state.variant ?? 'classic';
  const actor = playerById(state, actorId);
  if (!actor) return 520;
  if (action.type === 'sly_deal_pick' && state.pending?.kind === 'sly_deal') {
    const owner = playerById(state, state.pending.payload.targetPlayerId);
    return 520 + (owner ? takeValue(state, actorId, owner, action.cardId, action.sourceColor, action.destinationColor) : 0);
  }
  if (action.type === 'forced_deal_pick' && state.pending?.kind === 'forced_deal') {
    const owner = playerById(state, state.pending.payload.targetPlayerId);
    const gain = owner ? takeValue(state, actorId, owner, action.takeCardId, action.takeColor, action.destinationColor) : 0;
    return 520 + gain - giveCost(state, actor, action.giveCardId, action.giveColor);
  }
  if (action.type === 'deal_breaker_pick' && state.pending?.kind === 'deal_breaker') {
    const owner = playerById(state, state.pending.payload.targetPlayerId);
    return 520 + (owner ? setWorth(owner, action.color, action.setId, variant) : 0);
  }
  if (action.type === 'no_mercy_pick' && state.pending?.kind === 'no_mercy') {
    const request = state.pending.payload;
    if (action.recipientPlayerId) {
      // Hand redistributed cards to whoever is furthest from winning.
      const recipient = playerById(state, action.recipientPlayerId);
      return 520 - (recipient ? 100 * countCompleteSets(recipient, variant) + totalBankValue(recipient, variant) : 0);
    }
    if (!action.cardId) return 520;
    if (request.effect === 'heist' || request.effect === 'tax_collector') return 520 + moneyValue(action.cardId, variant);
    const owner = playerById(state, action.targetPlayerId);
    if (request.effect === 'market_crash' && owner && action.color) {
      return 520 + takeValue(state, actorId, owner, action.cardId, action.color, action.color);
    }
    if (request.effect === 'repossession' && action.color) {
      return 520 + 30 * pileMates(actor, action.color, action.cardId, variant) + moneyValue(action.cardId, variant);
    }
  }
  return 520;
}

/** How much better a targeted steal or swap is against this opponent than against a bare board. */
function targetBonus(state: GameState, actor: PlayerState, kind: string, targetId: PlayerId): number {
  const variant = state.variant ?? 'classic';
  const target = playerById(state, targetId);
  if (!target) return 0;
  if (kind === 'sly_deal') return Math.min(100, bestTake(state, actor.id, target) ?? 0);
  if (kind === 'forced_deal') {
    const take = bestTake(state, actor.id, target);
    let give: number | null = null;
    for (const own of movablePropertyCards(actor, variant)) {
      const cost = giveCost(state, actor, own.cardId, own.color);
      if (give === null || cost < give) give = cost;
    }
    if (take === null || give === null) return 0;
    return Math.max(-100, Math.min(100, take - give));
  }
  if (kind === 'deal_breaker') {
    let best = 0;
    for (const color of PROPERTY_COLORS) {
      for (const set of propertySets(target, color, variant)) {
        if (isCompletePropertySet(set.entries, color, variant)) best = Math.max(best, setWorth(target, color, set.setId, variant));
      }
    }
    return Math.min(40, best);
  }
  return 0;
}

function actionScore(state: GameState, actorId: PlayerId, item: LegalAction, cache: PotentialCache = new Map()): ScoredAction {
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
      const variant = state.variant ?? 'classic';
      const held = (playerById(state, actorId)?.hand ?? [])
        .filter((cardId) => getCardDefinition(cardId, variant).actionKind === 'just_say_no').length;
      const stake = state.pending?.kind === 'counter' ? counterStake(state, state.pending.payload) : 0;
      // With a spare Just Say No, smaller stakes are worth blocking.
      if (stake < (held >= 2 ? 2 : 4)) {
        return { action, label: item.label, score: 200, reason: 'Too little is at stake to spend a Just Say No.' };
      }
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
    // Moving a Wild is free, so it only scores above Pass when it strictly raises complete
    // sets and rent. That can't go round in circles, and the per-turn cap backs it up.
    const gain = wildMovesThisTurn(state) < MAX_WILD_MOVES_PER_TURN ? wildMoveGain(state, actorId, action, cache) : 0;
    return {
      action,
      label: item.label,
      score: gain > 0 ? 215 + gain : 5,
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
    const actor = playerById(state, actorId);
    const expected = actor ? expectedCollection(state, actor, action) : null;
    let base = kind ? actionKindScore[kind] : 300;
    if (expected !== null) {
      base = chargeScore(expected);
      // Double Rent has already been paid for: cash it in.
      if (!state.pending && state.turn.doubleRentMultiplier > 1 && (kind === 'rent' || kind === 'rent_wild') && expected > 0) base += 100;
    } else if (kind === 'double_rent' && actor) {
      // Classic Double Rent doubles the next rent, so it is worth only what doubling adds.
      const single = bestRentInHand(state, actor, action.cardId, state.turn.doubleRentMultiplier);
      const doubled = bestRentInHand(state, actor, action.cardId, state.turn.doubleRentMultiplier * 2);
      base = doubled > single ? chargeScore(doubled) : 150;
    } else if (kind && actor && action.targetPlayerId && !state.pending) {
      base += targetBonus(state, actor, kind, action.targetPlayerId);
    }
    const score = base + (item.requiresPropertyTransfer ? 40 : 0);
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
      score: pickScore(state, actorId, action),
      reason: 'Resolving a targeted property selection can swing set control.' ,
    };
  }

  if (action.type === 'repay_debt') {
    return {
      action,
      label: item.label,
      score: repayScore(action.cardId, state.variant ?? 'classic'),
      reason: 'Repaying with the card that costs least to lose.',
    };
  }

  if (action.type === 'resolve_debt_card') {
    const variant = state.variant ?? 'classic';
    let score = 540;
    if (action.mode === 'property' && action.color) score += placementOf(state, actorId, action.cardId, action.color);
    if (action.mode === 'action') {
      const play = actionScore(state, actorId, {
        label: item.label,
        action: { type: 'play_action', playerId: actorId, cardId: action.cardId, targetPlayerId: action.targetPlayerId, color: action.color },
      }).score;
      score = play > 200 + moneyValue(action.cardId, variant) * 6 ? 560 : 530;
    }
    return {
      action,
      label: item.label,
      score,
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
  const cache: PotentialCache = new Map();
  return legalActions
    .map((item) => actionScore(state, actorId, item, cache))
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
