import { describe, expect, it } from 'vitest';
import { createMemoryTurnStore, handleTurnRoomRequest, type TurnRoomStore } from '../../apps/server/src/turnRooms';

// Vercel Blob's free plan allows 2,000 writes a month across every turn-by-turn room, so a
// request that changes nothing must not save.

function countingStore(): TurnRoomStore & { saves: number } {
  const inner = createMemoryTurnStore();
  const store = {
    saves: 0,
    load: inner.load.bind(inner),
    remove: inner.remove.bind(inner),
    async save(...args: Parameters<TurnRoomStore['save']>) {
      store.saves += 1;
      return inner.save(...args);
    },
  };
  return store;
}

const post = (path: string, body: Record<string, unknown> = {}) => ({ method: 'POST', path: `/api/multiplayer/rooms${path}`, query: {}, body });

async function setup(start: boolean) {
  const store = countingStore();
  const host = (await handleTurnRoomRequest(post('', { playerName: 'Ann' }), store)).json as { roomCode: string; playerId: string; sessionToken: string };
  const code = host.roomCode;
  const guest = (await handleTurnRoomRequest(post(`/${code}/join`, { playerName: 'Bob' }), store)).json as { playerId: string; sessionToken: string };
  const seat = (who: { playerId: string; sessionToken: string }) => ({ playerId: who.playerId, sessionToken: who.sessionToken });
  if (start) {
    await handleTurnRoomRequest(post(`/${code}/ready`, { ...seat(host), ready: true }), store);
    await handleTurnRoomRequest(post(`/${code}/ready`, { ...seat(guest), ready: true }), store);
    expect((await handleTurnRoomRequest(post(`/${code}/start`, seat(host)), store)).status).toBe(200);
  }
  return { store, code, host: seat(host), guest: seat(guest) };
}

describe('turn-by-turn rooms skip saves that change nothing', () => {
  it.each([
    ['preset', { presetId: 'fast' }],
    ['variant', { variant: 'no_mercy' }],
  ])('saves a changed %s once and acknowledges the repeated selection', async (operation, selection) => {
    const { store, code, host, guest } = await setup(false);
    const before = store.saves;
    const request = post(`/${code}/${operation}`, { ...host, ...selection });
    expect((await handleTurnRoomRequest(request, store)).status).toBe(200);
    expect(store.saves).toBe(before + 1);
    expect((await handleTurnRoomRequest(request, store)).status).toBe(200);
    expect(store.saves).toBe(before + 1);
    expect((await handleTurnRoomRequest(post(`/${code}/${operation}`, { ...guest, ...selection }), store)).status).toBe(400);
    expect(store.saves).toBe(before + 1);
  });

  it('closing the app mid-match answers ok without writing', async () => {
    const { store, code, guest } = await setup(true);
    const before = store.saves;
    const response = await handleTurnRoomRequest(post(`/${code}/leave`, { ...guest, abandon: false }), store);
    expect(response.status).toBe(200);
    expect(store.saves).toBe(before);
  });

  it('still saves when leaving does change the room', async () => {
    const lobby = await setup(false);
    let before = lobby.store.saves;
    await handleTurnRoomRequest(post(`/${lobby.code}/leave`, { ...lobby.guest, abandon: false }), lobby.store);
    expect(lobby.store.saves).toBe(before + 1);

    const active = await setup(true);
    before = active.store.saves;
    await handleTurnRoomRequest(post(`/${active.code}/leave`, { ...active.guest, abandon: true }), active.store);
    expect(active.store.saves).toBe(before + 1);
  });

  it('still says the room is gone when it is', async () => {
    const { store, guest } = await setup(true);
    const response = await handleTurnRoomRequest(post('/ZZZZZZ/leave', { ...guest, abandon: false }), store);
    expect(response.status).toBe(404);
  });
});
