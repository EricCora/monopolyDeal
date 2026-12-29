import { getCardDefinition, isEveryColorWild, PROPERTY_SET_SIZES, type ActionKind, type GameVariant } from '../cards/catalog';
import {
  PROPERTY_COLORS,
  applyAction,
  getLegalActions,
  getNextPrompt,
  getSetCompletionCount,
  isCompletePropertySet,
  isGameOver,
  propertySets,
  type GameState,
  type LegalAction,
  type PlayerId,
  type PlayerState,
} from '../engine';
import { drawCountForAction } from '../engine/drawPick';
import { ruleset, rngFromSeed, shuffle } from '../engine/core';
import { chooseHeuristicAction, MAX_WILD_MOVES_PER_TURN, propertyPlacementScore, rankHeuristicActions, wildMovesThisTurn, type ScoredAction } from './heuristic';

interface RolloutOptions {
  simulations?: number;
  depth?: number;
  seed?: number;
  /** Stops simulating after this long and decides on what it has. */
  timeBudgetMs?: number;
}

/** What a card is worth kept in hand. Anything not listed is a little better than an unbanked $1. */
const HAND_VALUE: Partial<Record<ActionKind, number>> = {
  deal_breaker: 40, super_sly_deal: 40, just_say_no: 35, sly_deal: 25, forced_deal: 18,
};

function handValue(player: PlayerState, variant: GameVariant, limit: number): number {
  return player.hand
    .map((cardId) => {
      const card = getCardDefinition(cardId, variant);
      if (card.kind === 'money') return 5;
      return (card.actionKind && HAND_VALUE[card.actionKind]) ?? 7;
    })
    .sort((left, right) => right - left)
    // Cards past the limit get discarded, so they are worth nothing.
    .slice(0, limit)
    .reduce((sum, value) => sum + value, 0);
}

/** Cards on the table: complete sets first, then how close each open pile is, then the bank by value. */
function boardValue(player: PlayerState, variant: GameVariant): number {
  const complete = getSetCompletionCount(player, variant);
  let value = complete * 220 + (complete >= 2 ? 80 : 0);
  for (const color of PROPERTY_COLORS) {
    for (const set of propertySets(player, color, variant)) {
      if (isCompletePropertySet(set.entries, color, variant)) continue;
      const pile = set.entries.filter((entry) => ['property', 'wild'].includes(getCardDefinition(entry.cardId, variant).kind));
      const progress = Math.min(1, pile.length / PROPERTY_SET_SIZES[color]);
      // Any-color Wilds alone never make a set, so they show no progress.
      const canFinish = pile.some((entry) => !isEveryColorWild(entry.cardId, variant));
      value += pile.length * 12 + (canFinish ? 90 * progress * progress : 0);
    }
  }
  for (const cardId of player.bank) {
    const card = getCardDefinition(cardId, variant);
    value += 6 + 4 * (card.moneyValue ?? card.value);
  }
  return value;
}

function evaluateState(state: GameState, playerId: PlayerId): number {
  const me = state.players.find((player) => player.id === playerId);
  if (!me) return -999;
  const variant = state.variant ?? 'classic';
  const limit = ruleset(state).maxHandAtEndTurn;
  const opponents = state.players
    .filter((player) => player.id !== playerId)
    .map((player) => 0.95 * boardValue(player, variant) + 5 * Math.min(player.hand.length, limit));
  return boardValue(me, variant) + handValue(me, variant, limit) - Math.max(0, ...opponents);
}

/**
 * A deal that fits everything the player can see. The cards they can't see (other hands and
 * the draw pile) are pooled, sorted so the real deal leaves no trace, and dealt out again.
 * The discards are shuffled too, because the engine's reshuffle order follows from theirs.
 */
function sampleHiddenCards(state: GameState, viewerId: PlayerId, rand: () => number): GameState {
  const others = state.players.filter((player) => player.id !== viewerId);
  const unseen = shuffle([...others.flatMap((player) => player.hand), ...state.drawPile].sort(), rand);
  const players = state.players.map((player) => (
    player.id === viewerId ? player : { ...player, hand: unseen.splice(0, player.hand.length) }
  ));
  return {
    ...state,
    players,
    drawPile: unseen,
    discardPile: shuffle([...state.discardPile].sort(), rand),
    // Only this turn's Wild moves are ever read back. A long log just slows every imagined move.
    history: state.history.slice(-60),
  };
}

