import { getCardDisplayName, getDeckDefinitions } from '../cards/catalog';
import { getLegalActions, getNextPrompt, isGameOver, type Action, type GameState, type TurnPrompt } from '../engine';
import type { GameReplayLog } from '../persistence/replays';
import type { MatchRecordV1 } from '../stats/types';

/** Positions point to the start of a real prompt, before the recorded action. */
export interface PracticeDecision {
  index: number;
  turn: number;
  kind: TurnPrompt['kind'];
  title: string;
  detail: string;
  doubleRent?: boolean;
}

export function practiceLabel(choice: PracticeDecision): string {
  return `Turn ${choice.turn} · ${choice.title}`;
}

export function suggestedDecision(choices: PracticeDecision[], pausedAt?: number): PracticeDecision | undefined {
  const latest = choices.slice().reverse();
  return choices.find((choice) => choice.index === pausedAt)
    ?? latest.find((choice) => choice.doubleRent)
    ?? latest.find((choice) => choice.kind === 'payment' || choice.kind === 'response')
    ?? latest.find((choice) => choice.kind === 'main')
    ?? latest[0];
}

function openingMatches(initial: GameState, source: MatchRecordV1): boolean {
  if (initial.version !== 1 || initial.deckVersion !== 'v1'
    || (initial.variant !== 'classic' && initial.variant !== 'no_mercy')
    || initial.turnCount !== 1 || initial.currentPlayerIndex !== 0 || initial.pending || initial.winnerId
    || initial.turn.phase !== 'draw' || initial.turn.playsUsed !== 0 || initial.turn.doubleRentMultiplier !== 1
    || initial.discardPile.length || initial.players.length < 2 || initial.players.length > 5
    || new Set(initial.players.map((player) => player.id)).size !== initial.players.length
    || source.startedAt !== initial.createdAt || source.variant !== initial.variant
    || source.players.length !== initial.players.length || initial.players.some((player, i) => (
      !player.id || source.players[i] !== player.name || player.hand.length !== 5 || player.bank.length > 0
      || Object.values(player.properties).some((lane) => lane.length !== 0)
    ))) return false;
  // Missing or hidden cards in the *unused* part of the deck still make a fork unsafe.
  const expected = new Set(getDeckDefinitions(initial.variant).flatMap((card) => (
    Array.from({ length: card.quantity }, (_, i) => `${card.id}#${i + 1}`)
  )));
  const dealt = [...initial.players.flatMap((player) => player.hand), ...initial.drawPile];
  return expected.size === dealt.length && dealt.every((id) => expected.delete(id));
}

function describeDecision(game: GameState, action: Action, kind: TurnPrompt['kind'], index: number): PracticeDecision {
  const base = { index, turn: game.turnCount, kind };
  const name = 'cardId' in action && action.cardId ? getCardDisplayName(action.cardId, game.variant) : 'a card';
  if (kind === 'draw') return { ...base, title: 'Start of turn', detail: 'Pick up before the draw, with the same deck order.' };
  if (kind === 'payment' && game.pending?.kind === 'payment' && action.type === 'pay_request') {
    const request = game.pending.payload;
    const doubleRent = (request.rentMultiplier ?? (request.reason.startsWith('Double Rent (') ? 2 : 1)) > 1;
    const bank = game.players.find((player) => player.id === action.playerId)?.bank ?? [];
    const paid = action.cards.slice(0, 2).map((id) => getCardDisplayName(id, game.variant) + (bank.includes(id) ? ' (bank)' : ''));
    const extra = action.cards.length > 2 ? ` + ${action.cards.length - 2} more` : '';
    return { ...base, doubleRent, title: `${doubleRent ? 'Double Rent' : 'Payment'} · $${request.amount}`, detail: `You paid with ${paid.join(' + ')}${extra}.` };
  }
  if (kind === 'response' && action.type === 'counter_response') {
    return { ...base, title: 'Just Say No', detail: action.useJustSayNo ? 'You blocked the action.' : 'You let the action through.' };
  }
  if (kind === 'debt') return { ...base, title: 'Repay debt', detail: 'Choose which card to repay.' };
  if (kind === 'selection') return { ...base, title: 'Choose a target', detail: 'Change your selection before it resolves.' };
  if (kind === 'discard') return { ...base, title: `Discard · ${name}`, detail: 'Choose which cards to keep.' };
  const title = action.type === 'play_to_bank' ? `Bank · ${name}` : action.type === 'play_property' ? `Place · ${name}`
    : action.type === 'move_wild' ? 'Move a wild' : action.type === 'pass_turn' ? 'End turn' : name;
  return { ...base, title, detail: 'Choose a different play from your original hand.' };
}

export function practiceDecisions(log: GameReplayLog, positions: GameState[], source?: MatchRecordV1): PracticeDecision[] {
  const last = positions.at(-1);
  if (!source || source.surface !== 'local' || (source.mode !== 'practice' && source.mode !== 'hot_seat')
    || source.roomCode != null || !source.winnerId || !last || positions.length !== log.actions.length + 1
    || last.turnCount !== source.turnCount || last.winnerId !== source.winnerId || !isGameOver(last).done) return [];
  try {
    const human = log.initial.players.find((player) => player.controller === 'human');
    if (!human || log.initial.players.some((player) => player.id !== human.id && player.controller !== 'bot')
      || source.viewerWon !== (source.winnerId === human.id) || !openingMatches(log.initial, source)) return [];
    const choices: PracticeDecision[] = [];
    for (const [index, action] of log.actions.entries()) {
      if (action.playerId !== human.id) continue;
      const game = positions[index];
      const prompt = getNextPrompt(game);
      if (prompt.playerId !== human.id || isGameOver(game).done) return [];
      // Offer turn starts, not mandatory acknowledgements or forced passes.
      if (prompt.kind !== 'draw' && getLegalActions(game, human.id).length < 2) continue;
      choices.push(describeDecision(game, action, prompt.kind, index));
    }
    return choices;
  } catch {
    return [];
  }
}
