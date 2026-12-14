// Synthetic positions only. The predictors never receive the deal key, winner, log or next move.
import { chooseHeuristicAction, rankHeuristicActions } from '../../src/ai/heuristic';
import { getDeckDefinitions, type GameVariant } from '../../src/cards/catalog';
import { actionAsRecorded } from '../../src/engine/drawPick';
import {
  applyAction, createGame, getLegalActions, getNextPrompt, getSetCompletionCount,
  type Action, type GameState, type LegalAction,
} from '../../src/engine';
import { randomStream, requireCondition } from './metrics';

export interface Cell { variant: GameVariant; seats: number }
export const grid: Cell[] = (['classic', 'no_mercy'] as const)
  .flatMap(variant => [2, 3, 4, 5].map(seats => ({ variant, seats })));
type Split = 'development' | 'holdout' | 'control' | 'review';
type Policy = 'easy' | 'runnerUp' | 'mixed' | 'symmetric';
type Random = () => number;

export function cellId(cell: Cell) {
  const bucket = grid.findIndex(c => c.variant === cell.variant && c.seats === cell.seats);
  requireCondition(bucket >= 0, 'Invalid cell');
  return bucket;
}

export function opening(cell: Cell, split: Split, index: number, viewer: number): GameState {
  const bucket = cellId(cell);
  requireCondition(Number.isInteger(index) && index >= 0 && index < 10000
    && Number.isInteger(viewer) && viewer >= 0 && viewer < cell.seats, 'Invalid synthetic fixture');
  const block = { development: 0, holdout: 1, control: 2, review: 3 }[split];
  // Disjoint integer ranges followed by a permutation modulo the engine's prime modulus.
  const serial = (block * grid.length + bucket) * 10000 + index + 1;
  const state = createGame({
    variant: cell.variant,
    seed: (serial * 15485863) % 2147483647,
    players: Array.from({ length: cell.seats }, (_, i) => ({
      id: 'seat' + i, name: 'Synthetic' + i, controller: i === viewer ? 'human' : 'bot',
    })),
  });
  state.createdAt = state.updatedAt = 1;
  return state;
}

const hidden = (count: number) => Array<string>(count).fill('__hidden__');

// Only the engine transition may inspect the actual state. Policy choice gets a fresh actor view.
// Keep public event types for the Wild limit and the length for recycling the discard pile.
export function observation(state: GameState, actor: string): GameState {
  requireCondition(state.players.some(p => p.id === actor) && !state.winnerId, 'Expected live synthetic observation');
  let pending = state.pending;
  if (pending?.kind === 'debt_card' && pending.payload.creditorPlayerId !== actor
    && pending.payload.debtorPlayerId !== actor) {
    pending = { kind: 'debt_card', payload: { ...pending.payload, cardId: '__hidden__' } };
  }
  return {
    version: state.version, deckVersion: state.deckVersion, createdAt: 0, updatedAt: 0,
    variant: state.variant, ruleset: state.ruleset, currentPlayerIndex: state.currentPlayerIndex,
    turn: state.turn, turnCount: state.turnCount, pending,
    discardPile: state.discardPile, drawPile: hidden(state.drawPile.length),
    players: state.players.map((p, index) => ({
      id: p.id, name: 'Seat' + index, hand: p.id === actor ? p.hand : hidden(p.hand.length),
      bank: p.bank, properties: p.properties, debts: p.debts, debtsOwed: p.debtsOwed,
      debtChips: p.debtChips, debtChipsHeld: p.debtChipsHeld, debtChipsRemaining: p.debtChipsRemaining,
    })),
    history: state.history.map(event => ({ type: event.type, timestamp: 0, message: '' })),
  };
}

