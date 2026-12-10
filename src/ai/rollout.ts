import {
  applyAction,
  getLegalActions,
  getNextPrompt,
  getSetCompletionCount,
  isGameOver,
  type GameState,
  type LegalAction,
  type PlayerId,
} from '../engine';
import { drawCountForAction } from '../engine/drawPick';
import { chooseHeuristicAction, MAX_WILD_MOVES_PER_TURN, propertyPlacementScore, rankHeuristicActions, wildMovesThisTurn, type ScoredAction } from './heuristic';

interface RolloutOptions {
  simulations?: number;
  depth?: number;
  seed?: number;
  /** Stops simulating after this long and decides on what it has. */
  timeBudgetMs?: number;
}

function makeRand(seed: number): () => number {
  let value = seed % 2147483647;
  if (value <= 0) value += 2147483646;
  return () => {
    value = (value * 16807) % 2147483647;
    return (value - 1) / 2147483646;
  };
}

function evaluateState(state: GameState, playerId: PlayerId): number {
  const me = state.players.find((player) => player.id === playerId);
  if (!me) return -999;

  const mySets = getSetCompletionCount(me, state.variant ?? 'classic');
  const myBank = me.bank.length;
  const myHand = me.hand.length;
  const myScore = mySets * 220 + myBank * 16 + myHand * 6;

  let bestOpponent = -Infinity;
  for (const player of state.players) {
    if (player.id === playerId) continue;
    const score = getSetCompletionCount(player, state.variant ?? 'classic') * 200 + player.bank.length * 14 + player.hand.length * 5;
    if (score > bestOpponent) bestOpponent = score;
  }

  return myScore - (Number.isFinite(bestOpponent) ? bestOpponent : 0);
}

function chooseRolloutAction(state: GameState, actorId: PlayerId, legalActions: LegalAction[], rand: () => number): LegalAction {
  if (legalActions.length === 1) return legalActions[0];

  const ranked = rankHeuristicActions(state, actorId, legalActions);
  const top = ranked.slice(0, Math.min(3, ranked.length));
  if (top.length === 0) return legalActions[0];

  const roll = rand();
  if (roll < 0.62) {
    const selected = top[0];
    return legalActions.find((item) => JSON.stringify(item.action) === JSON.stringify(selected.action)) ?? legalActions[0];
  }
  if (roll < 0.86) {
    const selected = top[Math.min(1, top.length - 1)];
    return legalActions.find((item) => JSON.stringify(item.action) === JSON.stringify(selected.action)) ?? legalActions[0];
  }
  const selected = top[Math.min(2, top.length - 1)];
  return legalActions.find((item) => JSON.stringify(item.action) === JSON.stringify(selected.action)) ?? legalActions[0];
}

function rolloutSimulation(startState: GameState, rootPlayerId: PlayerId, depth: number, rand: () => number): number {
  let state = structuredClone(startState);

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
  const rand = makeRand(options.seed ?? state.turnCount + state.history.length + 17);

  let best: RolloutDecision | null = null;
  const openingDraw = openingPassGo(state, actorId, legalActions);
  let openingDrawDecision: RolloutDecision | null = null;

  let candidates = bestPlacements(state, actorId, allowedMoves(state, legalActions));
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
    const first = applyAction(state, legal.action);
    if (first.error) continue;

    const immediate = chooseHeuristicAction(state, actorId, [legal]);
    let total = immediate?.score ?? 0;

    let ran = 0;
    for (; ran < simulations && !outOfTime(); ran += 1) {
      total += rolloutSimulation(first.state, actorId, depth, rand);
    }

    const average = total / (ran + 1);
    const candidate: RolloutDecision = {
      action: legal.action,
      label: legal.label,
      score: average,
      reason: `${simulations} rollout simulations estimated this as strongest expected value.`,
      simulationScore: average,
      simulations,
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
