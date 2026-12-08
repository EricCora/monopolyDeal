import { describe, expect, it } from 'vitest';
import { applyAction, createGame } from '../engine';
import { winningPlay } from '../ui/table/winningPlay';

function oneSetAway() {
  const game = createGame({
    seed: 41,
    players: [{ id: 'p1', name: 'You' }, { id: 'p2', name: 'Bot', controller: 'bot' }],
  });
  game.turn.phase = 'action';
  game.players[0].properties.brown = [
    { cardId: 'brown_1#1', assignedColor: 'brown' },
    { cardId: 'brown_1#2', assignedColor: 'brown' },
  ];
  game.players[0].properties.dark_blue = [
    { cardId: 'dark_blue_1#1', assignedColor: 'dark_blue' },
    { cardId: 'dark_blue_1#2', assignedColor: 'dark_blue' },
  ];
  return game;
}

describe('winning-play presentation', () => {
  it('lands only the decisive property and celebrates its actual set before results', () => {
    const before = oneSetAway();
    before.players[0].hand = ['green_1#3', 'money_1#private'];
    before.players[0].properties.green = [
      { cardId: 'green_1#1', assignedColor: 'green' },
      { cardId: 'green_1#2', assignedColor: 'green' },
    ];
    const result = applyAction(before, { type: 'play_property', playerId: 'p1', cardId: 'green_1#3', color: 'green' });
    expect(result.error).toBeUndefined();
    const play = winningPlay(before, result.state);
    expect(play).toMatchObject({
      winner: 'You', previousCompleteSets: 2, completeSets: 3, neededSets: 3, caption: 'Green set complete',
      set: { color: 'green', arriving: ['green_1#3'] },
    });
    expect(play?.set?.entries.map(({ cardId }) => cardId)).toEqual(['green_1#1', 'green_1#2', 'green_1#3']);
    expect(play?.winnerSets.map(({ label, isDecisive }) => [label, isDecisive]))
      .toEqual([['Brown', false], ['Green', true], ['Dark Blue', false]]);
    expect(JSON.stringify(play)).not.toContain('money_1#private');
    expect(winningPlay(result.state, result.state)).toBeNull();
    expect(winningPlay({ ...before, createdAt: before.createdAt + 1 }, result.state)).toBeNull();
    expect(winningPlay(before, before)).toBeNull();
  });

  it('animates the stolen set as a group and keeps repeated-color stacks distinct', () => {
    const before = oneSetAway();
    before.players[0].properties.dark_blue = [
      { cardId: 'dark_blue_1#1', assignedColor: 'dark_blue', setId: 'blue-one' },
      { cardId: 'dark_blue_1#2', assignedColor: 'dark_blue', setId: 'blue-one' },
      { cardId: 'dark_blue_1#3', assignedColor: 'dark_blue', setId: 'blue-two' },
      { cardId: 'dark_blue_1#4', assignedColor: 'dark_blue', setId: 'blue-two' },
    ];
    before.players[1].properties.utility = [
      { cardId: 'utility_1#1', assignedColor: 'utility', setId: 'target-utility' },
      { cardId: 'utility_1#2', assignedColor: 'utility', setId: 'target-utility' },
    ];
    before.pending = { kind: 'deal_breaker', payload: { sourcePlayerId: 'p1', targetPlayerId: 'p2', actionCardId: 'deal_breaker#one' } };
    const result = applyAction(before, { type: 'deal_breaker_pick', playerId: 'p1', color: 'utility', setId: 'target-utility' });
    expect(result.error).toBeUndefined();
    const play = winningPlay(before, result.state);
    expect(play).toMatchObject({
      caption: 'Deal Breaker · Utility set stolen', previousCompleteSets: 2, completeSets: 3,
      set: { color: 'utility', arriving: ['utility_1#1', 'utility_1#2'] },
    });
    expect(play?.winnerSets.map(({ label, isDecisive }) => [label, isDecisive]))
      .toEqual([['Brown', false], ['Dark Blue 1', false], ['Dark Blue 2', false], ['Utility', true]]);
  });

  it('does not invent a winning set if the deck is exhausted', () => {
    const before = oneSetAway();
    before.players[0].properties.dark_blue.pop();
    const after = structuredClone(before);
    after.players[0].properties.dark_blue.push({ cardId: 'dark_blue_1#2', assignedColor: 'dark_blue' });
    after.winnerId = 'p1';
    after.turn.phase = 'finished';
    expect(winningPlay(before, after)).toMatchObject({
      caption: 'Match complete', set: null, previousCompleteSets: 1, completeSets: 2, neededSets: 3,
      winnerSets: [{ label: 'Brown', isDecisive: false }, { label: 'Dark Blue', isDecisive: false }],
    });
  });
});
