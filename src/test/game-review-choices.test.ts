import { describe, expect, it } from 'vitest';
import { createGame, getLegalActions, type Action, type GameState } from '../engine';
import { describeChoice, distinctChoices } from '../gameReview/choices';

function board(): GameState {
  return createGame({ seed: 23, players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] });
}

describe('Display-safe review choices', () => {
  it('keeps multiple same-color Deal Breaker targets distinct without exposing set keys', () => {
    const view = board();
    view.turn.phase = 'action';
    view.players[1].properties.brown = [
      { cardId: 'brown_1#1', assignedColor: 'brown', setId: 'secret-one' },
      { cardId: 'wild_brown_light_blue#1', assignedColor: 'brown', setId: 'secret-one' },
      { cardId: 'brown_1#2', assignedColor: 'brown', setId: 'secret-two' },
      { cardId: 'wild_all#1', assignedColor: 'brown', setId: 'secret-two' },
    ];
    view.pending = {
      kind: 'deal_breaker', payload: { sourcePlayerId: 'a', targetPlayerId: 'b', actionCardId: 'deal_breaker#1' },
    };
    const legal = getLegalActions(view, 'a');
    expect(legal).toHaveLength(2);
    const choices = distinctChoices(view, legal[0].action, legal);
    expect(choices.map(c => c.label)).toEqual(['Take Brown set 1', 'Take Brown set 2']);
  });

  it('abbreviates large payments only after distinct payment sets have been identified', () => {
    const view = board();
    const player = view.players[0];
    const prefix = Array.from({ length: 10 }, (_, i) => 'pass_go#' + (i + 1));
    player.bank = [...prefix, 'hotel#1', 'money_4#1', 'debt_collector#1'];
    const first: Action = { type: 'pay_request', playerId: 'a', cards: [...prefix, 'hotel#1', 'money_4#1'] };
    const second: Action = { ...first, cards: [...prefix, 'debt_collector#1', 'money_4#1'] };
    const choices = distinctChoices(view, first, [first, second].map(action => ({ action, label: 'not for display' })));
    expect(choices).toHaveLength(2);
    expect(new Set(choices.map(c => c.label)).size).toBe(2);
    for (const { label } of choices) {
      expect(label).toContain('+ 10 more');
      expect(label.length).toBeLessThanOrEqual(192);
      expect(label).not.toMatch(/#|not for display/);
    }
    expect(describeChoice(view, first, false)).toContain('Hotel (bank)');
  });

  it('never calls a forced pass or identical physical copies a choice', () => {
    const view = board();
    const a: Action = { type: 'play_to_bank', playerId: 'a', cardId: 'pass_go#1' };
    const b = { ...a, cardId: 'pass_go#2' };
    expect(distinctChoices(view, a, [a, b].map(action => ({ action, label: 'Bank' })))).toEqual([]);
    const forced: Action = { type: 'pass_turn', playerId: 'b' };
    expect(distinctChoices(view, forced, [{ action: forced, label: 'End turn' }])).toEqual([]);
  });
});
