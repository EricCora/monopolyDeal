// Cross-prompt audit for repeated catalog-rank bias. For seven visible cards
// and no other restriction, the first opponent's five-card hand is an exact
// hypergeometric sample from the unseen pool, conditional on that opening.
import { getDeckDefinitions, type GameVariant } from '../../src/cards/catalog';
import { shuffle } from '../../src/engine';
import { Knowledge } from '../../src/gameReview/knowledge';
import { actorView } from '../../src/gameReview/visibility';
import { worldSampler } from '../../src/gameReview/worlds';
import { randomStream, requireCondition } from './metrics';
import { advance, opening } from './synthetic';

export function allocation(variant: GameVariant, prompts = 500, worlds = 24) {
  const base = opening({ variant, seats: 2 }, 'control', 4000, 0);
  const actor = base.players[0].id;
  const view = actorView(advance(base, { type: 'draw_cards', playerId: actor }), actor);
  const category = new Map<string, string>();
  for (const def of getDeckDefinitions(variant)) {
    for (let j = 1; j <= def.quantity; j++) category.set(def.id + '#' + j, def.actionKind ?? def.kind);
  }
  const random = randomStream(178);
  const results = [...new Set(category.values())].map(kind => ({ kind, exact: 0, estimated: 0 }));
  for (let i = 0; i < prompts; i++) {
    const held = shuffle([...category.keys()], random).slice(0, 7);
    view.players[0].hand = held;
    const unseen = [...category.keys()].filter(id => !held.includes(id));
    const sample = worldSampler(view, new Knowledge(view, actor));
    const hands = Array.from({ length: worlds }, (_, j) => {
      const result = sample(j);
      requireCondition(result?.players[1].hand.length === 5, 'Missing unconstrained hand');
      return new Set(result.players[1].hand.map(id => category.get(id)));
    });
    for (const row of results) {
      const copies = unseen.filter(id => category.get(id) === row.kind).length;
      let miss = 1;
      for (let j = 0; j < 5; j++) miss *= 1 - copies / (unseen.length - j);
      row.exact += (1 - miss) / prompts;
      row.estimated += hands.filter(hand => hand.has(row.kind)).length / (prompts * worlds);
    }
  }
  const maxError = Math.max(...results.map(row => Math.abs(row.exact - row.estimated)));
  return { variant, prompts, worlds, results, maxError };
}
