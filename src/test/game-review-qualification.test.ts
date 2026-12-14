import { describe, expect, it } from 'vitest';
import { DEFAULT_RULESET, createGame, type GameVariant } from '../engine';
import { qualifyOpening } from '../gameReview/qualification';

function deal(seats: number, variant: GameVariant = 'classic') {
  const players = Array.from({ length: seats }, (_, i) => ({
    id: 'p' + i, name: 'Seat ' + i, controller: i ? 'bot' as const : 'human' as const,
  }));
  return createGame({ variant, players, seed: 770 });
}

describe('Release-study disclosure tiers', () => {
  it('matches all eight frozen cells; a quick preview is the same model as a full detail', () => {
    for (const mode of ['classic', 'no_mercy'] as const) {
      for (const count of [2, 3, 4, 5]) {
        const state = deal(count, mode);
        const expected = mode === 'classic' && count === 2 ? 'conditional' : 'illustrative';
        expect(qualifyOpening(state)).toBe(expected);
        for (const maxAlternatives of [0, 2]) {
          expect(qualifyOpening(state, { maxAlternatives })).toBe(expected);
        }
      }
    }
  });

  it('does not extrapolate standard Easy evidence to custom rules, harder bots or experiments', () => {
    const state = deal(2);
    for (const ruleset of [{ winCompleteSets: 1 }, { maxHandAtEndTurn: 6 }, { maxPlaysPerTurn: 4 }]) {
      expect(qualifyOpening({ ...state, ruleset: { ...DEFAULT_RULESET, ...ruleset } })).toBe('illustrative');
    }
    for (const options of [{ worlds: 48 }, { maxSteps: 512 }, { maxAlternatives: 3 }]) {
      expect(qualifyOpening(state, options)).toBe('illustrative');
    }
    state.players[1].botDifficulty = 'hard';
    expect(qualifyOpening(state)).toBe('illustrative');
  });
});
