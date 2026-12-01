import { describe, expect, it } from 'vitest';
import { chooseHeuristicAction, chooseMonteCarloAction } from '../ai';
import { createGame, getLegalActions, type Action, type GameState } from '../engine';

/**
 * Eric's report 20261201-075959-e2q2: a hard bot holding an any-color Wild had a
 * Wild Pink/Orange alone in Orange, and put the any-color Wild on an empty Brown
 * instead of beside it.
 */
function milosTurn(): GameState {
  const state = createGame({
    seed: 4242,
    variant: 'no_mercy',
    players: [
      { id: 'p2', name: 'Milo' },
      { id: 'p3', name: 'Big Mama' },
      { id: 'p1', name: 'Eric' },
    ],
  });
  state.currentPlayerIndex = 0;
  state.turn.phase = 'action';
  state.turn.playsUsed = 1;
  state.pending = null;
  const milo = state.players[0];
  milo.hand = ['wild_all#2', 'wild_blue_green#1'];
  milo.bank = [];
  milo.properties.orange = [{ setId: 'orange:auto-1', assignedColor: 'orange', cardId: 'wild_pink_orange#2' }];
  return state;
}

describe('bots place an any-color Wild beside their own cards', () => {
  it('the easy bot does not start a new color with it', () => {
    const state = milosTurn();
    const choice = chooseHeuristicAction(state, 'p2', getLegalActions(state, 'p2'));
    expect(choice?.action.type).toBe('play_property');
    const action = choice?.action as Extract<Action, { type: 'play_property' }>;
    // Either the Wild joins Orange, or the Blue/Green goes down first. Never the Wild on an empty color.
    if (action.cardId === 'wild_all#2') expect(action.color).toBe('orange');
    else expect(action.cardId).toBe('wild_blue_green#1');
  });

  it('the hard bot does not start a new color with it', () => {
    const state = milosTurn();
    const legal = getLegalActions(state, 'p2').filter((item) => item.action.type === 'play_property' && item.action.cardId === 'wild_all#2');
    const choice = chooseMonteCarloAction(state, 'p2', legal, { simulations: 18, depth: 11 });
    expect(choice?.action.type).toBe('play_property');
    expect((choice?.action as Extract<Action, { type: 'play_property' }>).color).toBe('orange');
  });

  it('the hard bot does not start a new color with it when its time runs out', () => {
    const state = milosTurn();
    const legal = getLegalActions(state, 'p2').filter((item) => item.action.type === 'play_property' && item.action.cardId === 'wild_all#2');
    const choice = chooseMonteCarloAction(state, 'p2', legal, { simulations: 18, depth: 11, timeBudgetMs: 0 });
    expect((choice?.action as Extract<Action, { type: 'play_property' }>).color).toBe('orange');
  });

  it('a Wild that completes a set goes there', () => {
    const state = milosTurn();
    state.players[0].hand = ['wild_all#2'];
    state.players[0].properties.green = [
      { setId: 'green:auto-1', assignedColor: 'green', cardId: 'green_1#1' },
      { setId: 'green:auto-1', assignedColor: 'green', cardId: 'green_1#2' },
    ];
    const choice = chooseHeuristicAction(state, 'p2', getLegalActions(state, 'p2'));
    expect(choice?.action).toMatchObject({ type: 'play_property', cardId: 'wild_all#2', color: 'green' });
  });
});
