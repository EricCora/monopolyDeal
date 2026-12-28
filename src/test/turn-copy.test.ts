import { describe, expect, it } from 'vitest';
import { applyAction, createGame, getLegalActions, type GameState, type GameVariant } from '../engine';
import { dockHeadline, headerDiscardText } from '../ui/table/turnCopy';

/** A two player turn holding eight money cards and one spare play. */
function overfull(variant: GameVariant, playsUsed: number): GameState {
  const game = createGame({ players: [{ id: 'p1', name: 'You' }, { id: 'p2', name: 'Ada' }], seed: 11, variant });
  const pool = [...game.players.flatMap((player) => player.hand), ...game.drawPile];
  const hand: string[] = [];
  for (const id of pool) if (id.startsWith('money_') && hand.length < 8) hand.push(id);
  game.players[0].hand = hand;
  game.players[1].hand = [];
  game.drawPile = pool.filter((id) => !hand.includes(id));
  game.turn = { phase: 'action', playsUsed, doubleRentMultiplier: 1, endingTurn: false };
  return game;
}

describe('turn wording', () => {
  it('counts plays and the cards still to discard', () => {
    const base = { playsLeft: 0, toDiscard: 0, endingTurn: false };
    expect(dockHeadline(base)).toBe('No plays left');
    expect(dockHeadline({ ...base, playsLeft: 1 })).toBeNull();
    expect(dockHeadline({ ...base, toDiscard: 2 })).toBe('Discard 2');
    expect(dockHeadline({ ...base, toDiscard: 2, endingTurn: true })).toBe('Discard 2 more');
    expect(headerDiscardText({ toDiscard: 1, endingTurn: true }, true)).toBe('Discard 1 to end turn');
    expect(headerDiscardText({ toDiscard: 2, endingTurn: false }, true)).toBe('Discard 2, then End Turn');
    expect(headerDiscardText({ toDiscard: 2, endingTurn: false }, false)).toBe('Discard 2 cards, then end your turn.');
    expect(headerDiscardText({ toDiscard: 1, endingTurn: true }, false)).toBe('Discard 1 card to end your turn.');
  });

  it.each(['classic', 'no_mercy'] as const)('matches when the %s engine ends the turn after the last discard', (variant) => {
    const discard = (state: GameState) => {
      const action = getLegalActions(state, 'p1').find((legal) => legal.action.type === 'discard_card')!.action;
      return applyAction(state, action).state;
    };
    // End Turn was pressed, so the last discard finishes the turn.
    const passed = applyAction(overfull(variant, 1), { type: 'pass_turn', playerId: 'p1' }).state;
    expect(passed.turn.endingTurn).toBe(true);
    expect(discard(passed).currentPlayerIndex).toBe(1);
    // Spent plays force the discard, but the turn still waits for End Turn.
    const spent = discard(overfull(variant, 3));
    expect(spent.currentPlayerIndex).toBe(0);
    expect(getLegalActions(spent, 'p1').some((legal) => legal.action.type === 'pass_turn')).toBe(true);
  });
});
