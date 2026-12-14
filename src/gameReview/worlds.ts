import { shuffle, type GameState } from '../engine';
import { ACTION, ANY, MONEY, PROPERTY, category, type Knowledge } from './knowledge';
import { mix, stream } from './random';
import { unknownCards } from './visibility';

interface Assignment {
  seat: number;
  allowed: number;
}

interface Pool {
  cards: string[];
  slots: Assignment[];
}

const categories = [PROPERTY, MONEY, ACTION];

/**
 * For constrained slots, weight each category by the number of physical
 * assignments to all later constrained slots. Greedily drawing a compatible
 * card can bias the distribution when two masks overlap. Unrestricted slots
 * and the remaining deck then take a uniform permutation of the remainder.
 */
function allocator(pool: Pool, variant: 'classic' | 'no_mercy') {
  const constrained = pool.slots.filter(s => s.allowed !== ANY);
  const free = pool.slots.filter(s => s.allowed === ANY);
  const grouped = categories.map(kind => pool.cards.filter(id => category(id, variant) === kind));
  const cache = new Map<number, number>();
  function ways(i: number, counts: number[]): number {
    if (i === constrained.length) return 1;
    const key = counts.reduce((n, c) => n * 128 + c, i);
    const cached = cache.get(key);
    if (cached !== undefined) return cached;
    let total = 0;
    for (let k = 0; k < categories.length; k++) {
      if (counts[k] === 0 || !(constrained[i].allowed & categories[k])) continue;
      const copies = counts[k]--;
      total += copies * ways(i + 1, counts);
      counts[k]++;
    }
    cache.set(key, total);
    return total;
  }
  if (!ways(0, grouped.map(group => group.length))) throw new Error('No compatible allocations');

  return (hands: string[][], random: () => number): string[] => {
    let cards: string[];
    if (constrained.length) {
      const piles = grouped.map(group => shuffle(group, random));
      const counts = piles.map(group => group.length);
      for (const [i, slot] of constrained.entries()) {
        let target = random() * ways(i, counts);
        let picked = false;
        for (let k = 0; k < categories.length; k++) {
          if (counts[k] === 0 || !(slot.allowed & categories[k])) continue;
          const copies = counts[k]--;
          target -= copies * ways(i + 1, counts);
          if (target < 0) {
            hands[slot.seat].push(piles[k].pop()!);
            picked = true;
            break;
          }
          counts[k]++;
        }
        if (!picked) throw new Error('Allocation failed');
      }
      cards = shuffle(piles.flat(), random);
    } else {
      cards = shuffle(pool.cards, random);
    }
    for (const slot of free) hands[slot.seat].push(cards.pop()!);
    return cards;
  };
}

/**
 * Domain-separate the deterministic samples across different visible deals.
 * Reusing the same shuffle permutations for adjacent catalog subsets biases
 * entire categories over many openings at a small per-prompt sample size.
 * Hash only public counters and the catalog-ordered multiset complement of
 * known cards. Never names, seat IDs, physical copy numbers, actual hidden
 * allocations, replay outcomes, candidate actions, options or timestamps.
 */
export function visibleDomain(view: GameState, viewer: string, unseen = unknownCards(view, viewer)): number {
  let key = view.variant === 'no_mercy' ? 2 : 1;
  for (const n of [view.turnCount, view.turn.playsUsed, view.drawPile.length, ...view.players.map(p => p.hand.length)]) {
    key = mix(key ^ n);
  }
  for (const id of unseen) {
    for (let i = 0; i < id.length && id[i] !== '#'; i++) key = Math.imul(key ^ id.charCodeAt(i), 0x01000193);
    key = Math.imul(key ^ 255, 0x01000193);
  }
  return mix(key);
}

export type WorldSampler = (world: number) => GameState | undefined;

/** Compile once per prompt. Both alternatives and both policies receive the same synthetic deal. */
export function worldSampler(view: GameState, knowledge: Knowledge): WorldSampler {
  if (!knowledge.supported) throw new Error('Unsupported prior information');
  const complement = unknownCards(view, knowledge.viewer);
  const domain = visibleDomain(view, knowledge.viewer, complement);
  const unseen = new Set(complement);
  const pools: Pool[] = Array.from({ length: knowledge.pool + 1 }, () => ({ cards: [], slots: [] }));
  const known = view.players.map((): string[] => []);
  const rents = view.players.map(player => knowledge.rents.get(player.id)?.map(set => new Set(set)) ?? []);
  for (const [seat, player] of view.players.entries()) {
    if (player.id === knowledge.viewer) continue;
    const slots = knowledge.hands.get(player.id);
    if (slots?.length !== player.hand.length) throw new Error('Inconsistent hidden hand');
    for (const slot of slots) {
      if (slot.known) {
        if (!unseen.delete(slot.known) || !(category(slot.known, knowledge.variant) & slot.allowed)) {
          throw new Error('Inconsistent known card');
        }
        known[seat].push(slot.known);
      } else pools[slot.pool].slots.push({ seat, allowed: slot.allowed });
    }
  }
  for (const id of unseen) pools[knowledge.recycled.get(id) ?? 0].cards.push(id);
  const allocate = pools.map((pool, i) => {
    const remaining = i === knowledge.pool ? view.drawPile.length : 0;
    if (pool.cards.length !== remaining + pool.slots.length) throw new Error('Inconsistent draw pool');
    return allocator(pool, knowledge.variant);
  });

  return world => {
    const random = stream(world, domain);
    // Classic Double Rent has a disjunctive constraint. Bounded rejection is uniform
    // conditional on success. Failed samples are censored, never silently dropped.
    for (let attempt = 0; attempt < 64; attempt++) {
      const hands = known.map(cards => [...cards]);
      let drawPile: string[] = [];
      for (const deal of allocate) drawPile = deal(hands, random);
      if (!rents.every((tests, seat) => tests.every(set => hands[seat].some(id => set.has(id))))) continue;
      const players = view.players.map((p, seat) => p.id === knowledge.viewer ? p
        : { ...p, hand: shuffle(hands[seat], random) });
      return { ...view, players, drawPile };
    }
    return undefined;
  };
}
