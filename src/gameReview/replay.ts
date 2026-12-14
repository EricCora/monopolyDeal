import {
  DEFAULT_RULESET, PROPERTY_COLORS, getNextPrompt, initialProperties, ruleset,
  type Action, type GameState, type LegalAction, type PlayerState,
} from '../engine';
import { advance } from './advance';
import { actionKey, distinctChoices, legalChoices, withoutDraw } from './choices';
import { Knowledge } from './knowledge';
import type { ReviewDecision, ReviewRequest } from './types';
import { actorView, catalogIds } from './visibility';
import { worldSampler, type WorldSampler } from './worlds';

const gameFields = new Set<keyof GameState>([
  'version', 'createdAt', 'updatedAt', 'deckVersion', 'variant', 'ruleset', 'players', 'drawPile', 'discardPile',
  'currentPlayerIndex', 'turn', 'pending', 'history', 'statsActions', 'winnerId', 'turnCount',
]);
const playerFields = new Set<keyof PlayerState>([
  'id', 'name', 'controller', 'botDifficulty', 'hand', 'bank', 'properties',
  'debts', 'debtsOwed', 'debtChipsRemaining', 'debtChipsHeld', 'debtChips',
]);

function inRange(n: number, max: number): boolean {
  return Number.isSafeInteger(n) && n >= 1 && n <= max;
}

/** Only intact recordings from the local single-human replay path can enter the model. */
function opening({ log, source, index }: ReviewRequest) {
  const { initial, actions } = log;
  const { players, turn, variant } = initial;
  if (source.surface !== 'local' || !['practice', 'hot_seat'].includes(source.mode) || source.roomCode != null
    || !source.winnerId || typeof source.id !== 'string' || !source.id || ('id' in log && log.id !== source.id)
    || !Number.isFinite(source.endedAt) || source.endedAt < source.startedAt
    || ('endedAt' in log && log.endedAt !== source.endedAt) || ('turnBased' in log && log.turnBased)
    || ('mode' in log && log.mode != null && log.mode !== source.mode)
    || !Array.isArray(actions) || !inRange(actions.length, 1024)
    || (index !== undefined && (!Number.isSafeInteger(index) || index < 0 || index > actions.length))
    || initial.version !== 1 || initial.deckVersion !== 'v1' || (variant !== 'classic' && variant !== 'no_mercy')
    || source.variant !== variant || !Number.isFinite(initial.createdAt) || source.startedAt !== initial.createdAt
    || !Array.isArray(players) || players.length < 2 || players.length > 5 || !Array.isArray(source.players)
    || source.players.length !== players.length
    || new Set(players.map(p => p.id)).size !== players.length || initial.currentPlayerIndex !== 0
    || initial.turnCount !== 1 || turn.phase !== 'draw' || turn.playsUsed !== 0 || turn.doubleRentMultiplier !== 1
    || turn.endingTurn || initial.pending != null || initial.winnerId != null
    || !Array.isArray(initial.history) || initial.history.length || !Array.isArray(initial.discardPile) || initial.discardPile.length
    || Object.keys(initial).some(key => !gameFields.has(key as keyof GameState))) return;
  const human = players.find(p => p.controller === 'human');
  if (!human || source.viewerWon !== (source.winnerId === human.id)) return;
  const rules = ruleset(initial);
  if (!inRange(rules.winCompleteSets, 5) || !inRange(rules.maxHandAtEndTurn, 12) || !inRange(rules.maxPlaysPerTurn, 6)
    || (initial.ruleset && Object.keys(initial.ruleset).some(k => !Object.hasOwn(DEFAULT_RULESET, k)))) return;
  const deck = new Set(catalogIds(variant));
  for (const [i, player] of players.entries()) {
    if (!player.id || typeof player.id !== 'string' || player.id.length > 128
      || typeof player.name !== 'string' || player.name !== source.players[i]
      || (player !== human && player.controller !== 'bot')
      || (player.botDifficulty != null && player.botDifficulty !== 'easy' && player.botDifficulty !== 'hard')
      || Object.keys(player).some(k => !playerFields.has(k as keyof PlayerState))
      || !Array.isArray(player.bank) || player.bank.length || !Array.isArray(player.hand) || player.hand.length !== 5
      || !player.hand.every(id => deck.delete(id)) || Object.keys(player.properties).length !== PROPERTY_COLORS.length
      || PROPERTY_COLORS.some(color => !Array.isArray(player.properties[color]) || player.properties[color].length)
      || player.debts?.length || player.debtsOwed?.length || player.debtChips?.length || player.debtChipsHeld?.length
      || (player.debtChipsRemaining != null && player.debtChipsRemaining !== 3)) return;
  }
  if (!Array.isArray(initial.drawPile) || initial.drawPile.length !== deck.size || !initial.drawPile.every(id => deck.delete(id))) return;
  const state: GameState = {
    version: 1, deckVersion: 'v1', variant, createdAt: 0, updatedAt: 0,
    ruleset: { winCompleteSets: rules.winCompleteSets, maxPlaysPerTurn: rules.maxPlaysPerTurn, maxHandAtEndTurn: rules.maxHandAtEndTurn },
    players: players.map((p, i) => ({
      id: p.id, name: 'Seat ' + (i + 1), controller: p.controller, botDifficulty: p.botDifficulty ?? 'easy',
      hand: [...p.hand], bank: [], properties: initialProperties(),
      ...(variant === 'no_mercy' ? { debts: [], debtsOwed: [], debtChips: [], debtChipsHeld: [], debtChipsRemaining: 3 } : {}),
    })),
    drawPile: [...initial.drawPile], discardPile: [], currentPlayerIndex: 0, turnCount: 1,
    turn: { phase: 'draw', playsUsed: 0, doubleRentMultiplier: 1 }, history: [], pending: null,
  };
  return { state, viewer: human.id };
}