// For the independent forecasting experiment only. Limit roots to main prompts so there are
// no in-transit cards to infer. Do not concatenate or shuffle the true hidden arrays.
export function sampleWorld(view: GameState, actor: string, random: Random): GameState {
  requireCondition(!view.pending && getNextPrompt(view).kind === 'main'
    && getNextPrompt(view).playerId === actor, 'Unsupported rollout root');
  const unseen = new Set(getDeckDefinitions(view.variant).flatMap(def =>
    Array.from({ length: def.quantity }, (_, i) => def.id + '#' + (i + 1))));
  const remove = (card: string) => requireCondition(unseen.delete(card), 'Inconsistent visible inventory');
  view.discardPile.forEach(remove);
  for (const p of view.players) {
    if (p.id === actor) p.hand.forEach(remove);
    p.bank.forEach(remove);
    for (const pile of Object.values(p.properties)) pile.forEach(entry => remove(entry.cardId));
  }
  const pool = [...unseen];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const players = view.players.map(p => p.id === actor ? p : { ...p, hand: pool.splice(0, p.hand.length) });
  requireCondition(pool.length === view.drawPile.length, 'Inconsistent hidden inventory');
  return { ...view, players, drawPile: pool };
}

// A deliberately different opponent for held-out outcomes. Never consults the heuristic scores.
// Among ties, take the first legal option. No free Wild moves in this policy.
function tableFirst(legal: LegalAction[]) {
  const priorities = ['play_property', 'play_action', 'play_to_bank', 'pass_turn'];
  return legal.find(x => x.action.type === 'counter_response' && x.action.useJustSayNo)
    ?? priorities.map(type => legal.find(x => x.action.type === type)).find(Boolean)
    ?? legal[0];
}

export function choose(state: GameState, viewer: number, policy: Policy, random: Random): Action {
  const actor = getNextPrompt(state).playerId;
  const view = observation(state, actor);
  const legal = getLegalActions(view, actor);
  requireCondition(legal.length, 'No legal synthetic move');
  if (legal.length === 1) return legal[0].action;
  if (policy === 'symmetric' || actor !== view.players[viewer].id) {
    if ((policy === 'mixed' || policy === 'symmetric') && random() < 1 / 3) return tableFirst(legal).action;
    if (policy === 'runnerUp' && random() < 1 / 4) {
      const ranked = rankHeuristicActions(view, actor, legal).filter(x => x.action.type !== 'move_wild');
      if (ranked.length > 1) return ranked[1].action;
    }
  }
  const decision = chooseHeuristicAction(view, actor, legal);
  requireCondition(decision, 'Bot returned no action');
  return decision.action;
}

export function advance(state: GameState, action: Action) {
  const next = applyAction(state, action);
  requireCondition(!next.error, 'Synthetic engine rejected a legal action');
  return next.state;
}

export function play(state: GameState, viewer: number, policy: Policy, random: Random, limit: number, log?: Action[]) {
  let steps = 0;
  while (!state.winnerId && steps < limit) {
    const action = choose(state, viewer, policy, random);
    const next = advance(state, action);
    log?.push(actionAsRecorded(state, next, action));
    state = next;
    steps++;
  }
  const outcome = state.winnerId ? state.players.findIndex(p => p.id === state.winnerId) : state.players.length;
  requireCondition(outcome >= 0, 'Unknown winner');
  return { outcome, state, steps };
}

export const horizon = 160;
export const followUp = 640;

export function observationCase(cell: Cell, split: 'development' | 'holdout', index: number) {
  const viewer = index % cell.seats;
  let state = opening(cell, split, index, viewer);
  const actor = state.players[viewer].id;
  const random = randomStream((split === 'development' ? 1000000 : 2000000)
    + (cell.variant === 'classic' ? 0 : 100000) + cell.seats * 10000 + index);
  for (let step = 0; step < 256 && !state.winnerId; step++) {
    const prompt = getNextPrompt(state);
    if (state.turnCount > 2 * cell.seats && prompt.playerId === actor && prompt.kind === 'main') {
      const view = observation(state, actor);
      if (getLegalActions(view, actor).length > 1) {
        const short = play(state, viewer, 'mixed', random, horizon);
        const long = play(short.state, viewer, 'mixed', random, followUp - horizon);
        return { viewer, view, short: short.outcome, long: long.outcome };
      }
    }
    state = advance(state, choose(state, viewer, 'mixed', random));
  }
  return state.winnerId ? 'earlyFinish' : 'noPrompt';
}

export function strength(view: GameState) {
  return view.players.map(p => {
    const count = Object.values(p.properties).reduce((n, pile) => n + pile.length, 0);
    return getSetCompletionCount(p, view.variant) + count / 4;
  });
}
