import { describe, expect, it } from 'vitest';
import { applyAction, createGame, type GameState, type GameVariant } from '../engine';
import { buildLogTurns } from '../ui/table/gameLog';
import { rentResultText } from '../ui/table/rentFlow';

/** Mirrored in apps/ios/DealKit/Tests/DealKitTests/OverpaymentLogTests.swift. */
function billed(amount: number, reason: string, bank: string[], variant: GameVariant = 'classic'): GameState {
  const state = createGame({ seed: 41, variant, players: [{ id: 'p1', name: 'Eric' }, { id: 'p2', name: 'Anna' }] });
  state.turn.phase = 'action';
  state.players[1].bank = bank;
  state.pending = { kind: 'payment', payload: { sourcePlayerId: 'p1', targetPlayerId: 'p2', amount, reason, actionCardId: 'debt_collector#1' } };
  return state;
}

function pay(state: GameState, cards: string[]): GameState {
  const result = applyAction(state, { type: 'pay_request', playerId: 'p2', cards });
  expect(result.error).toBeUndefined();
  return result.state;
}

describe('payment history', () => {
  it('says what was handed over and what was owed when there is no change', () => {
    const { history } = pay(billed(2, 'Debt Collector', ['money_5#1']), ['money_5#1']);
    expect(history.at(-1)?.message).toBe('Anna paid Eric $5 for $2 owed (Debt Collector).');
    expect(buildLogTurns(history, ['Eric', 'Anna'], false, { you: 'Eric' })[0].entries[0].message)
      .toBe('Anna paid you $5 for $2 owed (Debt Collector).');
  });

  it('keeps the rent result readable', () => {
    const { history } = pay(billed(2, 'Rent (railroad)', ['money_5#1']), ['money_5#1']);
    expect(rentResultText(history)).toBe('Anna paid Eric $5 for $2 owed in Railroad rent.');
  });

  it('counts a Shack that travels with its property', () => {
    const state = billed(2, 'Rent (railroad)', [], 'no_mercy');
    state.players[1].properties.railroad = [
      { cardId: 'railroad_1#1', assignedColor: 'railroad', setId: 'railroad:auto-1' },
      { cardId: 'shack#1', assignedColor: 'railroad', setId: 'railroad:auto-1', attachedToCardId: 'railroad_1#1' },
    ];
    const { history, players } = pay(state, ['railroad_1#1']);
    expect(players[0].properties.railroad.map((entry) => entry.cardId)).toContain('shack#1');
    expect(history.at(-1)?.message).toMatch(/^Anna paid Eric \$[3-9]\d* for \$2 owed \(Rent \(railroad\)\)\.$/);
  });

  it('leaves exact and short payments as they were', () => {
    expect(pay(billed(5, 'Debt Collector', ['money_5#1']), ['money_5#1']).history.at(-1)?.message).toBe('Anna paid Eric $5 (Debt Collector).');
    expect(pay(billed(5, 'Debt Collector', ['money_1#1']), ['money_1#1']).history.at(-1)?.message).toBe('Anna paid Eric $1 (Debt Collector).');
  });
});
