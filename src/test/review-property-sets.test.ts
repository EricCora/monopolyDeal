import { describe, expect, it } from 'vitest';
import {
  PROPERTY_COLORS, consolidatePropertySets, countCompleteSets, initialProperties, isCompleteSet,
  normalizePropertySets, propertySets, type PlayerState, type PropertyCardPlacement,
} from '../engine';

function player(): PlayerState {
  return { id: 'test', name: 'Test', hand: [], bank: [], properties: initialProperties() };
}

describe('Property grouping used by simulations and ordinary games', () => {
  it('agrees with first-seen group order without aliasing the lane or copying its physical cards', () => {
    for (const variant of ['classic', 'no_mercy'] as const) {
      for (const color of PROPERTY_COLORS) {
        const seat = player();
        for (const ids of [[], ['a'], ['a', 'a', 'a'], ['b', 'a', 'b', 'c'], ['a', 'b', 'c', 'd']]) {
          const entries: PropertyCardPlacement[] = ids.map((setId, i) => ({
            cardId: color + '_1#' + i, assignedColor: color, setId,
          }));
          seat.properties[color] = entries;
          const expected = [...new Set(ids)].map(setId => ({ setId, entries: entries.filter(entry => entry.setId === setId) }));
          const groups = propertySets(seat, color, variant);
          expect(groups).toEqual(expected);
          for (const group of groups) {
            expect(group.entries).not.toBe(entries);
            for (const entry of group.entries) expect(entries.includes(entry)).toBe(true);
          }
          if (groups.length) groups[0].entries.pop();
          expect(seat.properties[color]).toHaveLength(ids.length);
          expect(propertySets(seat, color, variant)).toEqual(expected);
        }
      }
    }
  });

  it('normalizes untagged legacy cards, merges split lanes and never counts a rainbow-only set', () => {
    const seat = player();
    expect(countCompleteSets(seat)).toBe(0);
    expect(isCompleteSet(seat, 'brown', 'missing')).toBe(false);
    seat.properties.brown.push(
      { cardId: 'wild_all#1', assignedColor: 'brown' },
      { cardId: 'wild_all#2', assignedColor: 'brown' },
    );
    normalizePropertySets(seat);
    expect(isCompleteSet(seat, 'brown')).toBe(false);
    seat.properties.brown.push({ cardId: 'brown_1#1', assignedColor: 'brown' });
    normalizePropertySets(seat);
    expect(propertySets(seat, 'brown')).toHaveLength(2);
    consolidatePropertySets(seat);
    expect(countCompleteSets(seat)).toBe(1);
    const saved = structuredClone(seat);
    normalizePropertySets(seat);
    consolidatePropertySets(seat);
    expect(seat).toEqual(saved);
  });

  it('keeps attachments with their parent without joining two partial No Mercy piles with two shacks', () => {
    const seat = player();
    for (const id of ['1', '2']) {
      seat.properties.brown.push(
        { cardId: 'brown_1#' + id, assignedColor: 'brown', setId: id },
        { cardId: 'shack#' + id, assignedColor: 'brown', setId: id, attachedToCardId: 'brown_1#' + id },
      );
    }
    const saved = structuredClone(seat);
    normalizePropertySets(seat, 'no_mercy');
    consolidatePropertySets(seat, 'no_mercy');
    expect(countCompleteSets(seat, 'no_mercy')).toBe(0);
    expect(seat).toEqual(saved);
  });
});
