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

it('keeps previews comparable, restores scored choices on seek, and never scores them twice', () => {
  const { log, source } = completedGame();
  const opening = encodeRecording(log, source)!;
  const preview = JSON.parse(request(opening, 27, true));
  expect(preview.position.index).toBe(27);
  expect(preview.detail).toBeUndefined();
  expect(preview.summary.accuracy).toBeNull();
  const prior = request(null, 27);
  const full = JSON.parse(prior);
  expect(full.position).toEqual(preview.position);
  // An uncertain improvement still contributes its estimated uplift to
  // descriptive accuracy. Compare the arithmetic, not a tuned seed score.
  const available = full.detail.alternatives.map((a: { delta: number }) => a.delta);
  expect(available.every(Number.isInteger)).toBe(true);
  expect(full.summary).toMatchObject({ evaluated: 1, accuracy: 100 - Math.max(0, ...available) });
  expect(full.detail.alternatives).toContainEqual(expect.objectContaining({
    status: 'worse', estimate: { percent: 0, low: 0, high: 0, simulations: 0, censored: 0 },
  }));
  expect(full.summary.total).toBeGreaterThan(1);
  expect(JSON.parse(request(opening, log.actions.length, true, [prior])).summary).toEqual(full.summary);
  expect(JSON.parse(request(null, 27)).summary).toEqual(full.summary);
  expect(JSON.parse(request(opening, 27, true, ['not JSON'])).status).toBe('unavailable');
  expect(JSON.parse(request(null, 27)).status).toBe('unavailable');
  expect(JSON.parse(request(opening, null)).summary.evaluated).toBe(0);
});
