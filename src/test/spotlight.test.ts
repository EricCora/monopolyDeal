import { describe, expect, it } from 'vitest';
import { createGame } from '../engine';
import { resolveSpotlight } from '../ui/table/spotlight';
import type { GameVariant } from '../cards/catalog';
import type { GameState } from '../engine/types';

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
});
