import { formatPropertyColor, getCardDefinition, getCardDisplayName, isEveryColorWild, type PropertyColor } from '../cards/catalog';
import {
  PROPERTY_COLORS, cardMoneyValue, findPropertyColorByCard, getLegalActions, getPlayer,
  getSuggestedPaymentCards, propertySets, totalPayableValue,
  type Action, type GameState, type LegalAction, type PlayerState,
} from '../engine';

/** Replay draws name what came out. That field must never become a command in a rollout. */
export function withoutDraw(action: Action): Action {
  if ((action.type === 'draw_cards' || action.type === 'play_action') && action.pick !== undefined) {
    const clean = { ...action };
    delete clean.pick;
    return clean;
  }
  return action;
}

/** Action comparison independent of object key order, including Swift's Codable order. */
export function actionKey(action: Action): string {
  const fields = Object.entries(action).filter(([, value]) => value !== undefined);
  fields.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return JSON.stringify(fields);
}

/** Mirrors live compulsory shortfalls. Historic logs can omit a zero-value Wild. */
export function requiredPayment(state: GameState): LegalAction | undefined {
  if (state.pending?.kind !== 'payment') return;
  const { targetPlayerId, amount } = state.pending.payload;
  const payer = getPlayer(state, targetPlayerId)!;
  if (totalPayableValue(payer, state.variant) >= amount) return;
  const cards = [...payer.bank, ...PROPERTY_COLORS.flatMap(color => payer.properties[color].map(c => c.cardId))]
    .filter(id => state.variant !== 'no_mercy' || !isEveryColorWild(id, state.variant));
  return { label: 'Pay all available assets', action: { type: 'pay_request', playerId: targetPlayerId, cards } };
}

/** Avoid exponential enumeration when there is a compulsory payment or a very large portfolio. */
export function legalChoices(state: GameState, actor: string): LegalAction[] {
  if (state.pending?.kind === 'payment' && state.pending.payload.targetPlayerId === actor) {
    const forced = requiredPayment(state);
    if (forced) return [forced];
    const player = getPlayer(state, actor)!;
    const size = player.bank.length + PROPERTY_COLORS.reduce((n, color) => n + player.properties[color].length, 0);
    if (size > 16) {
      const cards = getSuggestedPaymentCards(state, actor, state.pending.payload.amount);
      return [{ label: 'Suggested payment', action: { type: 'pay_request', playerId: actor, cards } }];
    }
  }
  return getLegalActions(state, actor);
}

/** Refer to visible pile order, never an internal set identifier. */
function pile(view: GameState, owner: PlayerState | undefined, lane: PropertyColor, setId?: string): string {
  if (!owner || !setId || owner.properties[lane].length < 2) return '';
  const groups = propertySets(owner, lane, view.variant);
  const index = groups.findIndex(group => group.setId === setId);
  return groups.length > 1 && index >= 0 ? ' set ' + (index + 1) : '';
}

