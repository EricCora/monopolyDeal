import { describe, expect, it } from 'vitest';
import { applyAction, createGame } from '../engine';
import { resolveCardFeedback } from '../ui/table/cardFeedback';

function match() {
  const game = createGame({
    seed: 41,
    players: [{ id: 'p1', name: 'You' }, { id: 'p2', name: 'Blair', controller: 'bot' }],
  });
  game.turn.phase = 'action';
  game.players[0].hand = ['money_1#private', 'green_1#3'];
  game.players[0].properties.dark_blue = [
    { cardId: 'dark_blue_1#1', assignedColor: 'dark_blue' },
    { cardId: 'dark_blue_1#2', assignedColor: 'dark_blue' },
  ];
  game.players[0].properties.green = [
    { cardId: 'green_1#1', assignedColor: 'green' },
    { cardId: 'green_1#2', assignedColor: 'green' },
  ];
  return game;
}

describe('polished card feedback', () => {
  it('does not celebrate ordinary banking, but names the set that was completed', () => {
    const before = match();
    const banked = applyAction(before, { type: 'play_to_bank', playerId: 'p1', cardId: 'money_1#private' });
    expect(banked.error).toBeUndefined();
    expect(resolveCardFeedback(before, banked.state)).toBeNull();
    const played = applyAction(banked.state, { type: 'play_property', playerId: 'p1', cardId: 'green_1#3', color: 'green' });
    expect(played.error).toBeUndefined();
    expect(resolveCardFeedback(banked.state, played.state)).toMatchObject({
      title: 'Green set complete', route: 'You', amount: '2 of 3 sets', kind: 'complete',
    });
    expect(resolveCardFeedback(played.state, played.state)).toBeNull();
    expect(resolveCardFeedback(played.state, banked.state)).toBeNull();
    expect(resolveCardFeedback({ ...banked.state, createdAt: 0 }, played.state)).toBeNull();
  });

  it('tracks a completed Deal Breaker from the previous owner to the new owner', () => {
    const before = match();
    before.pending = { kind: 'deal_breaker', payload: { sourcePlayerId: 'p1', targetPlayerId: 'p2', actionCardId: 'deal_breaker#one' } };
    before.players[1].properties.utility = [
      { cardId: 'utility_1#1', assignedColor: 'utility', setId: 'blair-utility' },
      { cardId: 'utility_1#2', assignedColor: 'utility', setId: 'blair-utility' },
    ];
    const played = applyAction(before, { type: 'deal_breaker_pick', playerId: 'p1', color: 'utility', setId: 'blair-utility' });
    expect(played.error).toBeUndefined();
    const cue = resolveCardFeedback(before, played.state);
    expect(cue).toMatchObject({
      kind: 'transfer', title: 'Utility set stolen', route: 'Blair → You', ownerId: 'p1', fromId: 'p2',
    });
    expect(JSON.stringify(cue)).not.toContain('#private');
    const unchanged = structuredClone(played.state);
    unchanged.players = before.players;
    expect(resolveCardFeedback(before, unchanged)).toBeNull();
  });

  it('leaves the winning move to the dedicated winning-play reveal', () => {
    const before = match();
    before.players[0].properties.brown = [
      { cardId: 'brown_1#1', assignedColor: 'brown' },
      { cardId: 'brown_1#2', assignedColor: 'brown' },
    ];
    const played = applyAction(before, { type: 'play_property', playerId: 'p1', cardId: 'green_1#3', color: 'green' });
    expect(played.error).toBeUndefined();
    expect(played.state.winnerId).toBe('p1');
    expect(resolveCardFeedback(before, played.state)).toBeNull();
  });
});
