import { isGameOver } from './game';
import type { Action, GameState } from './types';

type ReversibleActionType = 'draw_cards' | 'play_to_bank' | 'play_property' | 'play_action' | 'move_wild' | 'repay_debt';

/** Free moves like Wild swaps snapshot the whole game, so a turn's undo history needs a ceiling. */
const MAX_TURN_SNAPSHOTS = 32;

/**
 * True when an action other than the turn's forced draw changed the deck. Those
 * cards are now known, so undoing the action would be a free peek. This compares
 * contents because a reshuffle during the draw can leave the count unchanged.
 */
export function actionRevealedDeckCards(before: GameState, after: GameState, actionType: string): boolean {
  if (actionType === 'draw_cards') return false;
  return after.drawPile.length !== before.drawPile.length
    || after.drawPile.some((cardId, index) => cardId !== before.drawPile[index]);
}

/** Drops the oldest step past the cap, but keeps the first entry, which Reset Turn restores. */
export function appendTurnSnapshot<T>(snapshots: T[], snapshot: T): T[] {
  const next = [...snapshots, snapshot];
  if (next.length > MAX_TURN_SNAPSHOTS) next.splice(1, 1);
  return next;
}

/** The moves a turn's player can take back. */
export function isReversibleActionType(actionType: Action['type']): actionType is ReversibleActionType {
  return actionType === 'draw_cards'
    || actionType === 'play_to_bank'
    || actionType === 'play_property'
    || actionType === 'play_action'
    || actionType === 'move_wild'
    || actionType === 'repay_debt';
}

/** False once the turn has moved on, so its undo history has to go. */
export function shouldRetainTurnSnapshots(nextState: GameState, nextPromptPlayerId: string): boolean {
  if (isGameOver(nextState).done) return false;
  if (nextState.turn.phase !== 'action' && !(nextState.variant === 'no_mercy' && nextState.turn.phase === 'debt')) return false;
  if (nextState.players[nextState.currentPlayerIndex]?.id !== nextPromptPlayerId) return false;
  if (!nextState.pending) return true;
  return nextState.pending.kind === 'rent'
    || nextState.pending.kind === 'sly_deal'
    || nextState.pending.kind === 'forced_deal'
    || nextState.pending.kind === 'deal_breaker'
    || nextState.pending.kind === 'debt_card'
    || nextState.pending.kind === 'no_mercy';
}
