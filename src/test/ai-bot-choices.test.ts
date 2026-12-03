import { describe, expect, it } from 'vitest';
import { buildCoachHint, chooseHeuristicAction } from '../ai';
import type { PropertyColor } from '../cards/catalog';
import { createGame, getLegalActions, type Action, type GameState, type GameVariant } from '../engine';

/**
 * Choices the heuristic bot used to score flat, so the first listed option won.
 * Mirrored in apps/ios/DealKit/Tests/DealKitTests/BotChoicesTests.swift.
 */
function table(variant: GameVariant = 'classic', seats = 2): GameState {
  const names = ['Milo', 'Big Mama', 'Eric', 'Ann'];
  const state = createGame({
    seed: 77,
    variant,
    players: names.slice(0, seats).map((name, index) => ({ id: `p${index + 1}`, name })),
  });
  state.currentPlayerIndex = 0;
  state.turn.phase = 'action';
  state.turn.playsUsed = 0;
  state.pending = null;
  for (const player of state.players) {
    player.hand = [];
    player.bank = [];
    for (const color of Object.keys(player.properties) as PropertyColor[]) player.properties[color] = [];
  }
  return state;
}

function place(state: GameState, playerIndex: number, color: PropertyColor, cardIds: string[], setId = `${color}:auto-1`) {
  state.players[playerIndex].properties[color].push(...cardIds.map((cardId) => ({ cardId, assignedColor: color, setId })));
}

function choose(state: GameState, playerId = 'p1'): Action {
  const choice = chooseHeuristicAction(state, playerId, getLegalActions(state, playerId));
  expect(choice).not.toBeNull();
  return choice!.action;
}

describe('property picks', () => {
  it('Sly Deal takes the card that completes the bot set, not the first one listed', () => {
    const state = table();
    place(state, 0, 'red', ['red_1#a', 'red_1#b']);
    place(state, 1, 'brown', ['brown_1#a']);
    place(state, 1, 'red', ['red_1#c']);
    state.pending = { kind: 'sly_deal', payload: { sourcePlayerId: 'p1', targetPlayerId: 'p2', actionCardId: 'sly_deal#1' } };
    expect(choose(state)).toMatchObject({ type: 'sly_deal_pick', cardId: 'red_1#c', destinationColor: 'red' });
  });

  it('the coach hint names the same Sly Deal pick', () => {
    const state = table();
    place(state, 0, 'red', ['red_1#a', 'red_1#b']);
    place(state, 1, 'brown', ['brown_1#a']);
    place(state, 1, 'red', ['red_1#c']);
    state.pending = { kind: 'sly_deal', payload: { sourcePlayerId: 'p1', targetPlayerId: 'p2', actionCardId: 'sly_deal#1' } };
    const legal = getLegalActions(state, 'p1');
    const hint = buildCoachHint(state, 'p1', legal, 'easy');
    const expected = legal.find((item) => item.action.type === 'sly_deal_pick' && item.action.cardId === 'red_1#c');
    expect(hint?.topActionLabel).toBe(expected?.label);
  });

  it('Sly Deal is aimed at the opponent holding the card the bot needs', () => {
    const state = table('classic', 3);
    place(state, 0, 'red', ['red_1#a', 'red_1#b']);
    place(state, 1, 'brown', ['brown_1#a']);
    place(state, 2, 'red', ['red_1#c']);
    state.players[0].hand = ['sly_deal#1'];
    const legal = getLegalActions(state, 'p1').filter((item) => item.action.type === 'play_action');
    const choice = chooseHeuristicAction(state, 'p1', legal);
    expect(choice?.action).toMatchObject({ type: 'play_action', cardId: 'sly_deal#1', targetPlayerId: 'p3' });
  });

  it('Forced Deal gives away a loose card, not one from a nearly complete set', () => {
    const state = table();
    place(state, 0, 'light_blue', ['light_blue_1#a', 'light_blue_1#b']);
    place(state, 0, 'utility', ['utility_1#a']);
    place(state, 1, 'pink', ['pink_1#a']);
    state.pending = { kind: 'forced_deal', payload: { sourcePlayerId: 'p1', targetPlayerId: 'p2', actionCardId: 'forced_deal#1' } };
    expect(choose(state)).toMatchObject({ type: 'forced_deal_pick', giveCardId: 'utility_1#a', takeCardId: 'pink_1#a' });
  });

  it('Deal Breaker takes the most valuable complete set', () => {
    const state = table();
    place(state, 1, 'brown', ['brown_1#a', 'brown_1#b']);
    place(state, 1, 'dark_blue', ['dark_blue_1#a', 'dark_blue_1#b']);
    state.pending = { kind: 'deal_breaker', payload: { sourcePlayerId: 'p1', targetPlayerId: 'p2', actionCardId: 'deal_breaker#1' } };
    expect(choose(state)).toMatchObject({ type: 'deal_breaker_pick', color: 'dark_blue' });
  });
});

