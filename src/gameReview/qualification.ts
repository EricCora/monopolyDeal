import { DEFAULT_RULESET, ruleset, type GameState, type GameVariant } from '../engine';
import type { ReviewOptions, ReviewQualification } from './types';

/**
 * Release table: see docs/game-review/validation.md for the predeclared
 * held-out checks. A new method/budget does not inherit prior qualification.
 * Do not pool a failing seat count into an apparently successful average.
 */
const qualification: Record<GameVariant, Record<number, ReviewQualification>> = {
  classic: { 2: 'conditional', 3: 'illustrative', 4: 'illustrative', 5: 'illustrative' },
  no_mercy: { 2: 'illustrative', 3: 'illustrative', 4: 'illustrative', 5: 'illustrative' },
};

export function qualifyOpening(initial: GameState, options?: ReviewOptions): ReviewQualification {
  const tier = initial.variant && qualification[initial.variant]?.[initial.players.length];
  if (!tier || tier === 'withhold') return 'withhold';
  const rules = ruleset(initial);
  if (rules.winCompleteSets !== DEFAULT_RULESET.winCompleteSets
    || rules.maxHandAtEndTurn !== DEFAULT_RULESET.maxHandAtEndTurn
    || rules.maxPlaysPerTurn !== DEFAULT_RULESET.maxPlaysPerTurn
    || initial.players.some(player => player.botDifficulty === 'hard')
    || options?.worlds !== undefined || options?.maxSteps !== undefined
    || (options?.maxAlternatives !== undefined && ![0, 2].includes(options.maxAlternatives))) return 'illustrative';
  return tier;
}
