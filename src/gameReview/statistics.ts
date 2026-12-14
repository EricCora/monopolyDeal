import type { Alternative, Estimate } from './types';

export type Terminal = 0 | 1;
export type Outcome = Terminal | null;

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

// Jeffreys' binomial posterior mean. Keep rounded finite samples visibly
// distinct from a known final result, even at the largest allowed budget.
function displayedRate(wins: number, n: number): number {
  return Math.max(1, Math.min(99, Math.round(100 * (wins + 0.5) / (n + 1))));
}

/** An exact outcome requires a public terminal proof, never a sample threshold. */
export function estimate(outcomes: Outcome[], comparisons = 1, terminal?: Terminal): Estimate {
  if (terminal !== undefined) {
    const percent = 100 * terminal;
    return { percent, low: percent, high: percent, simulations: 0, censored: 0 };
  }
  const n = outcomes.length;
  const wins = outcomes.filter(value => value === 1).length;
  const censored = outcomes.filter(value => value == null).length;
  const alpha = FAMILY_ERROR / (2 * comparisons);
  const complete = n >= MIN_WORLDS && !censored;
  return {
    percent: complete ? displayedRate(wins, n) : null,
    ...(complete ? { wins } : {}),
    low: Math.floor(100 * lower(wins, n, alpha)),
    high: Math.ceil(100 * upper(wins + censored, n, alpha)),
    simulations: n,
    censored,
  };
}

/**
 * Test a lower bound m for E[D] on paired outcomes D ∈ {-1, 0, 1}.
 * Under H0: E[D] ≤ m, every factor 1 - t + t(D + 1)/(m + 1) has
 * expectation ≤ 1 and is nonnegative. The mean of six fixed products
 * therefore also has expectation ≤ 1. Invert Markov's inequality using
 * bisection, retaining the conservative end. No asymptotic normality,
 * estimated variance, or independence between the two actions is needed.
 */
const stakes = [1 / 16, 1 / 8, 1 / 4, 1 / 2, 3 / 4, 1];

function pairedLower(gains: number, losses: number, n: number, alpha: number): number {
  const ties = n - gains - losses;
  let left = -1;
  let right = 1;
  for (let i = 0; i < 30; i++) {
    const m = (left + right) / 2;
    let sum = 0;
    for (const t of stakes) {
      if (t === 1 && losses > 0) continue;
      const factor = t / (1 + m);
      sum += (1 - t + 2 * factor) ** gains * (1 - t + factor) ** ties * (1 - t) ** losses;
    }
    if (sum * alpha >= stakes.length) left = m;
    else right = m;
  }
  return left;
}

export function pairedRange(played: Outcome[], other: Outcome[], comparisons: number) {
  // Simultaneous over candidates, both policies and both ends of the interval.
  const alpha = FAMILY_ERROR / (comparisons * 2 * 2);
  const n = played.length;
  let playedWins = 0;
  let otherWins = 0;
  let gains = 0;
  let losses = 0;
  let possibleGains = 0;
  let possibleLosses = 0;
  let missing = false;
  for (const [i, a] of played.entries()) {
    const b = other[i];
    if (a == null || b == null) missing = true;
    if (a === 1) playedWins++;
    if (b === 1) otherWins++;
    if (a === 0 && b === 1) gains++;
    if (a === 1 && b === 0) losses++;
    if (a !== 1 && b !== 0) possibleGains++;
    if (a !== 0 && b !== 1) possibleLosses++;
  }
  // Worst and best completions of each unfinished pair. No imputed draws,
  // survivor-only means or silent reruns of difficult worlds.
  return {
    delta: n < MIN_WORLDS || missing ? null : displayedRate(otherWins, n) - displayedRate(playedWins, n),
    low: Math.floor(100 * pairedLower(gains, possibleLosses, n, alpha)),
    high: Math.ceil(-100 * pairedLower(losses, possibleGains, n, alpha)),
  };
}

export interface Trials {
  standard: Outcome[];
  pressure: Outcome[];
  terminal?: Terminal;
}

/**
 * With one deterministic branch the difference is a shift/reflection of a
 * single binomial rate. Invert it directly, with the same family allocation
 * that the paired comparison would have received. Two proofs require no MC.
 */
export function comparisonRange(played: Trials, other: Trials, policy: 'standard' | 'pressure', comparisons: number) {
  if (played.terminal === undefined && other.terminal === undefined) {
    return pairedRange(played[policy], other[policy], comparisons);
  }
  const a = estimate(played[policy], 2 * comparisons, played.terminal);
  const b = estimate(other[policy], 2 * comparisons, other.terminal);
  return {
    delta: a.percent === null || b.percent === null ? null : b.percent - a.percent,
    low: b.low - a.high,
    high: b.high - a.low,
  };
}

export function compare(label: string, played: Trials, other: Trials, comparisons: number): Alternative {
  const a = comparisonRange(played, other, 'standard', comparisons);
  const b = comparisonRange(played, other, 'pressure', comparisons);
  const low = Math.min(a.low, b.low);
  const high = Math.max(a.high, b.high);
  const status = a.delta == null || b.delta == null ? 'insufficient'
    : low > 0 ? 'supported'
    : high < 0 ? 'worse'
    : (a.delta * b.delta < 0 && Math.abs(a.delta - b.delta) >= 10)
      || (a.low > 0) !== (b.low > 0) || (a.high < 0) !== (b.high < 0) ? 'sensitive'
    : 'uncertain';
  return { label, estimate: estimate(other.standard, comparisons, other.terminal), delta: status === 'insufficient' ? null : a.delta, low, high, status };
}
