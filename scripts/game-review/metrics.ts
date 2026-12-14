// Only aggregate synthetic forecasts leave the benchmark. No storage or game imports.
export function requireCondition(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function mean(values: number[]): number {
  requireCondition(values.length > 0, 'Empty sample');
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

// A deterministic Mulberry32 stream for experiments, separate from the game shuffler.
export function randomStream(key: number) {
  let state = key >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let x = Math.imul(state ^ (state >>> 15), 1 | state);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export function percentile(values: number[], p: number) {
  requireCondition(values.length && p > 0 && p <= 1, 'Invalid percentile');
  return [...values].sort((a, b) => a - b)[Math.ceil(p * values.length) - 1];
}

export function latency(values: number[]) {
  return {
    n: values.length,
    p50Ms: percentile(values, 0.5),
    p95Ms: percentile(values, 0.95),
    p99Ms: percentile(values, 0.99),
    maxMs: percentile(values, 1),
  };
}

export function wilson(successes: number, total: number): [number, number] {
  requireCondition(Number.isInteger(total) && total > 0 && Number.isInteger(successes)
    && successes >= 0 && successes <= total, 'Invalid proportion');
  const z = 1.96;
  const p = successes / total;
  const scale = 1 + z ** 2 / total;
  const center = (p + z ** 2 / (2 * total)) / scale;
  const radius = z * Math.sqrt(p * (1 - p) / total + z ** 2 / (4 * total ** 2)) / scale;
  return [Math.max(0, center - radius), Math.min(1, center + radius)];
}

export interface Forecast {
  probabilities: number[];
  outcome: number;
  viewer: number;
}

// Use the full categorical Brier convention, including the unfinished class.
// The benchmark predictors assign nonzero mass to every category by construction.
export function loss({ probabilities, outcome, viewer }: Forecast) {
  requireCondition(probabilities.length >= 2 && probabilities.every(p => Number.isFinite(p) && p >= 0 && p <= 1)
    && Math.abs(probabilities.reduce((a, b) => a + b, 0) - 1) < 1e-9
    && Number.isInteger(outcome) && probabilities[outcome] > 0
    && Number.isInteger(viewer) && probabilities[viewer] != null, 'Invalid forecast or zero likelihood');
  return {
    brier: probabilities.reduce((s, p, i) => s + (p - Number(i === outcome)) ** 2, 0),
    logLoss: -Math.log(probabilities[outcome]),
    viewerBrier: (probabilities[viewer] - Number(viewer === outcome)) ** 2,
  };
}

export function reliability(rows: Forecast[]) {
  requireCondition(rows.length > 0, 'No forecasts to calibrate');
  const bins = Array.from({ length: 5 }, (_, i) => {
    const bin = rows.filter(row => Math.min(4, Math.floor(5 * row.probabilities[row.viewer])) === i);
    const n = bin.length;
    if (!n) return null;
    const wins = bin.filter(row => row.outcome === row.viewer).length;
    const predicted = mean(bin.map(row => row.probabilities[row.viewer]));
    return { n, predicted, observed: wins / n, wilson95: wilson(wins, n) };
  });
  const ece = bins.reduce((sum, b) => sum + (b ? b.n * Math.abs(b.predicted - b.observed) : 0), 0) / rows.length;
  return { ece, bins };
}

export function score(rows: Forecast[]) {
  const losses = rows.map(loss);
  return {
    n: rows.length,
    brier: mean(losses.map(l => l.brier)),
    logLoss: mean(losses.map(l => l.logLoss)),
    viewerBrier: mean(losses.map(l => l.viewerBrier)),
    ...reliability(rows),
  };
}

export interface Comparison {
  reference: Forecast;
  candidate: Forecast;
}

// Resample whole paired deals within each cell. Keep the two forecasts and both losses together.
export function difference(strata: Comparison[][], families = 1) {
  requireCondition(strata.length > 0 && strata.every(group => group.length > 0), 'Missing comparison stratum');
  const groups = strata.map(group => group.map(({ reference, candidate }) => {
    requireCondition(reference.viewer === candidate.viewer && reference.outcome === candidate.outcome
      && reference.probabilities.length === candidate.probabilities.length, 'Unpaired forecasts');
    const ref = loss(reference);
    const test = loss(candidate);
    return [test.brier - ref.brier, test.logLoss - ref.logLoss];
  }));
  const n = groups.flat().length;
  const random = randomStream(0x626f6f74);
  const brier: number[] = [];
  const log: number[] = [];
  const resamples = families > 1 ? 32768 : 4096;
  for (let b = 0; b < resamples; b++) {
    let db = 0;
    let dl = 0;
    for (const group of groups) {
      for (let i = 0; i < group.length; i++) {
        const row = group[Math.floor(random() * group.length)];
        db += row[0];
        dl += row[1];
      }
    }
    brier.push(db / n);
    log.push(dl / n);
  }
  const summary = (values: number[], column: number) => ({
    mean: mean(groups.flat().map(pair => pair[column])),
    interval: [percentile(values, 0.025 / families), percentile(values, 1 - 0.025 / families)],
  });
  return { n, brier: summary(brier, 0), logLoss: summary(log, 1) };
}

// Each row within a model is one independent hidden world, shared by both actions.
// null is unresolved. Use extreme possible win/loss assignments in opposite directions.
type Result = 0 | 1 | null;
export type Pair = [played: Result, alternative: Result];

export function pairedEvidence(models: Pair[][], alternatives: number) {
  requireCondition(Number.isInteger(alternatives) && alternatives > 0 && models.length >= 2, 'Missing comparisons');
  const n = models[0].length;
  requireCondition(n > 0 && models.every(pairs => pairs.length === n
    && pairs.every(pair => pair.length === 2 && pair.every(x => x === 0 || x === 1 || x === null))), 'Invalid pairs');
  // Hoeffding for differences in [-1,1]. Union bound across models, candidates and both tails.
  const radius = Math.sqrt(2 * Math.log(2 * alternatives * models.length / 0.05) / n);
  const evidence = models.map(pairs => {
    const lower = mean(pairs.map(([a, b]) => (b ?? 0) - (a ?? 1)));
    const upper = mean(pairs.map(([a, b]) => (b ?? 1) - (a ?? 0)));
    return {
      lower: Math.max(-1, lower - radius),
      upper: Math.min(1, upper + radius),
      possible: [lower, upper],
      censor: Math.max(...[0, 1].map(arm => pairs.filter(pair => pair[arm] === null).length / n)),
    };
  });
  const low = Math.min(...evidence.map(e => e.lower));
  const high = Math.max(...evidence.map(e => e.upper));
  const min = Math.min(...evidence.map(e => e.possible[0]));
  const max = Math.max(...evidence.map(e => e.possible[1]));
  const status = n < 24 || evidence.some(e => e.censor > 0.1) ? 'insufficient'
    : max - min > 0.15 + 1e-12 || (min < 0 && max > 0) ? 'sensitive'
    : low > 0.05 ? 'supported' : high < -0.05 ? 'worse' : 'uncertain';
  return { n, low, high, status, evidence };
}
