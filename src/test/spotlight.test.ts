import { describe, expect, it } from 'vitest';
import { applyAction, createGame, getLegalActions } from '../engine';
import { resolveSpotlight } from '../ui/table/spotlight';
import { getDeckDefinitions, type GameVariant, type PropertyColor } from '../cards/catalog';
import type { Action, GameState } from '../engine/types';

function makeGame(variant: GameVariant = 'classic'): GameState {
  return createGame({
    players: [
      { id: 'p1', name: 'You', controller: 'human' },
      { id: 'p2', name: 'Ada', controller: 'bot' },
    ],
    variant,
    seed: 42,
  });
}

function firstCard(actionKind: string, variant: GameVariant): string {
  if (actionKind === 'double_rent') {
    return variant === 'no_mercy' ? 'double_rent_brown_light_blue#1' : 'double_rent#1';
  }
  return `${actionKind}#1`;
}

describe('resolveSpotlight', () => {
  it.each(['classic', 'no_mercy'] as const)('never announces discards as plays in %s', (variant) => {
    const before = makeGame(variant);
    const doubleRent = firstCard('double_rent', variant);

    // Human discards Double Rent and turn advances to Ada.
    const afterHuman: GameState = {
      ...before,
      updatedAt: before.updatedAt + 10,
      currentPlayerIndex: 1,
      discardPile: [...before.discardPile, doubleRent],
      history: [...before.history, { timestamp: 1, type: 'discard', message: 'You discarded Double Rent.' }],
    };
    expect(resolveSpotlight(before, afterHuman, before.players[0].id)).toBeNull();

    // Bot discards Double Rent and turn advances to You.
    const botBefore: GameState = { ...before, currentPlayerIndex: 1 };
    const afterBot: GameState = {
      ...botBefore,
      updatedAt: botBefore.updatedAt + 10,
      currentPlayerIndex: 0,
      discardPile: [...botBefore.discardPile, doubleRent],
      history: [...botBefore.history, { timestamp: 2, type: 'discard', message: 'Ada discarded Double Rent.' }],
    };
    expect(resolveSpotlight(botBefore, afterBot, before.players[0].id)).toBeNull();
  });

  it('attributes real action plays from the event even when turn already advanced', () => {
    const before = makeGame('classic');
    const passGo = firstCard('pass_go', 'classic');
    const after: GameState = {
      ...before,
      updatedAt: before.updatedAt + 10,
      currentPlayerIndex: 0,
      discardPile: [...before.discardPile, passGo],
      history: [
        ...before.history,
        {
          timestamp: 3,
          type: 'action',
          message: 'Ada played Pass Go and drew 2.',
          details: { kind: 'draw', playerId: before.players[1].id, count: 2, reason: 'pass_go' },
        },
      ],
    };

    expect(resolveSpotlight(before, after, before.players[0].id)).toEqual({
      cardId: passGo,
      playerId: before.players[1].id,
      playerName: 'Ada',
      isJustSayNo: false,
    });
  });

  it('attributes action plays from event message prefix when details have no playerId', () => {
    const before = makeGame('no_mercy');
    const doubleRent = firstCard('double_rent', 'no_mercy');
    const after: GameState = {
      ...before,
      updatedAt: before.updatedAt + 10,
      currentPlayerIndex: 0,
      discardPile: [...before.discardPile, doubleRent],
      history: [...before.history, { timestamp: 4, type: 'action', message: 'Ada played Double Rent.' }],
    };

    expect(resolveSpotlight(before, after, before.players[0].id)).toEqual({
      cardId: doubleRent,
      playerId: before.players[1].id,
      playerName: 'Ada',
      isJustSayNo: false,
    });
  });

  it('does not spotlight the viewer own non-counter action', () => {
    const before = makeGame('classic');
    const passGo = firstCard('pass_go', 'classic');
    const after: GameState = {
      ...before,
      updatedAt: before.updatedAt + 10,
      discardPile: [...before.discardPile, passGo],
      history: [
        ...before.history,
        {
          timestamp: 5,
          type: 'action',
          message: 'You played Pass Go and drew 2.',
          details: { kind: 'draw', playerId: before.players[0].id, count: 2, reason: 'pass_go' },
        },
      ],
    };

    expect(resolveSpotlight(before, after, before.players[0].id)).toBeNull();
  });

  it('attributes Just Say No to the defender who played it, not the current player', () => {
    const before = makeGame('classic');
    const jsn = firstCard('just_say_no', 'classic');
    const debt = firstCard('debt_collector', 'classic');
    const after: GameState = {
      ...before,
      updatedAt: before.updatedAt + 10,
      currentPlayerIndex: 0,
      discardPile: [...before.discardPile, jsn],
      pending: {
        kind: 'counter',
        payload: {
          sourcePlayerId: before.players[0].id,
          targetPlayerId: before.players[1].id,
          actionCardId: debt,
          effect: {
            kind: 'payment',
            payload: {
              sourcePlayerId: before.players[0].id,
              targetPlayerId: before.players[1].id,
              amount: 5,
              reason: 'debt_collector',
              actionCardId: debt,
            },
          },
          chain: [{ playerId: before.players[1].id, cardId: jsn }],
          awaitingPlayerId: before.players[0].id,
        },
      },
      history: [...before.history, { timestamp: 6, type: 'counter', message: 'Ada played Just Say No.' }],
    };

    expect(resolveSpotlight(before, after, before.players[0].id)).toEqual({
      cardId: jsn,
      playerId: before.players[1].id,
      playerName: 'Ada',
      isJustSayNo: true,
    });
  });

  it('never stamps a discarded Just Say No', () => {
    const before = makeGame('classic');
    const jsn = firstCard('just_say_no', 'classic');
    const after: GameState = {
      ...before,
      updatedAt: before.updatedAt + 10,
      currentPlayerIndex: 1,
      discardPile: [...before.discardPile, jsn],
      history: [...before.history, { timestamp: 7, type: 'discard', message: 'You discarded Just Say No.' }],
    };

    expect(resolveSpotlight(before, after, before.players[0].id)).toBeNull();
  });

  it('returns null on initial load and undo', () => {
    const before = makeGame('classic');
    const passGo = firstCard('pass_go', 'classic');
    const after: GameState = {
      ...before,
      updatedAt: before.updatedAt + 10,
      discardPile: [...before.discardPile, passGo],
      history: [...before.history, { timestamp: 8, type: 'action', message: 'Ada played Pass Go and drew 2.' }],
    };

    expect(resolveSpotlight(null, after, before.players[0].id)).toBeNull();
    expect(resolveSpotlight(after, before, before.players[0].id)).toBeNull();
  });

  it('announces every Classic and No Mercy action card or suppresses when viewer must counter', () => {
    const classicCards: Array<[string, Action['type'] | string]> = [
      ['pass_go#1', 'pass_go'],
      ['double_rent#1', 'double_rent'],
      ['its_my_birthday#1', 'its_my_birthday'],
      ['debt_collector#1', 'debt_collector'],
      ['rent_color#1', 'rent'],
      ['rent_red_yellow#1', 'rent_wild'],
      ['sly_deal#1', 'sly_deal'],
      ['forced_deal#1', 'forced_deal'],
      ['deal_breaker#1', 'deal_breaker'],
    ];

    for (const [cardId, kind] of classicCards) {
      const before = createGame({
        players: [
          { id: 'p1', name: 'You', controller: 'human' },
          { id: 'p2', name: 'Ada', controller: 'bot' },
          { id: 'p3', name: 'Sam', controller: 'bot' },
        ],
        variant: 'classic',
        seed: 42,
      });
      before.turn = { phase: 'action', playsUsed: 0, doubleRentMultiplier: 1, endingTurn: false };
      before.currentPlayerIndex = 1;
      before.players[1].hand = kind === 'double_rent' ? [cardId, 'rent_red_yellow#1'] : [cardId];
      before.players[1].properties.red = [{ cardId: 'red_1#1', assignedColor: 'red' }];
      before.players[1].properties.utility = [{ cardId: 'utility_1#1', assignedColor: 'utility' }];
      before.players[2].properties.pink = [{ cardId: 'pink_1#1', assignedColor: 'pink' }];
      before.players[2].properties.brown = [
        { cardId: 'brown_1#1', assignedColor: 'brown' },
        { cardId: 'brown_1#2', assignedColor: 'brown' },
      ];
      before.players[2].bank = ['money_5#1'];
      const action: Action = {
        type: 'play_action',
        playerId: 'p2',
        cardId,
        color: kind === 'rent' || kind === 'rent_wild' ? 'red' : undefined,
        targetPlayerId: ['debt_collector', 'sly_deal', 'forced_deal', 'deal_breaker'].includes(kind) ? 'p3' : undefined,
      };
      const result = applyAction(before, action);
      expect(result.error).toBeUndefined();
      const after = result.state;
      const cue = resolveSpotlight(before, after, 'p1');
      if (after.pending?.kind === 'counter' && after.pending.payload.awaitingPlayerId === 'p1') {
        expect(cue).toBeNull();
      } else {
        expect(cue, `classic ${cardId}`).toMatchObject({ cardId, playerId: 'p2', playerName: 'Ada' });
      }
    }

    const noMercyCards: Array<[string, string]> = [
      ['go_again#1', 'go_again'],
      ['forced_debt#1', 'forced_debt'],
      ['heist#1', 'heist'],
      ['market_crash#1', 'market_crash'],
      ['super_sly_deal#1', 'super_sly_deal'],
      ['repossession#1', 'repossession'],
      ['tax_collector#1', 'tax_collector'],
      ['tough_luck#1', 'tough_luck'],
      ['unfair_trade#1', 'unfair_trade'],
      ['yoink#1', 'yoink'],
    ];

    for (const [cardId, kind] of noMercyCards) {
      const before = createGame({
        players: [
          { id: 'p1', name: 'You', controller: 'human' },
          { id: 'p2', name: 'Ada', controller: 'bot' },
          { id: 'p3', name: 'Sam', controller: 'bot' },
        ],
        variant: 'no_mercy',
        seed: 42,
      });
      before.turn = { phase: 'action', playsUsed: 0, doubleRentMultiplier: 1, endingTurn: false };
      before.currentPlayerIndex = 1;
      before.players[1].hand = [cardId];
      before.players[1].properties.red = [{ cardId: 'red_1#1', assignedColor: 'red' }];
      before.players[1].bank = ['money_2#1'];
      before.players[2].properties.red = [{ cardId: 'red_1#2', assignedColor: 'red' }];
      before.players[2].properties.brown = [
        { cardId: 'brown_1#1', assignedColor: 'brown' },
        { cardId: 'brown_1#2', assignedColor: 'brown' },
      ];
      before.players[2].bank = ['money_5#1', 'money_5#2'];
      before.players[2].hand = ['money_1#1'];
      const action: Action = {
        type: 'play_action',
        playerId: 'p2',
        cardId,
        color: kind === 'super_sly_deal' ? 'red' : undefined,
        targetPlayerId: ['forced_debt', 'repossession', 'tax_collector', 'tough_luck', 'unfair_trade', 'yoink'].includes(kind) ? 'p3' : undefined,
      };
      const result = applyAction(before, action);
      expect(result.error).toBeUndefined();
      const after = result.state;
      const cue = resolveSpotlight(before, after, 'p1');
      if (after.pending?.kind === 'counter' && after.pending.payload.awaitingPlayerId === 'p1') {
        expect(cue).toBeNull();
      } else {
        expect(cue, `no_mercy ${cardId}`).toMatchObject({ cardId, playerId: 'p2', playerName: 'Ada' });
      }
    }
  });

  it('credits exact seat for prefix and duplicate player names', () => {
    const prefixBefore = createGame({
      players: [
        { id: 'p1', name: 'You', controller: 'human' },
        { id: 'p2', name: 'Ada', controller: 'bot' },
        { id: 'p3', name: 'Ada B', controller: 'bot' },
      ],
      variant: 'classic',
      seed: 42,
    });
    prefixBefore.turn = { phase: 'action', playsUsed: 0, doubleRentMultiplier: 1, endingTurn: false };
    prefixBefore.currentPlayerIndex = 2;
    prefixBefore.players[2].hand = ['pass_go#1'];
    const prefixAfter = applyAction(prefixBefore, { type: 'play_action', playerId: 'p3', cardId: 'pass_go#1' }).state;
    expect(resolveSpotlight(prefixBefore, prefixAfter, 'p1')).toMatchObject({ playerId: 'p3', playerName: 'Ada B' });

    const dupBefore = createGame({
      players: [
        { id: 'p1', name: 'You', controller: 'human' },
        { id: 'p2', name: 'Ada', controller: 'bot' },
        { id: 'p3', name: 'Ada', controller: 'bot' },
      ],
      variant: 'classic',
      seed: 42,
    });
    dupBefore.turn = { phase: 'action', playsUsed: 0, doubleRentMultiplier: 1, endingTurn: false };
    dupBefore.currentPlayerIndex = 2;
    dupBefore.players[2].hand = ['pass_go#1'];
    const dupAfter = applyAction(dupBefore, { type: 'play_action', playerId: 'p3', cardId: 'pass_go#1' }).state;
    expect(resolveSpotlight(dupBefore, dupAfter, 'p1')).toMatchObject({ playerId: 'p3', playerName: 'Ada' });
  });
});

