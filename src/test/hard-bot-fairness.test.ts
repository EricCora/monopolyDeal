import { describe, expect, it } from 'vitest';
import { chooseMonteCarloAction } from '../ai/rollout';
import type { PropertyColor } from '../cards/catalog';
import { createGame, getLegalActions, type GameState } from '../engine';

/** Mirrored in apps/ios/DealKit/Tests/DealKitTests/HardBotFairnessTests.swift. */
const options = { simulations: 18, depth: 11 };

/** A real deal with p1 to act. Named cards are taken from wherever they were dealt, so no card is lost. */
function table(seed: number, hand: string[], board: Partial<Record<PropertyColor, string[]>> = {}, seats = 2): GameState {
  const state = createGame({
    seed,
    players: Array.from({ length: seats }, (_, index) => ({ id: `p${index + 1}`, name: `Seat ${index + 1}` })),
  });
  const wanted = new Set([...hand, ...Object.values(board).flat()]);
  const rest = [...state.players.flatMap((player) => player.hand), ...state.drawPile].filter((cardId) => !wanted.has(cardId));
  state.players[0].hand = hand;
  for (const [color, cards] of Object.entries(board) as [PropertyColor, string[]][]) {
    state.players[0].properties[color] = cards.map((cardId) => ({ cardId, assignedColor: color, setId: `${color}:auto-1` }));
  }
  for (const player of state.players.slice(1)) player.hand = rest.splice(0, 5);
  state.drawPile = rest;
  state.turn.phase = 'action';
  state.turnCount = 6;
  return state;
}

/** The same table as p1 sees it, with a different truth behind the hidden cards. */
function redealHidden(state: GameState, shift: number): GameState {
  const copy = structuredClone(state);
  const hidden = [...copy.players.slice(1).flatMap((player) => player.hand), ...copy.drawPile].reverse();
  const turned = [...hidden.slice(shift), ...hidden.slice(0, shift)];
  for (const player of copy.players.slice(1)) player.hand = turned.splice(0, player.hand.length);
  copy.drawPile = turned;
  return copy;
}

function decide(state: GameState) {
  return chooseMonteCarloAction(state, 'p1', getLegalActions(state, 'p1'), options)!;
}

describe('the hard bot plays fair', () => {
  it.each([11, 12, 13])('scores its move the same whatever the hidden cards really are (seed %d)', (seed) => {
    const state = table(seed, ['pass_go#1', 'sly_deal#1', 'money_2#1', 'red_1#1'], { red: ['red_1#2'] }, 3);
    const first = decide(state);
    for (const shift of [1, 17, 40]) {
      const other = decide(redealHidden(state, shift));
      expect(other.action).toEqual(first.action);
      expect(other.score).toBe(first.score);
    }
  });

  it('leaves the real game untouched', () => {
    const state = table(5, ['pass_go#1', 'money_2#1', 'red_1#1']);
    const before = structuredClone(state);
    decide(state);
    expect(state).toEqual(before);
  });
});

describe('the hard bot does not waste its turn', () => {
  const seeds = [1, 2, 3, 4, 5, 6];

  it.each(seeds)('banks money instead of passing into a discard (seed %d)', (seed) => {
    const hand = ['money_1#1', 'money_1#2', 'money_2#1', 'money_3#1', 'money_4#1', 'money_5#1', 'just_say_no#1', 'just_say_no#2'];
    expect(decide(table(seed, hand)).action.type).toBe('play_to_bank');
  });

  it.each(seeds)('banks spare money when nothing else is worth playing (seed %d)', (seed) => {
    expect(decide(table(seed, ['money_3#1', 'just_say_no#1'])).action).toMatchObject({ type: 'play_to_bank', cardId: 'money_3#1' });
  });

  it.each(seeds)('builds on a partial set instead of passing (seed %d)', (seed) => {
    const state = table(seed, ['red_1#1'], { red: ['red_1#2'] });
    expect(decide(state).action).toMatchObject({ type: 'play_property', cardId: 'red_1#1' });
  });

  it.each(seeds)('spends its last play on a partial set, not on banking $1 (seed %d)', (seed) => {
    const state = table(seed, ['red_1#1', 'money_1#1'], { red: ['red_1#2'] });
    state.turn.playsUsed = 2;
    expect(decide(state).action).toMatchObject({ type: 'play_property', cardId: 'red_1#1' });
  });

  // Hands Hard really passed with in practice games. The search seed is what varies.
  it.each([
    ['an opening hand of properties', ['house#1', 'wild_pink_orange#2', 'double_rent#2', 'yellow_1#1', 'wild_all#1', 'utility_1#1', 'hotel#2'], {}],
    ['Pass Go and properties', ['utility_1#1', 'rent_pink_orange#2', 'wild_pink_orange#2', 'pass_go#3', 'pass_go#7', 'double_rent#2'],
      { light_blue: ['light_blue_1#1'], railroad: ['railroad_1#1', 'railroad_1#2'] }],
    ['a House for its complete set', ['house#3', 'pass_go#5', 'pass_go#1', 'hotel#1', 'deal_breaker#2', 'debt_collector#1', 'rent_railroad_utility#1'],
      { brown: ['brown_1#1'], pink: ['pink_1#1'], red: ['red_1#1', 'red_1#2', 'red_1#3'], utility: ['utility_1#1'] }],
  ] as [string, string[], Partial<Record<PropertyColor, string[]>>][])('does not end its turn early holding %s', (_name, hand, board) => {
    const state = table(1, hand, board);
    const legal = getLegalActions(state, 'p1');
    for (let seed = 4; seed <= 9; seed += 1) {
      expect(chooseMonteCarloAction(state, 'p1', legal, { ...options, seed })?.action.type, `search seed ${seed}`).not.toBe('pass_turn');
    }
  }, 20_000);

  it('may still end a turn early to hold cards that are worth more later', () => {
    const state = table(1, ['deal_breaker#1', 'just_say_no#1']);
    expect(decide(state).action.type).toBe('pass_turn');
  });
});
