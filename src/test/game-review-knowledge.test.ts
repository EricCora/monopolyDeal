import { describe, expect, it } from 'vitest';
import { chooseHeuristicAction } from '../ai/heuristic';
import { getCardDefinition } from '../cards/catalog';
import { createGame, getLegalActions, getNextPrompt, type Action, type GameState } from '../engine';
import { actionAsRecorded } from '../engine/drawPick';
import { advance } from '../gameReview/advance';
import { withoutDraw } from '../gameReview/choices';
import { category, Knowledge, PROPERTY } from '../gameReview/knowledge';
import { actorView, unknownCards } from '../gameReview/visibility';
import { worldSampler } from '../gameReview/worlds';

/** Real reducer events, but the observer consumes only the masked public changes. */
function observe(seed: number, viewer: string, actions: number, classic = false) {
  const players = Array.from({ length: classic ? 2 : 3 }, (_, i) => ({ id: 'p' + (i + 1), name: 'Secret ' + i }));
  let state = createGame({ seed, players, ruleset: { winCompleteSets: classic ? 1 : 3 }, variant: classic ? 'classic' : 'no_mercy' });
  const knowledge = new Knowledge(state, viewer);
  let count = 0;
  let view = actorView(state, viewer);
  let last: Action | undefined;
  for (let i = 0; i < actions; i++) {
    const actor = getNextPrompt(state).playerId;
    const legal = getLegalActions(state, actor);
    const move = chooseHeuristicAction(state, actor, legal)?.action ?? legal[0].action;
    const next = advance(state, move, count)!;
    last = actionAsRecorded(state, next.state, move);
    const after = actorView(next.state, viewer);
    knowledge.observe(view, after, withoutDraw(last), next.drawn);
    state = next.state;
    count = next.eventCount;
    view = after;
  }
  expect(knowledge.supported).toBe(true);
  return { knowledge, view, last };
}

function generated(view: GameState, knowledge: Knowledge) {
  const sample = worldSampler(view, knowledge);
  const expected = unknownCards(view, knowledge.viewer).sort();
  return Array.from({ length: 24 }, (_, i) => {
    const state = sample(i)!;
    const hidden = state.players.flatMap(p => p.id === knowledge.viewer ? [] : p.hand);
    expect([...state.drawPile, ...hidden].sort()).toEqual(expected);
    return state;
  });
}

describe('Only facts available to the viewer can constrain a hidden hand', () => {
  it('preserves a known Tough Luck transfer but only its category for a bystander', () => {
    const victim = observe(5, 'p1', 55);
    expect(victim.last).toMatchObject({ type: 'no_mercy_pick', playerId: 'p3', targetPlayerId: 'p1', choice: 'property' });
    for (const world of generated(victim.view, victim.knowledge)) {
      expect(world.players[2].hand).toContain('brown_1#2');
    }
    const observer = observe(5, 'p2', 55);
    const property = (id: string) => category(id, 'no_mercy') === PROPERTY;
    const possibilities = generated(observer.view, observer.knowledge);
    expect(possibilities.every(w => w.players[2].hand.some(property))).toBe(true);
    expect(possibilities.every(w => !w.players[0].hand.some(property))).toBe(true);
    expect(possibilities.some(w => !w.players[2].hand.includes('brown_1#2'))).toBe(true);
  });

  it('refuses a third-party pending debt card, then resumes when it becomes public', () => {
    const { view, knowledge } = observe(9, 'p3', 56);
    expect(view.pending).toMatchObject({ kind: 'debt_card', payload: { cardId: '__hidden__' } });
    expect(() => worldSampler(view, knowledge)).toThrow();
    const revealed = observe(9, 'p3', 57);
    expect(revealed.last).toMatchObject({ type: 'resolve_debt_card', cardId: 'orange_1#1' });
    expect(generated(revealed.view, revealed.knowledge)).toHaveLength(24);
  });

  it('respects Classic Double Rent legality without reading the next actual rent', () => {
    const { view, knowledge, last } = observe(3446, 'p1', 24, true);
    expect(last).toMatchObject({ type: 'play_action', cardId: 'double_rent#2' });
    const allowed = knowledge.rents.get('p2')![0];
    expect(allowed.size).toBeGreaterThan(1);
    const worlds = generated(view, knowledge);
    expect(worlds.every(world => world.players[1].hand.some(id => allowed.has(id)))).toBe(true);
    expect(worlds.some(world => !world.players[1].hand.includes('rent_color#2'))).toBe(true);
    expect([...allowed].every(id => getCardDefinition(id, 'classic').actionKind?.startsWith('rent'))).toBe(true);
    knowledge.rents.set('p2', [new Set()]);
    expect(worldSampler(view, knowledge)(0)).toBeUndefined();
  });

  it('never moves a pre-shuffle held card into the pile of newly recycled cards', () => {
    const state = createGame({ seed: 881, players: [{ id: 'p1', name: 'A' }, { id: 'p2', name: 'B' }] });
    state.currentPlayerIndex = 1;
    state.discardPile = state.drawPile.splice(0, state.drawPile.length - 1);
    const before = actorView(state, 'p1');
    const knowledge = new Knowledge(before, 'p1');
    const draw: Action = { type: 'draw_cards', playerId: 'p2' };
    const next = advance(state, draw, 8)!;
    const after = actorView(next.state, 'p1');
    knowledge.observe(before, after, draw, next.drawn);
    expect(knowledge.pool).toBe(1);
    const recycled = new Set(before.discardPile);
    const worlds = generated(after, knowledge);
    for (const world of worlds) {
      expect(world.players[1].hand.filter(id => recycled.has(id))).toHaveLength(1);
      expect(world.drawPile.every(id => recycled.has(id))).toBe(true);
    }
    expect(new Set(worlds.map(w => w.players[1].hand.find(id => recycled.has(id)))).size).toBeGreaterThan(10);
  });

  it('limits an all-property disclosure to the held cards, not the next draw', () => {
    const state = createGame({ seed: 455, players: [{ id: 'p1', name: 'A' }, { id: 'p2', name: 'B' }] });
    const slots = state.players[1];
    const property = (id: string) => category(id, 'classic') === PROPERTY;
    const hidden = [...slots.hand, ...state.drawPile];
    slots.hand = hidden.filter(property).slice(0, 8);
    state.drawPile = hidden.filter(id => !slots.hand.includes(id));
    state.currentPlayerIndex = 1;
    state.turn = { phase: 'action', endingTurn: true, playsUsed: 3, doubleRentMultiplier: 1 };
    const knowledge = new Knowledge(state, 'p1');
    const action: Action = { type: 'discard_card', playerId: 'p2', cardId: slots.hand[0] };
    const after = advance(state, action, 0)!.state;
    const view = actorView(after, 'p1');
    knowledge.observe(actorView(state, 'p1'), view, action, 0);
    expect(generated(view, knowledge).every(w => w.players[1].hand.every(property))).toBe(true);
    // Isolate the next draw event without introducing other public plays.
    after.currentPlayerIndex = 1;
    after.turn = { phase: 'draw', playsUsed: 0, doubleRentMultiplier: 1 };
    const draw: Action = { type: 'draw_cards', playerId: 'p2' };
    const next = advance(after, draw, 0)!;
    const drawn = actorView(next.state, 'p1');
    knowledge.observe(view, drawn, draw, next.drawn);
    const counts = generated(drawn, knowledge).map(w => w.players[1].hand.filter(property).length);
    expect(Math.min(...counts)).toBe(7);
    expect(Math.max(...counts)).toBeGreaterThan(7);
  });
});
