import { describe, expect, it } from 'vitest';
import { applyAction, createGame, type Action } from '../engine';
import { advance } from '../gameReview/advance';

function refill() {
  const state = createGame({ seed: 553, players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] });
  state.discardPile = state.drawPile.splice(0, state.drawPile.length - 1);
  return state;
}

describe('Recycling does not turn a replay seed into a forecast oracle', () => {
  it('preserves the unrecycled prefix and every physical card, then samples different fresh orders', () => {
    const state = refill();
    const before = structuredClone(state);
    const action: Action = { type: 'draw_cards', playerId: 'a' };
    const seen = new Set<string>();
    for (let world = 0; world < 64; world++) {
      const first = advance(state, action, 0, world)!.state;
      const second = advance(state, action, 17, world)!.state;
      expect(first).toEqual(second);
      const drawn = first.players[0].hand.slice(-2);
      expect(drawn[0]).toBe(state.drawPile[0]);
      expect([drawn[1], ...first.drawPile].sort()).toEqual([...state.discardPile].sort());
      seen.add(drawn[1]);
    }
    expect(seen.size).toBeGreaterThan(24);
    expect(state).toEqual(before);
    // Recorded replay playback itself must reproduce the original reducer.
    const actual = applyAction(state, action).state;
    expect(advance(state, action, 0)!.state.drawPile).toEqual(actual.drawPile);
  });

  it('allows the newly discarded Pass Go back into the draw and never moves a held card', () => {
    const state = refill();
    state.turn.phase = 'action';
    state.players[0].hand = ['pass_go#1', 'money_5#1'];
    state.drawPile = [];
    state.discardPile = ['money_3#1', 'hotel#1', 'brown_1#1'];
    const action: Action = { type: 'play_action', playerId: 'a', cardId: 'pass_go#1' };
    let redraw = 0;
    for (let world = 0; world < 48; world++) {
      const next = advance(state, action, 7, world)!;
      expect(next.drawn).toBe(2);
      const [held, ...drawn] = next.state.players[0].hand;
      expect(held).toBe('money_5#1');
      expect([...drawn, ...next.state.drawPile].sort()).toEqual([...state.discardPile, action.cardId].sort());
      if (drawn.includes(action.cardId)) redraw++;
    }
    expect(redraw).toBeGreaterThan(10);
    expect(redraw).toBeLessThan(38);
  });
});