function chooseRolloutAction(state: GameState, actorId: PlayerId, legalActions: LegalAction[], rand: () => number): LegalAction {
  if (legalActions.length === 1) return legalActions[0];

  const ranked = rankHeuristicActions(state, actorId, legalActions);
  const top = ranked.slice(0, Math.min(3, ranked.length));
  if (top.length === 0) return legalActions[0];

  const roll = rand();
  // Mostly the best-ranked move, so imagined turns look like real ones, with a little variety.
  if (roll < 0.9) {
    const selected = top[0];
    return legalActions.find((item) => JSON.stringify(item.action) === JSON.stringify(selected.action)) ?? legalActions[0];
  }
  if (roll < 0.96) {
    const selected = top[Math.min(1, top.length - 1)];
    return legalActions.find((item) => JSON.stringify(item.action) === JSON.stringify(selected.action)) ?? legalActions[0];
  }
  const selected = top[Math.min(2, top.length - 1)];
  return legalActions.find((item) => JSON.stringify(item.action) === JSON.stringify(selected.action)) ?? legalActions[0];
}

function rolloutSimulation(startState: GameState, rootPlayerId: PlayerId, depth: number, rand: () => number): number {
  let state = startState;

  for (let step = 0; step < depth; step += 1) {
    const status = isGameOver(state);
    if (status.done) {
      if (status.winnerId === rootPlayerId) return 1200 - step * 10;
      return -1200 + step * 10;
    }

    const prompt = getNextPrompt(state);
    const legal = getLegalActions(state, prompt.playerId);
    if (legal.length === 0) break;

    const selected = chooseRolloutAction(state, prompt.playerId, legal, rand);
    const result = applyAction(state, selected.action);
    if (result.error) break;
    state = result.state;
  }

  return evaluateState(state, rootPlayerId);
}

/**
 * Moving a Wild costs no play, so a bot whose simulations keep rating it highest would
 * never end its turn and the game would freeze. Past the limit, it has to do something else.
 */
function allowedMoves(state: GameState, legalActions: LegalAction[]): LegalAction[] {
  if (wildMovesThisTurn(state) < MAX_WILD_MOVES_PER_TURN) return legalActions;
  const others = legalActions.filter((item) => item.action.type !== 'move_wild');
  return others.length > 0 ? others : legalActions;
}

/**
 * Passing with plays left wastes them when there is a card to put down that only helps from
 * the table (money, a property, a building), when Pass Go could draw, or when the hand is over
 * the limit and the next step is throwing a card away. The search looks too few moves ahead
 * to see this reliably. Cards worth holding, like Deal Breaker, don't count.
 */
function withoutWastefulPass(state: GameState, actorId: PlayerId, legalActions: LegalAction[]): LegalAction[] {
  const variant = state.variant ?? 'classic';
  const rules = ruleset(state);
  if (state.pending || state.turn.phase !== 'action' || state.turn.playsUsed >= rules.maxPlaysPerTurn) return legalActions;
  const actor = state.players.find((player) => player.id === actorId);
  const overLimit = (actor?.hand.length ?? 0) > rules.maxHandAtEndTurn;
  const canDraw = state.drawPile.length + state.discardPile.length > 0;
  const useful = legalActions.some(({ action }) => {
    if (action.type === 'play_to_bank') return overLimit || getCardDefinition(action.cardId, variant).kind === 'money';
    if (action.type === 'play_property') return overLimit || !isEveryColorWild(action.cardId, variant);
    if (action.type === 'play_action') return overLimit || (canDraw && (drawCountForAction(state, action) ?? 0) > 0);
    return false;
  });
  return useful ? legalActions.filter((item) => item.action.type !== 'pass_turn') : legalActions;
}

/** Choices whose worth lies in which pile or card they touch, not in what happens next. */
const PICKS = new Set<string>(['sly_deal_pick', 'forced_deal_pick', 'deal_breaker_pick', 'repay_debt']);

/**
 * Simulations only count complete sets, so they can't tell a good pile from a bad one for
 * the same card. Keep only each card's best piles and let them judge the rest. The same
 * goes for which card a Sly Deal, Forced Deal or Deal Breaker takes, or a debt is repaid
 * with: only the best-scored picks are simulated.
 */
function bestPlacements(state: GameState, actorId: PlayerId, legalActions: LegalAction[]): LegalAction[] {
  if (legalActions.length > 0 && legalActions.every((item) => PICKS.has(item.action.type))) {
    const ranked = rankHeuristicActions(state, actorId, legalActions);
    const top = ranked[0].score;
    const keep = new Set(ranked.filter((entry) => entry.score === top).map((entry) => JSON.stringify(entry.action)));
    return legalActions.filter((item) => keep.has(JSON.stringify(item.action)));
  }
  const best = new Map<string, number>();
  const score = (item: LegalAction) =>
    item.action.type === 'play_property' ? propertyPlacementScore(state, actorId, item.action) : 0;
  for (const item of legalActions) {
    if (item.action.type !== 'play_property') continue;
    const current = best.get(item.action.cardId);
    const value = score(item);
    if (current === undefined || value > current) best.set(item.action.cardId, value);
  }
  return legalActions.filter((item) => item.action.type !== 'play_property' || score(item) === best.get(item.action.cardId));
}