/** Build short labels only from catalog data and visible targets. Never interpolate recorder strings. */
export function describeChoice(view: GameState, action: Action, compact = true): string {
  const name = (id: string) => getCardDisplayName(id, view.variant);
  const seat = (id?: string) => id ? 'Seat ' + (view.players.findIndex(p => p.id === id) + 1) : '';
  const target = (id?: string) => id ? ' on ' + seat(id) : '';
  const color = formatPropertyColor;
  const player = getPlayer(view, action.playerId)!;
  const pending = view.pending;
  const owner = pending?.kind === 'deal_breaker' || pending?.kind === 'forced_deal' || pending?.kind === 'sly_deal'
    ? getPlayer(view, pending.payload.targetPlayerId) : undefined;
  const from = (id: string, who: PlayerState | undefined, lane: PropertyColor, set?: string) => {
    const group = pile(view, who, lane, set);
    return getCardDefinition(id, view.variant).kind === 'wild'
      ? name(id) + ' (' + color(lane) + group + ')' : color(lane) + group;
  };
  switch (action.type) {
    case 'draw_cards': return 'Draw';
    case 'pass_turn': return 'End turn';
    case 'counter_response': return action.useJustSayNo ? 'Play Just Say No' : 'Pass on Just Say No';
    case 'play_to_bank': return 'Bank ' + name(action.cardId);
    case 'play_property':
      if (getCardDefinition(action.cardId, view.variant).kind === 'property') return 'Place ' + color(action.color) + ' property';
      return 'Place ' + name(action.cardId) + ' in ' + color(action.color) + pile(view, player, action.color, action.setId)
        + (action.attachedToCardId ? ' on ' + name(action.attachedToCardId) : '');
    case 'play_action':
      if (view.pending?.kind === 'rent') return 'Charge ' + seat(action.targetPlayerId) + ' $' + view.pending.payload.amount;
      return 'Play ' + name(action.cardId) + (action.color ? ' for ' + color(action.color) : '') + target(action.targetPlayerId);
    case 'move_wild': return 'Move ' + name(action.cardId) + ' from ' + color(action.fromColor)
      + pile(view, player, action.fromColor, action.fromSetId) + ' to ' + color(action.toColor)
      + pile(view, player, action.toColor, action.setId);
    case 'discard_card': return 'Discard ' + name(action.cardId);
    case 'pay_request': {
      const amount = action.cards.reduce((sum, id) => sum + cardMoneyValue(id, view.variant), 0);
      const assets = action.cards.map(id => {
        const lane = findPropertyColorByCard(player, id);
        if (!lane) return name(id) + ' (bank)';
        const groups = propertySets(player, lane, view.variant);
        const index = groups.findIndex(group => group.entries.some(entry => entry.cardId === id));
        const group = groups.length > 1 ? ' set ' + (index + 1) : '';
        return getCardDefinition(id, view.variant).kind === 'property'
          ? color(lane) + group : name(id) + ' (' + color(lane) + group + ')';
      }).sort();
      const selection = compact && assets.length > 3
        ? assets.slice(0, 2).join(' + ') + ' + ' + (assets.length - 2) + ' more'
        : assets.join(' + ');
      return 'Pay $' + amount + (selection ? ' with ' + selection : '');
    }
    case 'sly_deal_pick': return 'Take ' + from(action.cardId, owner, action.sourceColor, action.sourceSetId)
      + (action.destinationColor !== action.sourceColor || action.setId
        ? ' into ' + color(action.destinationColor) + pile(view, player, action.destinationColor, action.setId) : '');
    case 'forced_deal_pick': return 'Trade ' + from(action.giveCardId, player, action.giveColor, action.giveSetId)
      + ' for ' + from(action.takeCardId, owner, action.takeColor, action.takeSetId)
      + (action.destinationColor !== action.takeColor || action.setId
        ? ' into ' + color(action.destinationColor) + pile(view, player, action.destinationColor, action.setId) : '');
    case 'deal_breaker_pick': return 'Take ' + color(action.color) + (pile(view, owner, action.color, action.setId) || ' set');
    case 'repay_debt': {
      const debt = player.debts?.find(entry => entry.id === action.debtId);
      return 'Repay ' + seat(debt?.creditorPlayerId) + ' with ' + name(action.cardId);
    }
    case 'resolve_debt_card':
      return (action.mode === 'bank' ? 'Bank ' : 'Play ') + name(action.cardId)
        + (action.color ? ' in ' + color(action.color) : '') + target(action.targetPlayerId);
    case 'no_mercy_pick': {
      if (action.choice) return 'Request ' + action.choice + ' cards';
      const card = action.cardId ? name(action.cardId) : 'card';
      if (action.recipientPlayerId) return 'Give ' + card + ' to ' + seat(action.recipientPlayerId);
      const keep = view.pending?.kind === 'no_mercy' && view.pending.payload.step?.endsWith('_keep');
      return (keep ? 'Keep ' : 'Take ') + card + (action.color ? ' in ' + color(action.color) : '');
    }
  }
}

/** Equivalent physical copies do not create extra choices. Keep the actual instance for replay. */
export function distinctChoices(view: GameState, played: Action, legal: LegalAction[]): LegalAction[] {
  if (legal.length < 2 || played.type === 'draw_cards') return [];
  const unique = new Map<string, LegalAction>();
  const counts = new Map<string, number>();
  for (const { action } of [{ action: played }, ...legal]) {
    const key = describeChoice(view, action, false);
    if (unique.has(key)) continue;
    const label = action.type === 'pay_request' && action.cards.length > 3 ? describeChoice(view, action) : key;
    counts.set(label, (counts.get(label) ?? 0) + 1);
    unique.set(key, { action, label });
  }
  if (unique.size < 2) return [];
  const choices = [...unique.values()];
  // Abbreviation is presentation only: never merge two different payments.
  const number = new Map<string, number>();
  for (const choice of choices) {
    const label = choice.label;
    if (counts.get(label)! <= 1) continue;
    const next = (number.get(label) ?? 0) + 1;
    number.set(label, next);
    choice.label += ' · option ' + next;
  }
  return choices;
}
