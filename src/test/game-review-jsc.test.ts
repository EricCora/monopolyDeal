import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, expect, it, vi } from 'vitest';
import { createGame } from '../engine';
import { structuredClone as isolatedClone } from '../review/jscClone';
import { request } from '../review/host';
import { encodeRecording } from '../review/transport';
import { completedGame } from './game-review-recording';

afterEach(() => vi.unstubAllGlobals());

it('matches the platform clone for mutable lanes, aliases, cross-seat debt and nested pending effects', () => {
  vi.stubGlobal('reviewInterrupted', () => false);
  const state = createGame({ seed: 12, variant: 'no_mercy', players: [
    { id: 'p1', name: 'You' }, { id: 'p2', name: 'Bot', controller: 'bot' },
  ] });
  const [a, b] = state.players;
  const debt = { creditorPlayerId: 'p2', debtorPlayerId: 'p1', amount: 5 };
  a.debts = a.debtsOwed = [debt];
  b.debtChips = b.debtChipsHeld = [debt];
  a.properties.brown.push({ cardId: 'a', assignedColor: 'brown', setId: 'a' });
  state.pending = { kind: 'no_mercy', payload: {
    sourcePlayerId: 'p1', effect: 'redistribute', actionCardId: 'b', redistribution: [{ cardId: 'c' }],
  } };
  state.history = Array(20).fill({ timestamp: 0, type: 'draw', message: '', details: { kind: 'draw', count: 2 } });
  const expected = structuredClone(state);
  const copy = isolatedClone(state);
  expect(copy).toStrictEqual(expected);
  const [x, y] = copy.players;
  expect(x.debts).toBe(x.debtsOwed);
  expect(y.debtChipsHeld).toBe(y.debtChips);
  expect(x.debts![0]).toBe(y.debtChips![0]);
  expect(copy.history[0]).toBe(copy.history[19]);
  x.debts![0].amount = 1;
  x.properties.brown[0].setId = 'changed';
  x.properties.utility.length = 1;
  x.hand.pop();
  y.bank.push('x');
  copy.history[0].message = 'changed';
  if (copy.pending?.kind === 'no_mercy') copy.pending.payload.redistribution![0].cardId = 'd';
  copy.turn.playsUsed++;
  copy.drawPile.pop();
  copy.discardPile.push('discard');
  expect(state).toStrictEqual(expected);
});

it('runs the shipped native script on exactly the same completed payment as the web worker', () => {
  const source = readFileSync('apps/ios/DealKit/Sources/DealStats/GameReview.js', 'utf8');
  const host = runInNewContext(source + '\nDealGameReview', { reviewInterrupted: () => false },
    { contextCodeGeneration: { strings: false, wasm: false }, timeout: 5000 });
  const { log, source: record } = completedGame();
  const opening = encodeRecording(log, record)!;
  for (const index of [null, 27, log.actions.length]) {
    const snapshot = index === null ? opening : null;
    const native = JSON.parse(host.request(snapshot, index));
    expect(native.status).toBe('ready');
    expect(native).toStrictEqual(JSON.parse(request(snapshot, index)));
    if (index === 27) {
      expect(native.detail?.after.simulations).toBeGreaterThan(0);
      expect(native.detail?.after.wins).toBeGreaterThanOrEqual(0);
      expect(native.detail?.after.wins).toBeLessThanOrEqual(native.detail?.after.simulations);
      expect(native.detail?.alternatives.length).toBeGreaterThan(0);
      expect(native.position.index).toBe(27);
    }
    expect(JSON.stringify(native)).not.toMatch(/hotel#2|Ada|p1|p2|drawPile/);
  }
}, 15000);

it('keeps paired evidence for a custom match but never turns it into an accuracy score', () => {
  const { log, source } = completedGame();
  const opening = encodeRecording(log, source)!;
  const preview = JSON.parse(request(opening, 27, true));
  expect(preview.position.index).toBe(27);
  expect(preview.detail).toBeUndefined();
  expect(preview.summary.accuracy).toBeNull();
  const prior = request(null, 27);
  const full = JSON.parse(prior);
  expect(full.position).toEqual(preview.position);
  expect(preview.qualification).toBe('illustrative');
  expect(full.qualification).toBe('illustrative');
  expect(full.summary).toMatchObject({ evaluated: 0, accuracy: null });
  expect(full.detail.alternatives).toContainEqual(expect.objectContaining({
    status: 'worse', estimate: { percent: 0, low: 0, high: 0, simulations: 0, censored: 0 },
  }));
  expect(full.summary.total).toBeGreaterThan(1);
  expect(JSON.parse(request(opening, log.actions.length, true, [prior])).summary).toEqual(full.summary);
  const promoted = JSON.stringify({ ...full, qualification: 'conditional' });
  expect(JSON.parse(request(opening, null, false, [promoted])).status).toBe('unavailable');
  expect(JSON.parse(request(opening, 27, false, [prior])).summary).toEqual(full.summary);
  expect(JSON.parse(request(null, 27)).summary).toEqual(full.summary);
  expect(JSON.parse(request(opening, 27, true, ['not JSON'])).status).toBe('unavailable');
  expect(JSON.parse(request(null, 27)).status).toBe('unavailable');
  expect(JSON.parse(request(opening, null)).summary.evaluated).toBe(0);
});

it('restores a qualified score across worker resets without double-counting the same prompt', () => {
  const { log, source } = completedGame(3, 8);
  const opening = encodeRecording(log, source)!;
  const list = JSON.parse(request(opening, null));
  expect(list.qualification).toBe('conditional');
  const index = log.actions.length - 1;
  const preview = JSON.parse(request(null, index, true));
  expect(preview.summary.evaluated).toBe(0);
  const prior = request(null, index);
  const full = JSON.parse(prior);
  expect(full.position).toEqual(preview.position);
  expect(full.detail.after).toMatchObject({ percent: 100, simulations: 0 }); // Wins immediately.
  expect(full.detail.alternatives.every((a: { status: string }) => a.status === 'worse')).toBe(true);
  expect(full.summary).toMatchObject({ evaluated: 1, total: list.decisions.length, accuracy: 100 });
  expect(JSON.parse(request(opening, log.actions.length, true, [prior])).summary).toEqual(full.summary);
  expect(JSON.parse(request(null, index)).summary).toEqual(full.summary);
  expect(JSON.parse(request(opening, null)).summary.evaluated).toBe(0);
}, 15000);
