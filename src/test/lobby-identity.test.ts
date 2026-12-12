import { describe, expect, it } from 'vitest';
import {
  createRoom, disconnectRoomSeat, joinRoom, leaveRoom, reconnectRoom, renameRoomPlayer,
  roomView, setRoomReady, startRoom,
} from '../../apps/server/src/gameService';
import { createMemoryTurnStore, handleTurnRoomRequest } from '../../apps/server/src/turnRooms';

function setup() {
  const { room, session: host } = createRoom(new Map(), 'Eric');
  const guest = joinRoom(room, 'Ana');
  for (const seat of [host, guest]) setRoomReady(room, seat.playerId, seat.sessionToken, true);
  const names = (seat = host) => roomView(room, seat.playerId, seat.sessionToken).players.map(p => p.name);
  const rename = (seat: typeof host, name: string, revision = room.revision) =>
    renameRoomPlayer(room, seat.playerId, seat.sessionToken, name, revision);
  return { room, host, guest, names, rename };
}

describe('the lobby name belongs to the seat, not the other way around', () => {
  it('synchronizes both names without resetting order, host or readiness; freezes them at start', () => {
    const { room, host, guest, names, rename } = setup();
    const revision = room.revision;
    rename(host, '  E  ');
    rename(guest, 'e');
    expect(names(host)).toEqual(['E', 'e (2)']);
    expect(names(guest)).toEqual(names(host));
    expect(room.revision).toBe(revision + 2);
    expect(room.hostPlayerId).toBe(host.playerId);
    expect(room.players.map(p => [p.id, p.ready])).toEqual([[host.playerId, true], [guest.playerId, true]]);
    startRoom(room, host.playerId, host.sessionToken, 55);
    expect(() => rename(guest, 'Late')).toThrow('room_started');
    expect(room.game?.players.map(p => p.name)).toEqual(['E', 'e (2)']);
  });

  it('rejects invalid and stale edits, avoids empty mutations and applies the room length limit', () => {
    const { room, guest, names, rename } = setup();
    const revision = room.revision;
    expect(() => rename(guest, '   ')).toThrow('invalid_payload');
    expect(() => rename(guest, 'Changed', revision - 1)).toThrow('revision_conflict');
    rename(guest, 'Ana');
    expect(room.revision).toBe(revision);
    expect(names()).toEqual(['Eric', 'Ana']);
    rename(guest, 'x'.repeat(30));
    expect(names()[1]).toBe('x'.repeat(28));
  });

  it.each([true, false])('accepts repeated reclaims of the same seat (disconnected: %s), then releases it for good', (offline) => {
    const { room, guest, names, rename } = setup();
    if (offline) disconnectRoomSeat(room, guest.playerId, guest.sessionToken);
    const resume = () => reconnectRoom(room, guest.playerId, guest.sessionToken);
    rename(resume(), 'Anna');
    expect(resume().playerId).toBe(guest.playerId);
    expect(names()).toEqual(['Eric', 'Anna']);
    if (offline) disconnectRoomSeat(room, guest.playerId, guest.sessionToken);
    leaveRoom(room, guest.playerId, guest.sessionToken, undefined, { abandon: true });
    expect(names()).toEqual(['Eric']);
    const replacement = joinRoom(room, 'V');
    expect(replacement.sessionToken).not.toBe(guest.sessionToken);
    expect(names(replacement)).toEqual(['Eric', 'V']);
  });

  it('updates the next lobby roster, not the completed game, and hides people who left', () => {
    const { room, host, guest, names, rename } = setup();
    startRoom(room, host.playerId, host.sessionToken, 55);
    room.game!.winnerId = host.playerId;
    room.game!.turn.phase = 'finished';
    room.status = 'finished';
    rename(guest, 'Anna');
    expect(names()).toEqual(['Eric', 'Anna']);
    expect(room.game?.players[1].name).toBe('Ana');
    leaveRoom(room, guest.playerId, guest.sessionToken, undefined, { abandon: true });
    expect(names()).toEqual(['Eric']);
    joinRoom(room, 'V');
    expect(names()).toEqual(['Eric', 'V']);
  });

  it('also saves a turn-room rename for both players on refresh', async () => {
    const store = createMemoryTurnStore();
    const path = '/api/multiplayer/rooms';
    const post = (suffix: string, body: Record<string, unknown>) =>
      handleTurnRoomRequest({ method: 'POST', path: path + suffix, query: {}, body }, store);
    const host = (await post('', { playerName: 'Eric' })).json as Record<string, string>;
    const code = '/' + host.roomCode;
    const guest = (await post(code + '/join', { playerName: 'Ana' })).json as Record<string, string>;
    expect((await post(code + '/name', { ...guest, name: 'Anna' })).status).toBe(200);
    for (const seat of [guest, host]) {
      const state = await handleTurnRoomRequest({ method: 'GET', path: path + code + '/state', query: seat, body: {} }, store);
      expect(state.json).toMatchObject({ players: [{ name: 'Eric' }, { name: 'Anna' }] });
    }
  });
});