it.each(['classic', 'no_mercy'] as const)('attributes legal actions across the complete %s catalog', (variant) => {
  for (const card of getDeckDefinitions(variant).filter((item) => item.kind === 'action')) {
    let game = createGame({ variant, seed: 42, players: ['Ada', 'Ada', 'Ada B', 'You'].map((name, i) => ({ id: 'p' + i, name })) });
    const cardId = card.id + '#1';
    const color = (Object.keys(card.rentMatrix ?? {})[0] ?? 'red') as PropertyColor;
    game.currentPlayerIndex = 1;
    game.turn.phase = 'action';
    const [target, actor] = game.players;
    actor.hand = [cardId];
    if (variant === 'classic' && card.actionKind === 'double_rent') actor.hand.push('rent_red_yellow#1');
    actor.properties[color] = [{ cardId: color + '_1#1', assignedColor: color }];
    actor.bank = ['money_2#1'];
    target.bank = ['money_5#1'];
    target.hand = ['money_1#1'];
    target.properties.red = [{ cardId: 'red_1#2', assignedColor: 'red' }];
    target.properties.brown = [1, 2].map((i) => ({ cardId: 'brown_1#' + i, assignedColor: 'brown' }));
    if (card.actionKind === 'just_say_no') {
      game.currentPlayerIndex = 0;
      target.hand = [variant === 'classic' ? 'debt_collector#1' : 'yoink#1'];
      const attack = getLegalActions(game, target.id).find(({ action }) => action.type === 'play_action' && action.targetPlayerId === actor.id)!;
      game = applyAction(game, attack.action).state;
    }
    const move = getLegalActions(game, actor.id).find(({ action }) =>
      (action.type === 'play_action' || (action.type === 'counter_response' && action.useJustSayNo)) && action.cardId === cardId);
    expect(move, cardId).toBeDefined();
    const result = applyAction(game, move!.action);
    expect(result.error, cardId).toBeUndefined();
    expect(resolveSpotlight(game, result.state, 'p3'), cardId).toMatchObject({ cardId, playerId: 'p1', playerName: 'Ada' });
    if (result.state.pending?.kind === 'counter' && card.actionKind !== 'just_say_no') {
      expect(resolveSpotlight(game, result.state, result.state.pending.payload.awaitingPlayerId), cardId).toBeNull();
    }
  }
});

