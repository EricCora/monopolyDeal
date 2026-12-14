import type { Alternative, Estimate } from './types';

export type Outcome = 0 | 1 | null;

const MIN_WORLDS = 16;
const FAMILY_ERROR = 0.05;

/** Invert an exact binomial tail. Sample sizes are capped by the engine. */
function lower(successes: number, n: number, alpha: number): number {
  if (successes === 0) return 0;
  if (successes === n) return alpha ** (1 / n);
  let choose = 1;
  for (let j = 1; j <= successes; j++) choose *= (n + 1 - j) / j;
  let left = 0;
  let right = 1;
  for (let i = 0; i < 32; i++) {
    const p = (left + right) / 2;
    let term = choose * p ** successes * (1 - p) ** (n - successes);
    let tail = term;
    for (let j = successes; j < n && tail < alpha; j++) {
      term *= (n - j) / (j + 1) * p / (1 - p);
      tail += term;
    }
    if (tail < alpha) left = p;
    else right = p;
  }
  return left;
}

function upper(successes: number, n: number, alpha: number): number {
  return 1 - lower(n - successes, n, alpha);
}

export function estimate(outcomes: Outcome[], comparisons = 1): Estimate {
  const n = outcomes.length;
  const wins = outcomes.filter(value => value === 1).length;
  const censored = outcomes.filter(value => value == null).length;
  const alpha = FAMILY_ERROR / (2 * comparisons);
  return {
    percent: n >= MIN_WORLDS && !censored ? Math.round(100 * wins / n) : null,
    low: Math.floor(100 * lower(wins, n, alpha)),
    high: Math.ceil(100 * upper(wins + censored, n, alpha)),
    simulations: n,
    censored,
  };
}

/**
 * Let q = P(the paired winners differ for the viewer) and r = P(gain | differ).
 * The mean change is q (2r - 1). Conditional on the discordant count, gains
 * are binomial. Use exact one-sided bounds on r and both sides of q. This
 * retains the precision of the pairing, including near-perfect agreement.
 */
function pairedLower(gains: number, losses: number, n: number, alpha: number): number {
  const changed = gains + losses;
  const direction = 2 * lower(gains, changed, alpha) - 1;
  const q = direction > 0 ? lower(changed, n, alpha) : upper(changed, n, alpha);
  return q * direction;
}

export function pairedRange(played: Outcome[], other: Outcome[], comparisons: number) {
  // Simultaneous over candidates, both policies and both ends of the interval.
  // Each end uses three one-sided bounds. No independence across moves is assumed.
  const alpha = FAMILY_ERROR / (comparisons * 2 * 2 * 3);
  const n = played.length;
  let gains = 0;
  let losses = 0;
  let possibleGains = 0;
  let possibleLosses = 0;
  let missing = false;
  for (const [i, a] of played.entries()) {
    const b = other[i];
    if (a == null || b == null) missing = true;
    if (a === 0 && b === 1) gains++;
    if (a === 1 && b === 0) losses++;
    if (a !== 1 && b !== 0) possibleGains++;
    if (a !== 0 && b !== 1) possibleLosses++;
  }
  // Worst and best completions of each unfinished pair. No imputed draws,
  // survivor-only means or silent reruns of difficult worlds.
  return {
    delta: n < MIN_WORLDS || missing ? null : Math.round(100 * (gains - losses) / n),
    low: Math.floor(100 * pairedLower(gains, possibleLosses, n, alpha)),
    high: Math.ceil(-100 * pairedLower(losses, possibleGains, n, alpha)),
  };
}

export interface Trials {
  standard: Outcome[];
  pressure: Outcome[];
}

export function compare(label: string, played: Trials, other: Trials, comparisons: number): Alternative {
  const a = pairedRange(played.standard, other.standard, comparisons);
  const b = pairedRange(played.pressure, other.pressure, comparisons);
  const low = Math.min(a.low, b.low);
  const high = Math.max(a.high, b.high);
  const status = a.delta == null || b.delta == null ? 'insufficient'
    : low > 0 ? 'supported'
    : high < 0 ? 'worse'
    : (a.delta * b.delta < 0 && Math.abs(a.delta - b.delta) >= 10)
      || (a.low > 0) !== (b.low > 0) || (a.high < 0) !== (b.high < 0) ? 'sensitive'
    : 'uncertain';
  return { label, estimate: estimate(other.standard, comparisons), delta: a.delta, low, high, status };
}