/** A narrow opening safeguard, not a rule to expose properties or always spend a play.
 * When the untouched opening has useful development cards, a stocked Pass Go buys options
 * before giving up all three plays. Later passes are still judged normally by the search. */
function openingPassGo(state: GameState, actorId: PlayerId, legal: LegalAction[]): LegalAction | undefined {
  if (state.variant === 'no_mercy' || state.turnCount > 2 || state.turn.phase !== 'action'
    || state.turn.playsUsed !== 0 || state.pending || state.drawPile.length < 2
    || !legal.some((option) => option.action.type === 'play_property')) return undefined;
  const actor = state.players.find((player) => player.id === actorId);
  if (!actor || actor.bank.length > 0 || Object.values(actor.properties).some((cards) => cards.length > 0)) return undefined;
  return legal.find((option) => option.action.type === 'play_action' && drawCountForAction(state, option.action) === 2);
}

export interface RolloutDecision extends ScoredAction {
  simulationScore: number;
  simulations: number;
}

export function chooseMonteCarloAction(
  state: GameState,
  actorId: PlayerId,
  legalActions: LegalAction[],
  options: RolloutOptions = {},
): RolloutDecision | null {
  if (legalActions.length === 0) return null;

  const startedAt = Date.now();
  const outOfTime = () => options.timeBudgetMs != null && Date.now() - startedAt > options.timeBudgetMs;
  const simulations = options.simulations ?? 16;
  const depth = options.depth ?? 10;
  const rand = rngFromSeed(options.seed ?? state.turnCount + state.history.length + 17);
  // Nearby seeds start out nearly alike, so skip the first few numbers.
  for (let skip = 0; skip < 3; skip += 1) rand();
  // Every move is judged on the same imagined deals, made before any move is tried.
  const worlds = Array.from({ length: simulations }, () => ({
    state: sampleHiddenCards(state, actorId, rand),
    seed: 1 + Math.floor(rand() * 2147483645),
  }));

  let best: RolloutDecision | null = null;
  const openingDraw = openingPassGo(state, actorId, legalActions);
  let openingDrawDecision: RolloutDecision | null = null;

  let candidates = bestPlacements(state, actorId, withoutWastefulPass(state, actorId, allowedMoves(state, legalActions)));
  if (options.timeBudgetMs != null) {
    // Under a time limit the most promising moves go first, and running out of time only
    // drops the weakest. A move that never got simulated can't win on its raw score.
    const byAction = new Map(candidates.map((item) => [JSON.stringify(item.action), item]));
    candidates = rankHeuristicActions(state, actorId, candidates)
      .map((entry) => byAction.get(JSON.stringify(entry.action)))
      .filter((item): item is LegalAction => item !== undefined);
  }

  for (const legal of candidates) {
    if (best && outOfTime()) break;
    const immediate = chooseHeuristicAction(state, actorId, [legal]);
    let total = immediate?.score ?? 0;

    let ran = 0;
    let rejected = false;
    for (const world of worlds) {
      if ((best || ran > 0) && outOfTime()) break;
      const first = applyAction(world.state, legal.action);
      if (first.error) {
        rejected = true;
        break;
      }
      total += rolloutSimulation(first.state, actorId, depth, rngFromSeed(world.seed));
      ran += 1;
    }
    if (rejected) continue;
    // A move cut short was judged on fewer deals than the others, so it can't be compared.
    if (best && ran < worlds.length) break;

    const average = total / (ran + 1);
    const candidate: RolloutDecision = {
      action: legal.action,
      label: legal.label,
      score: average,
      reason: `${ran} rollout simulations estimated this as strongest expected value.`,
      simulationScore: average,
      simulations: ran,
    };

    if (legal === openingDraw) openingDrawDecision = candidate;
    if (!best || candidate.score > best.score) {
      best = candidate;
    }
  }

  if (best?.action.type === 'pass_turn' && openingDraw) {
    const draw = openingDrawDecision ?? chooseHeuristicAction(state, actorId, [openingDraw]);
    if (draw) return {
      simulationScore: draw.score,
      simulations: 0,
      ...draw,
      reason: 'Draw before giving up an untouched opening turn.',
    };
  }
  if (best) return best;

  const fallback = chooseHeuristicAction(state, actorId, legalActions);
  if (!fallback) return null;
  return {
    ...fallback,
    simulationScore: fallback.score,
    simulations: 0,
  };
}
