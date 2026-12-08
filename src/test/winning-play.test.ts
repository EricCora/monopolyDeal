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
      winner: 'You', completeSets: 3, neededSets: 3, caption: 'Green set complete',
      set: { color: 'green', arriving: ['green_1#3'] },
    });
    expect(play?.set?.entries.map(({ cardId }) => cardId)).toEqual(['green_1#1', 'green_1#2', 'green_1#3']);
    expect(JSON.stringify(play)).not.toContain('money_1#private');
    expect(winningPlay(result.state, result.state)).toBeNull();
    expect(winningPlay({ ...before, createdAt: before.createdAt + 1 }, result.state)).toBeNull();
    expect(winningPlay(before, before)).toBeNull();
  });

  it('animates a stolen set as a group rather than just the action card', () => {
    const before = oneSetAway();
    before.players[1].properties.utility = [
      { cardId: 'utility_1#1', assignedColor: 'utility', setId: 'target-utility' },
      { cardId: 'utility_1#2', assignedColor: 'utility', setId: 'target-utility' },
    ];
    before.pending = { kind: 'deal_breaker', payload: { sourcePlayerId: 'p1', targetPlayerId: 'p2', actionCardId: 'deal_breaker#one' } };
    const result = applyAction(before, { type: 'deal_breaker_pick', playerId: 'p1', color: 'utility', setId: 'target-utility' });
    expect(result.error).toBeUndefined();
    expect(winningPlay(before, result.state)).toMatchObject({
      caption: 'Deal Breaker · Utility set stolen',
      set: { color: 'utility', arriving: ['utility_1#1', 'utility_1#2'] },
    });
  });

  it('does not invent a winning set if the deck is exhausted', () => {
    const before = oneSetAway();
    const after = structuredClone(before);
    after.winnerId = 'p1';
    after.turn.phase = 'finished';
    expect(winningPlay(before, after)).toMatchObject({
      caption: 'Match complete', set: null, completeSets: 2, neededSets: 3,
    });
  });
});