it.each(['classic', 'no_mercy'] as const)('announces Pass Go when it reshuffles itself in %s', (variant) => {
  const game = makeGame(variant);
  const base = variant === 'classic' ? 'pass_go' : 'pass_go_go_go';
  game.turn.phase = 'action';
  game.currentPlayerIndex = 1;
  game.players[1].hand = [base + '#1'];
  game.drawPile = [];
  game.discardPile = ['money_2#1', 'money_2#2', 'money_3#1'];
  const result = applyAction(game, { type: 'play_action', playerId: 'p2', cardId: base + '#1' });
  expect(result.error).toBeUndefined();
  expect(result.state.discardPile).toEqual([]);
  expect(resolveSpotlight(game, result.state, 'p1')).toMatchObject({ cardId: base, playerId: 'p2' });
});

it('does not announce a discard combined with a previous play in a single room update', () => {
  const game = makeGame();
  game.turn.phase = 'action';
  game.currentPlayerIndex = 1;
  game.players[1].hand = ['pass_go#1', 'double_rent#1', 'money_1#1', 'money_1#2', 'money_1#3', 'money_1#4', 'money_2#1'];
  const play = applyAction(game, { type: 'play_action', playerId: 'p2', cardId: 'pass_go#1' });
  const ending = applyAction(play.state, { type: 'pass_turn', playerId: 'p2' });
  const discard = applyAction(ending.state, { type: 'discard_card', playerId: 'p2', cardId: 'double_rent#1' });
  expect(discard.error).toBeUndefined();
  expect(resolveSpotlight(game, discard.state, 'p1')).toBeNull();
});
