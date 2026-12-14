// Evaluate the same entry point used by the worker and native JavaScriptCore.
// One held-out result per independent recording; never score seats or moves
// from the same game as though they were independent.
import { reviewGame, type Estimate, type ReviewOptions } from '../../src/gameReview';
import { forecast } from './benchmark';
import { difference, latency, mean, requireCondition, score, type Forecast } from './metrics';
import { qualify } from './qualification';
import { reviewCase } from './recordings';
import { grid, type Cell } from './synthetic';

export const releaseDesign = { attempts: 256, details: 16, split: 'review' as const };
export const pilotDesign = { attempts: 3, details: 1, split: 'control' as const };
type Design = { attempts: number; details: number; split: 'control' | 'review' };
interface Row {
  model: Forecast;
  fair: Forecast;
  board: Forecast;
  width: number;
}
interface Batch {
  before: Row[];
  after: Row[];
  oddsMs: number[];
  detailMs: number[];
  ledger: Record<string, number>;
}

function estimateRow(value: Estimate, won: boolean, board: number, seats: number): Row {
  requireCondition(value.percent !== null && value.low <= value.percent && value.percent <= value.high
    && value.low >= 0 && value.high <= 100 && value.censored === 0
    && ((value.simulations > 0 && value.percent > 0 && value.percent < 100)
      || (value.simulations === 0 && (value.percent === 0 || value.percent === 100)
        && value.low === value.percent && value.high === value.percent)), 'Incoherent estimate');
  // Do not clip forecasts at scoring time. A zero likelihood must fail loudly.
  const row = (p: number) => ({ viewer: 0, probabilities: [p, 1 - p], outcome: won ? 0 : 1 });
  return { model: row(value.percent / 100), fair: row(1 / seats), board: row(board), width: value.high - value.low };
}

export function measureCell(cell: Cell, design: Design, options: ReviewOptions = {}): Batch {
  const before: Row[] = [];
  const after: Row[] = [];
  const oddsMs: number[] = [];
  const detailMs: number[] = [];
  const ledger: Record<string, number> = {};
  function add(key: string, n = 1) { ledger[key] = (ledger[key] ?? 0) + n; }
  for (let i = 0; i < design.attempts; i++) {
    add('attempts');
    const input = reviewCase(cell, design.split, i);
    if (typeof input === 'string') { add(input); continue; }
    const { request, viewer, features } = input;
    const won = request.source.viewerWon!;
    // Fixed coefficient selected in the *separate* development experiment.
    const board = forecast(features, 0.5, 0)[viewer];
    add('eligible');
    if (won) add('eligibleWins');
    const start = performance.now();
    const first = reviewGame({ ...request, options: { ...options, maxAlternatives: 0 } });
    oddsMs.push(performance.now() - start);
    if (first.status !== 'ready') { add(first.status); continue; }
    requireCondition(first.position && !first.position.terminal, 'Missing live prefix estimate');
    const estimate = first.position.before;
    add('worlds', estimate.simulations);
    add('censored', estimate.censored);
    if (!estimate.simulations) add('proofs');
    if (estimate.percent === null) add('abstain');
    else before.push(estimateRow(estimate, won, board, cell.seats));

    // Preassigned subset; do not hand-pick fast, exciting or well-scored moves.
    if (i >= design.details) continue;
    const at = performance.now();
    const result = reviewGame({ ...request, options });
    detailMs.push(performance.now() - at);
    requireCondition(result.status === 'ready' && result.position, 'Preview/detail mismatch');
    const detailed = result.position.before;
    requireCondition(detailed.simulations === estimate.simulations && detailed.percent === estimate.percent
      && detailed.low === estimate.low && detailed.high === estimate.high && detailed.censored === estimate.censored,
      'Unstable baseline');
    add('sameBudget');
    if (!result.detail) { add('noDistinctChoice'); continue; }
    const played = result.detail.after;
    add('detailWorlds', played.simulations);
    add('detailCensored', played.censored);
    if (!played.simulations) add('detailProofs');
    if (played.percent !== null) after.push(estimateRow(played, won, board, cell.seats));
    if (result.detail.award) add(result.detail.award);
    for (const alt of result.detail.alternatives) {
      add(alt.status);
      add('alternatives');
      add('alternativeWorlds', alt.estimate.simulations);
      add('alternativeCensored', alt.estimate.censored);
      if (!alt.estimate.simulations) add('alternativeProofs');
      requireCondition(alt.delta === null || (alt.estimate.percent !== null && played.percent !== null
        && alt.delta === alt.estimate.percent - played.percent), 'Displayed delta did not match');
      requireCondition(alt.low <= alt.high && (alt.delta == null || alt.low <= alt.delta && alt.delta <= alt.high)
        && (alt.status !== 'supported' || alt.low > 0)
        && (alt.status !== 'worse' || alt.high < 0), 'Unjustified label');
    }
  }
  return { before, after, oddsMs, detailMs, ledger };
}

function predictions(groups: Row[][], families: number) {
  const all = groups.flat();
  if (!all.length) return null;
  const compare = (method: 'board' | 'fair') => {
    const d = difference(groups.filter(rows => rows.length > 0).map(rows => rows.map(row =>
      ({ reference: row[method], candidate: row.model }))), families);
    // Convert summed two-category Brier to ordinary binary Brier.
    return { brierDelta: d.brier.mean / 2, brierInterval: d.brier.interval.map(x => x / 2),
      logDelta: d.logLoss.mean, logInterval: d.logLoss.interval };
  };
  function summary(key: keyof Pick<Row, 'model' | 'board' | 'fair'>) {
    const result = score(all.map(row => row[key]));
    return { brier: result.viewerBrier, logLoss: result.logLoss, ece: result.ece,
      ...(key === 'model' ? { bins: result.bins } : {}) };
  }
  return { n: all.length, meanWidthPoints: mean(all.map(row => row.width)),
    fair: summary('fair'), board: summary('board'), model: summary('model'),
    minusFair: compare('fair'), minusBoard: compare('board') };
}

function aggregate(batches: Batch[], families: number) {
  const ledger: Record<string, number> = {};
  for (const batch of batches) for (const [name, n] of Object.entries(batch.ledger)) ledger[name] = (ledger[name] ?? 0) + n;
  const before = predictions(batches.map(b => b.before), families);
  const after = predictions(batches.map(b => b.after), 1);
  const details = batches.flatMap(b => b.detailMs);
  // Report the simulated subset separately so obvious public wins cannot conceal
  // weak forecasting. The primary endpoint includes every displayed estimate.
  const simulated = ledger.proofs ? predictions(batches.map(b => b.before.filter(r => r.width > 0)), 1) : before;
  return { ledger, before, after, simulated, coverage: (before?.n ?? 0) / ledger.eligible,
    oddsMs: latency(batches.flatMap(b => b.oddsMs)), detailMs: details.length ? latency(details) : null };
}

export function summarize(batches: Batch[], design: Design) {
  requireCondition(batches.length === grid.length, 'Incomplete release grid');
  return { design, pooled: aggregate(batches, 1),
    cells: batches.map((b, i) => {
      const report = aggregate([b], grid.length * 2);
      return { ...grid[i], ...report, qualification: design.split === 'review'
        ? qualify(report.before, report.ledger.eligible) : undefined };
    }) };
}

export function release(design: Design = releaseDesign) {
  return summarize(grid.map(cell => measureCell(cell, design)), design);
}