export interface Prompt {
  viewer: string;
  view: GameState;
  eventCount: number;
  sample: WorldSampler;
  /** If nonempty, the first choice is the move as played, without a recorded draw. */
  choices: LegalAction[];
  /** Before presentation-only deduplication; do not reward a partial comparison as exhaustive. */
  totalLegal: number;
}

function approvedMove(action: Action, legal: LegalAction[]): boolean {
  // People can select any legal payment even when it is absent from the engine's capped suggestions.
  if (action.type === 'pay_request') return Array.isArray(action.cards) && action.cards.length <= 115
    && new Set(action.cards).size === action.cards.length && Object.keys(action).every(k => ['type', 'cards', 'playerId'].includes(k));
  const key = actionKey(action);
  return legal.some(item => actionKey(item.action) === key);
}

/**
 * Replay just once, retaining only the requested masked prompt. The suffix
 * verifies a finished recording but never enters its prediction. Fail closed
 * before returning even a single decision from an incomplete log.
 */
export function inspectReplay(request: ReviewRequest) {
  const start = opening(request);
  if (!start) return;
  const { log, source, index } = request;
  const { viewer } = start;
  const knowledge = new Knowledge(start.state, viewer);
  const decisions: ReviewDecision[] = [];
  let prompt: Prompt | undefined;
  let state = start.state;
  let view = actorView(state, viewer);
  let eventCount = 0;
  for (const [i, recorded] of log.actions.entries()) {
    if (state.winnerId) return;
    const turn = getNextPrompt(state);
    if (recorded.playerId !== turn.playerId) return;
    const actor = turn.playerId === viewer ? view : actorView(state, turn.playerId);
    const legal = legalChoices(actor, turn.playerId);
    const played = withoutDraw(recorded);
    if (!approvedMove(played, legal)) return;
    const choices = turn.playerId === viewer && knowledge.supported && (index === undefined || index === i)
      ? distinctChoices(view, played, legal) : [];
    if (i === index && knowledge.supported) {
      try {
        prompt = { viewer, view, eventCount, sample: worldSampler(view, knowledge), choices, totalLegal: legal.length };
      } catch {
        // A private debt card or an unsupported allocation has no position estimate.
        prompt = undefined;
      }
    }
    if (choices.length) {
      decisions.push({ index: i, turn: state.turnCount, kind: turn.kind, played: choices[0].label, choices: choices.length });
    }
    const next = advance(state, recorded, eventCount);
    if (!next) return;
    state = next.state;
    eventCount = next.eventCount;
    const after = actorView(state, viewer);
    if (index === undefined || i < index) knowledge.observe(view, after, played, next.drawn);
    view = after;
  }
  if (!state.winnerId || state.winnerId !== source.winnerId || state.turn.phase !== 'finished'
    || state.turnCount !== source.turnCount) return;
  const terminal = index === log.actions.length ? state.winnerId === viewer : undefined;
  return { decisions, prompt, terminal };
}
