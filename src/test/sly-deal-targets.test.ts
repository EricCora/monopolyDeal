import { describe, expect, it } from 'vitest';
import {
  applyRoomAction, createRoom, joinRoom, roomView, setRoomReady, startRoom,
} from '../../apps/server/src/gameService.ts';
import { countCompleteSets } from '../engine/core';

describe('Sly Deal in a four-seat live room', () => {
  it('includes the last eligible rival once, even with two stealable groups', () => {
    const { room, session } = createRoom(new Map(), 'You');
    const guests = ['Sterling', 'Brooklyn', 'Ada'].map(name => joinRoom(room, name));
    for (const seat of [session, ...guests]) setRoomReady(room, seat.playerId, seat.sessionToken, true);
    startRoom(room, session.playerId, session.sessionToken);
    const game = room.game!;
    game.turnCount = 5;
    game.currentPlayerIndex = 0;
    game.turn = { phase: 'action', playsUsed: 1, doubleRentMultiplier: 1, endingTurn: false };
    const [me, first, second, last] = game.players;
    me.hand = ['sly_deal#1'];
    me.properties.orange = [{ cardId: 'orange_1#1', assignedColor: 'orange' }];
    // Two any-color wilds fill the slots but don't complete the set.
    first.properties.dark_blue = ['wild_all#1', 'wild_all#2'].map(cardId => ({ cardId, assignedColor: 'dark_blue' }));
    second.properties.red = [{ cardId: 'red_1#1', assignedColor: 'red' }];
    last.properties.dark_blue = [{ cardId: 'dark_blue_1#1', assignedColor: 'dark_blue' }];
    last.properties.yellow = [{ cardId: 'yellow_1#1', assignedColor: 'yellow' }];
    expect(countCompleteSets(first)).toBe(0);

    const choices = () => roomView(room, session.playerId, session.sessionToken).legalActions
      .filter(({ action }) => 'cardId' in action && action.cardId === 'sly_deal#1');
    expect(choices().map(({ targetPlayerId }) => targetPlayerId ?? 'bank'))
      .toEqual(['bank', first.id, second.id, last.id]);
    // A genuine complete lane is protected, without shifting the remaining IDs.
    first.properties.dark_blue[0].cardId = 'dark_blue_1#2';
    expect(choices().map(({ targetPlayerId }) => targetPlayerId ?? 'bank'))
      .toEqual(['bank', second.id, last.id]);
    const play = choices().find(option => option.targetPlayerId === last.id)!;
    applyRoomAction(room, session.playerId, session.sessionToken, play.action);
    expect(room.game!.pending).toMatchObject({ kind: 'counter', payload: { targetPlayerId: last.id } });
    expect(choices()).toEqual([]);
  });
});