describe('debt repayment', () => {
  it('repays with plain money before a Deal Breaker', () => {
    const state = table('no_mercy');
    state.turn.phase = 'debt';
    const debt = { id: 'p1-chip-1', chipId: 'p1-chip-1', debtorPlayerId: 'p1', creditorPlayerId: 'p2', amount: 1, createdTurn: 1 };
    state.players[0].debts = [debt];
    state.players[0].debtsOwed = state.players[0].debts;
    state.players[0].debtChipsRemaining = 2;
    state.players[1].debtChipsHeld = [debt];
    state.players[1].debtChips = state.players[1].debtChipsHeld;
    state.players[0].hand = ['deal_breaker#1', 'just_say_no#1', 'money_2#1', 'money_1#1'];
    expect(choose(state)).toMatchObject({ type: 'repay_debt', cardId: 'money_1#1' });
  });
});

describe('Wild repositioning', () => {
  it('moves a Wild when that completes a set', () => {
    const state = table();
    state.turn.playsUsed = 3;
    place(state, 0, 'red', ['wild_red_yellow#1']);
    place(state, 0, 'yellow', ['yellow_1#a', 'yellow_1#b']);
    expect(choose(state)).toMatchObject({ type: 'move_wild', cardId: 'wild_red_yellow#1', toColor: 'yellow' });
  });

  it('does not move it back once it is better placed', () => {
    const state = table();
    state.turn.playsUsed = 3;
    place(state, 0, 'yellow', ['yellow_1#a', 'yellow_1#b', 'wild_red_yellow#1']);
    expect(choose(state).type).toBe('pass_turn');
  });
});

describe('charging cards', () => {
  it('does not play rent nobody can pay when it could bank instead (report e2q2)', () => {
    const state = table('no_mercy', 4);
    place(state, 0, 'light_blue', ['light_blue_1#a']);
    state.players[0].hand = ['rent_any_color#1', 'money_3#1'];
    const action = choose(state);
    expect(action).not.toMatchObject({ type: 'play_action', cardId: 'rent_any_color#1' });
  });

  it('charges rent for the color that collects the most', () => {
    const state = table('no_mercy', 3);
    place(state, 0, 'light_blue', ['light_blue_1#a']);
    place(state, 0, 'dark_blue', ['dark_blue_1#a', 'dark_blue_1#b']);
    state.players[0].hand = ['rent_any_color#1'];
    state.players[1].bank = ['money_10#1'];
    state.players[2].bank = ['money_5#1', 'money_4#1'];
    expect(choose(state)).toMatchObject({ type: 'play_action', cardId: 'rent_any_color#1', color: 'dark_blue' });
  });

  it('charges the rent target who can actually pay', () => {
    const state = table('classic', 3);
    place(state, 0, 'dark_blue', ['dark_blue_1#a', 'dark_blue_1#b']);
    state.players[2].bank = ['money_5#1', 'money_3#1'];
    state.pending = { kind: 'rent', payload: { sourcePlayerId: 'p1', actionCardId: 'rent_color#1', color: 'dark_blue', amount: 8 } };
    expect(choose(state)).toMatchObject({ type: 'play_action', targetPlayerId: 'p3' });
  });

  it('plays Double Rent before the rent it doubles', () => {
    const state = table();
    place(state, 0, 'dark_blue', ['dark_blue_1#a', 'dark_blue_1#b']);
    state.players[0].hand = ['rent_color#1', 'double_rent#1'];
    state.players[1].bank = ['money_10#1', 'money_5#1', 'money_4#1'];
    expect(choose(state)).toMatchObject({ type: 'play_action', cardId: 'double_rent#1' });
  });
});

describe('Just Say No', () => {
  function counter(state: GameState, effect: NonNullable<GameState['pending']>) {
    state.pending = {
      kind: 'counter',
      payload: { sourcePlayerId: 'p2', targetPlayerId: 'p1', actionCardId: 'rent_color#9', effect: effect as never, chain: [], awaitingPlayerId: 'p1' },
    };
  }

  it('is not spent on a $1 rent', () => {
    const state = table();
    state.currentPlayerIndex = 1;
    state.players[0].hand = ['just_say_no#1'];
    state.players[0].bank = ['money_1#1', 'money_2#1'];
    counter(state, { kind: 'payment', payload: { sourcePlayerId: 'p2', targetPlayerId: 'p1', amount: 1, reason: 'Rent (brown)', actionCardId: 'rent_color#9' } });
    expect(choose(state)).toMatchObject({ type: 'counter_response', useJustSayNo: false });
  });

  it('still blocks a Deal Breaker', () => {
    const state = table();
    state.currentPlayerIndex = 1;
    state.players[0].hand = ['just_say_no#1'];
    place(state, 0, 'dark_blue', ['dark_blue_1#a', 'dark_blue_1#b']);
    counter(state, { kind: 'deal_breaker', payload: { sourcePlayerId: 'p2', targetPlayerId: 'p1', actionCardId: 'deal_breaker#1' } });
    expect(choose(state)).toMatchObject({ type: 'counter_response', useJustSayNo: true });
  });

  it('blocks a charge that would take its properties', () => {
    const state = table();
    state.currentPlayerIndex = 1;
    state.players[0].hand = ['just_say_no#1'];
    place(state, 0, 'green', ['green_1#a', 'green_1#b']);
    counter(state, { kind: 'payment', payload: { sourcePlayerId: 'p2', targetPlayerId: 'p1', amount: 5, reason: 'Debt Collector', actionCardId: 'debt_collector#1' } });
    expect(choose(state)).toMatchObject({ type: 'counter_response', useJustSayNo: true });
  });
});
