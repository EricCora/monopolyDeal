import { describe, expect, it } from 'vitest';
import { getNextPrompt } from '../../src/engine';
import { forecast } from './benchmark';
import { difference, loss, pairedEvidence, randomStream, reliability, type Pair } from './metrics';
import { exactComparisons, toyGames } from './oracle';
import { laterPrivacy } from './privacy';
import { privacyCases } from './recordings';
import { advance, choose, grid, observation, opening, sampleWorld } from './synthetic';
import { reviewGame } from '../../src/gameReview';

describe('independent Game Review controls', () => {
  it('rejects strategy fusion: a hidden guess loses to 75% even when revealing the outcome would win', () => {
    expect(toyGames()).toEqual({ safe: 0.75, blind: 0.5, revealed: 1, posterior: 1, regret: 0.25, censored: [-0.2, 0.2] });
  });

  it('scores the whole winner distribution, including unfinished games, without clipping impossibilities', () => {
    const row = { viewer: 0, probabilities: [0.25, 0.5, 0.25], outcome: 2 };
    const result = loss(row);
    expect(result.brier).toBeCloseTo(0.875);
    expect(result.viewerBrier).toBe(0.0625);
    expect(result.logLoss).toBeCloseTo(Math.log(4));
    expect(() => loss({ ...row, probabilities: [0.5, 0.5, 0] })).toThrow();
    expect(() => loss({ ...row, probabilities: [0.2, 0.2, 0.2] })).toThrow();
    expect(reliability([{ ...row, probabilities: [0, 0, 1] }, { ...row, outcome: 0, probabilities: [1, 0, 0] }]).ece).toBe(0);
    expect(forecast([1, 2], 0, 0.2)).toEqual([0.4, 0.4, 0.2]);
    const pair = { reference: row, candidate: { ...row, probabilities: [0, 0, 1] } };
    expect(difference([[pair]]).brier.interval).toEqual([-0.875, -0.875]);
    expect(() => difference([[{ ...pair, candidate: { ...row, outcome: 1 } }]])).toThrow();
  });

  it('withholds small, incomplete and policy-dependent comparisons even for an appealing point estimate', () => {
    const wins = Array<Pair>(64).fill([0, 1]);
    const loss = Array<Pair>(64).fill([1, 0]);
    expect(pairedEvidence([wins, wins], 2).status).toBe('supported');
    expect(pairedEvidence([wins, loss], 2).status).toBe('sensitive');
    expect(pairedEvidence([wins, Array<Pair>(64).fill([null, 1])], 2).status).toBe('insufficient');
    expect(pairedEvidence([wins.slice(0, 3), wins.slice(0, 3)], 2).status).toBe('insufficient');
  });

  it('integrates exact paired outcomes under the null, a rare improvement and a certain win', () => {
    const rows = exactComparisons(24);
    for (const row of rows) {
      expect(row.covered).toBeGreaterThanOrEqual(0.95);
      if (row.gain === row.loss) expect(row.supported + row.worse).toBeLessThan(0.05);
    }
    expect(rows.at(-1)!.supported).toBeCloseTo(1);
    expect(rows.at(-2)!.supported).toBeGreaterThan(rows[4].supported);
  });

  it('generates a fresh compatible allocation from only a masked prompt for every seat count and variant', () => {
    for (const cell of grid) {
      const initial = opening(cell, 'control', 2001, 0);
      const state = advance(initial, choose(initial, 0, 'easy', randomStream(123)));
      const actor = state.players[0].id;
      expect(getNextPrompt(state).kind).toBe('main');
      const view = observation(state, actor);
      const other = structuredClone(state);
      [other.players[1].hand[0], other.drawPile[0]] = [other.drawPile[0], other.players[1].hand[0]];
      const a = sampleWorld(view, actor, randomStream(13));
      const b = sampleWorld(observation(other, actor), actor, randomStream(13));
      expect(a).toEqual(b);
      expect(a.players[0].hand).toEqual(state.players[0].hand);
      const inventory = [...a.players.flatMap(p => p.hand), ...a.drawPile];
      expect(new Set(inventory).size).toBe(inventory.length);
      expect(a.drawPile).not.toEqual(state.drawPile);
      const corrupt = structuredClone(view);
      corrupt.players[0].hand[1] = corrupt.players[0].hand[0];
      expect(() => sampleWorld(corrupt, actor, randomStream(13))).toThrow();
    }
  });

  it('perturbs only future draws even after an unnamed draw in a debt resolution', () => {
    // The second three-player No Mercy prefix has such a draw before a counter.
    // Reversing the consumed cards as well invalidates its recorded response.
    const controls = laterPrivacy(2);
    expect(controls).toHaveLength(grid.length);
    for (const cell of controls) {
      expect(cell.paired).toBe(2);
      expect(cell.botChecks).toBe(4);
    }
  }, 15000);

  it('accepts independently generated finished logs, not their unfinished prefixes, for review', () => {
    const [first, second] = privacyCases(grid[0], 0)!;
    const options = { worlds: 2, maxSteps: 3, maxAlternatives: 1 };
    const result = reviewGame({ ...first, options });
    expect(result.status).toBe('ready');
    expect(result).toEqual(reviewGame({ ...second, options }));
    expect(result.detail?.after.percent).toBeNull();
    expect(result.detail?.alternatives[0].status).toBe('insufficient');
    expect(reviewGame({ ...first, log: { ...first.log, actions: first.log.actions.slice(0, 3) }, options }).status)
      .toBe('unavailable');
  });
});
