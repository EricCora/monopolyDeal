import { difference, latency, loss, mean, percentile, randomStream, requireCondition, score, type Forecast } from './metrics';
import { followUp, grid, horizon, observationCase, play, sampleWorld, strength } from './synthetic';
import type { GameState } from '../../src/engine';

type Observed = Exclude<ReturnType<typeof observationCase>, string>;
type Outcomes = Pick<Observed, 'short' | 'long'>;
interface Example extends Outcomes { features: number[]; viewer: number }
type Limit = 'short' | 'long';
interface Row { naive: Forecast; board: Forecast; simulation?: Forecast }

export function forecast(features: number[], coefficient: number, uncompleted: number) {
  const max = Math.max(...features);
  const weights = features.map(x => Math.exp(coefficient * (x - max)));
  const sum = weights.reduce((a, b) => a + b, 0);
  return [...weights.map(w => w * (1 - uncompleted) / sum), uncompleted];
}

// One coefficient fitted across all development cells, for who wins conditional on a finish.
// The probability of no finish is estimated separately per cell and per command horizon.
function fit(cells: Example[][]) {
  const all = cells.flat().filter(item => item.long < item.features.length);
  const logLoss = (c: number) => mean(all.map(x => loss({
    outcome: x.long, viewer: x.viewer, probabilities: forecast(x.features, c, 0),
  }).logLoss));
  return [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2].reduce((best, c) => logLoss(c) < logLoss(best) ? c : best);
}

export function rollouts(view: GameState, viewer: number, serial: number, worlds: number) {
  const start = performance.now();
  const actor = view.players[viewer].id;
  const easy = Array<number>(view.players.length + 1).fill(0);
  const runnerUp = [...easy];
  const times: number[] = [];
  let commands = 0;
  const deal = randomStream(3000000 + serial);
  for (let j = 0; j < worlds; j++) {
    const world = sampleWorld(view, actor, deal);
    for (const policy of ['easy', 'runnerUp'] as const) {
      const t = performance.now();
      const trial = play(world, viewer, policy, randomStream(4000000 + serial * 100 + j), horizon);
      times.push(performance.now() - t);
      const counts = policy === 'easy' ? easy : runnerUp;
      counts[trial.outcome]++;
      commands += trial.steps;
    }
  }
  return { easy, runnerUp, commands, times, elapsed: performance.now() - start,
    gap: Math.abs(easy[viewer] - runnerUp[viewer]) / worlds };
}

function addCounts(counts: number[][]) {
  return counts[0].map((_, i) => counts.reduce((sum, row) => sum + row[i], 0));
}

function speed(batch: ReturnType<typeof rollouts>[]) {
  const wall = batch.reduce((total, row) => total + row.elapsed, 0);
  const times = batch.flatMap(x => x.times);
  return {
    prompts: latency(batch.map(x => x.elapsed)), trials: latency(times),
    trialsPerSecond: times.length * 1000 / wall,
    commandsPerSecond: batch.reduce((total, x) => total + x.commands, 0) * 1000 / wall,
    meanModelGap: mean(batch.map(x => x.gap)), p90ModelGap: percentile(batch.map(x => x.gap), 0.9),
    above15Points: batch.filter(x => x.gap > 0.15).length,
  };
}

function comparison(groups: Row[][], method: 'board' | 'simulation') {
  return difference(groups.map(rows => rows.map(row => {
    const candidate = row[method];
    requireCondition(candidate, 'Missing candidate');
    return { reference: row.naive, candidate };
  })));
}

function report(groups: Row[][]) {
  const all = groups.flat();
  return {
    naive: score(all.map(x => x.naive)), board: score(all.map(x => x.board)),
    boardMinusNaive: comparison(groups, 'board'),
    ...(all.every(x => x.simulation) ? {
      simulation: score(all.map(x => x.simulation!)), simulationMinusNaive: comparison(groups, 'simulation'),
    } : {}),
    viewerByDeadline: all.filter(x => x.naive.viewer === x.naive.outcome).length,
    unfinished: all.filter(x => x.naive.outcome === x.naive.probabilities.length - 1).length,
  };
}

function observedCounts(rows: Row[]) {
  return rows[0].naive.probabilities.map((_, index) => rows.filter(r => r.naive.outcome === index).length);
}

function attrition() { return { earlyFinish: 0, noPrompt: 0 }; }

export const design = { development: 24, test: 64, simulated: 16, worlds: 6 };
export const smoke = { development: 3, test: 2, simulated: 1, worlds: 1 };

export function benchmark(size = design) {
  const training: { rows: Example[]; misses: ReturnType<typeof attrition> }[] = [];
  for (const cell of grid) {
    const rows: Example[] = [];
    const misses = attrition();
    for (let i = 0; i < size.development; i++) {
      const sample = observationCase(cell, 'development', i);
      if (typeof sample === 'string') misses[sample]++;
      else rows.push({ viewer: sample.viewer, short: sample.short, long: sample.long, features: strength(sample.view) });
    }
    requireCondition(rows.length, 'Empty development cell');
    training.push({ rows, misses });
  }
  const coefficient = fit(training.map(x => x.rows));
  const short: Row[][] = [];
  const long: Row[][] = [];
  const subset: Row[][] = [];
  const batches: ReturnType<typeof rollouts>[] = [];
  const cells = [];

  for (const [bucket, cell] of grid.entries()) {
    const train = training[bucket];
    const censor = (key: Limit) => (train.rows.filter(x => x[key] === cell.seats).length + 0.5) / (train.rows.length + 1);
    const priors = { short: censor('short'), long: censor('long') };
    const holdout = { short: [] as Row[], long: [] as Row[], subset: [] as Row[] };
    const trials = [];
    const misses = attrition();
    for (let i = 0; i < size.test; i++) {
      const sample = observationCase(cell, 'holdout', i);
      if (typeof sample === 'string') misses[sample]++;
      else {
        const features = strength(sample.view);
        for (const limit of ['short', 'long'] as const) {
          const observation = { viewer: sample.viewer, outcome: sample[limit] };
          holdout[limit].push({
            naive: { ...observation, probabilities: forecast(features, 0, priors[limit]) },
            board: { ...observation, probabilities: forecast(features, coefficient, priors[limit]) },
          });
        }
        if (i < size.simulated) {
          const pair = rollouts(sample.view, sample.viewer, bucket * 1000 + i, size.worlds);
          trials.push(pair);
          const row = holdout.short.at(-1)!;
          const probabilities = row.naive.probabilities.map((p, j) =>
            (pair.easy[j] + pair.runnerUp[j] + 8 * p) / (2 * size.worlds + 8));
          holdout.subset.push({ ...row, simulation: { ...row.naive, probabilities } });
        }
      }
    }
    requireCondition(trials.length, 'Empty rollout cell');
    batches.push(...trials);
    short.push(holdout.short);
    long.push(holdout.long);
    subset.push(holdout.subset);
    cells.push({
      ...cell, developmentN: train.rows.length, developmentMissing: train.misses, holdoutMissing: misses, priors,
      short: { ...report([holdout.short]), observed: observedCounts(holdout.short) },
      long: { ...report([holdout.long]), observed: observedCounts(holdout.long) },
      subset: {
        ...report([holdout.subset]), observed: observedCounts(holdout.subset),
        easy: addCounts(trials.map(t => t.easy)), runnerUp: addCounts(trials.map(t => t.runnerUp)),
        ...speed(trials),
      },
    });
  }
  return {
    design: { ...size, horizon, followUp, coefficient }, cells,
    pooled: { short: report(short), long: report(long), subset: report(subset), ...speed(batches) },
  };
}
