import { describe, expect, it } from 'vitest';
import { getCardDefinition } from '../cards/catalog';
import { applyAction, createGame, type GameVariant } from '../engine';
import { Knowledge } from '../gameReview/knowledge';
import { actorView, unknownCards } from '../gameReview/visibility';
import { worldSampler } from '../gameReview/worlds';

function opening(seed: number, variant: GameVariant) {
  const state = createGame({ seed, variant, players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] });
  return applyAction(state, { type: 'draw_cards', playerId: 'a' }).state;
}

describe('Conditional hidden deals', () => {
  it.each(['classic', 'no_mercy'] as const)('recovers the %s hypergeometric wild rate across visible hands', variant => {
    let expected = 0;
    let actual = 0;
    const examples = 192;
    const worlds = 24;
    const wild = (id: string) => getCardDefinition(id, variant).kind === 'wild';
    for (let seed = 1; seed <= examples; seed++) {
      const view = actorView(opening(seed, variant), 'a');
      const sample = worldSampler(view, new Knowledge(view, 'a'));
      const pool = unknownCards(view, 'a');
      const wilds = pool.filter(wild).length;
      let noWilds = 1;
      for (let n = 0; n < view.players[1].hand.length; n++) noWilds *= (pool.length - wilds - n) / (pool.length - n);
      expected += 1 - noWilds;
      for (let i = 0; i < worlds; i++) {
        if (sample(i)!.players[1].hand.some(wild)) actual++;
      }
    }
    expect(Math.abs(actual / worlds - expected) / examples).toBeLessThan(0.035);
  });

  it('is identical for the same mask despite hidden permutations, timestamps and identities', () => {
    const state = opening(184, 'classic');
    const changed = structuredClone(state);
    const other = changed.players[1];
    const n = other.hand.length;
    const reversed = [...other.hand, ...changed.drawPile].reverse();
    other.hand = reversed.slice(0, n);
    changed.drawPile = reversed.slice(n);
    changed.players[0].name = 'A wholly different name';
    other.id = 'private-seat-id';
    changed.updatedAt++;
    const first = worldSampler(actorView(state, 'a'), new Knowledge(state, 'a'));
    const second = worldSampler(actorView(changed, 'a'), new Knowledge(changed, 'a'));
    for (let i = 0; i < 24; i++) {
      const left = first(i)!;
      const right = second(i)!;
      expect(right.players[1].hand).toEqual(left.players[1].hand);
      expect(right.drawPile).toEqual(left.drawPile);
      expect(first(i)).toEqual(left);
    }
  });
});
