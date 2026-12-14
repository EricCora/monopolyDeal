// Read-only projection of the local evaluator. No replay log, card IDs or actions.
export interface ReviewDecision {
  index: number; // Position immediately BEFORE the action. Also the Play It Again index.
  turn: number;
  kind: string;
  played: string;
  choices: number;
}

export interface ReviewEstimate {
  percent: number | null;
  low: number;
  high: number;
  simulations: number;
  censored: number;
  wins?: number;
}

export interface ReviewAlternative {
  label: string;
  estimate: ReviewEstimate;
  delta: number | null;
  low: number;
  high: number;
  status: 'supported' | 'uncertain' | 'sensitive' | 'insufficient' | 'worse';
}

export interface ReviewSummary {
  accuracy: number | null;
  low: number;
  high: number;
  evaluated: number;
  total: number;
}

export type Qualification = 'conditional' | 'illustrative' | 'withhold';

export interface ReviewResult {
  version: 1;
  qualification?: Qualification;
  status: 'ready' | 'unavailable' | 'unsupported';
  decisions: readonly ReviewDecision[];
  position?: { index: number; before: ReviewEstimate; terminal: boolean };
  summary?: ReviewSummary;
  detail?: {
    index: number;
    after: ReviewEstimate;
    alternatives: readonly ReviewAlternative[];
    best: number | null;
    /** Optional evidence-approved verdict. The view never assigns one from a swing. */
    award?: 'brilliant' | 'blunder';
    lossRange?: { low: number; high: number };
  };
}

export interface ReviewSession {
  review(index?: number): Promise<ReviewResult>;
  preview(index: number): Promise<ReviewResult>;
  cached(index: number): ReviewResult | undefined;
  cancel(): void;
  close(): void;
}

export interface ReviewSnapshot {
  decisions: readonly ReviewDecision[];
  qualification?: Qualification;
  frames: ReadonlyMap<number, ReviewResult>;
  /** A separately validated aggregate, never an average of positions on screen. */
  summary?: ReviewSummary;
}

/** Only evaluator-certified, immediately terminal moves carry the zero-sample flag. */
export function immediateResult(estimate?: ReviewEstimate) {
  if (!estimate || estimate.simulations !== 0 || estimate.censored !== 0
    || estimate.low !== estimate.high || estimate.low !== estimate.percent) return null;
  return estimate.percent === 100 ? 'Wins now' : estimate.percent === 0 ? 'Loses now' : null;
}

export function point(estimate?: ReviewEstimate): number | null {
  if (!estimate || estimate.percent == null || !Number.isInteger(estimate.percent)
    || !Number.isInteger(estimate.low) || !Number.isInteger(estimate.high)
    || !(0 <= estimate.low && estimate.low <= estimate.percent && estimate.percent <= estimate.high && estimate.high <= 100)
    || !Number.isSafeInteger(estimate.simulations) || !Number.isSafeInteger(estimate.censored)
    || estimate.censored < 0 || (estimate.simulations <= estimate.censored && !immediateResult(estimate))) return null;
  return estimate.percent;
}

export function percent(estimate?: ReviewEstimate): string {
  const value = point(estimate);
  return value == null ? 'Withheld' : `${value}%`;
}

/** A smoothed, rounded percentage does not uniquely determine this count. */
export function trialWins(estimate?: ReviewEstimate): string | undefined {
  if (!estimate || estimate.wins == null || !Number.isSafeInteger(estimate.wins) ||
      estimate.wins < 0 || estimate.wins > estimate.simulations || estimate.censored !== 0 ||
      estimate.simulations < 1 || point(estimate) == null) return;
  return `${estimate.wins}/${estimate.simulations}`;
}

/** Unqualified rules show raw bot tallies, not win-probability estimates.
 * Missing or unknown qualification is conservative, never a personal forecast. */
export function displayedValue(estimate: ReviewEstimate | undefined, tier?: Qualification) {
  if (immediateResult(estimate) || tier === 'conditional') return percent(estimate);
  return tier === 'illustrative' ? trialWins(estimate) ?? 'Withheld' : 'Withheld';
}

export function chartValue(estimate: ReviewEstimate | undefined, tier?: Qualification) {
  if (tier === 'conditional') return point(estimate);
  if (tier !== 'illustrative' || !estimate || !trialWins(estimate)) return null;
  return 100 * estimate.wins! / estimate.simulations;
}

export function range(estimate: ReviewEstimate): string {
  return `${estimate.low}–${estimate.high}%`;
}

export function frameAt(snapshot: ReviewSnapshot, index: number) {
  const frame = snapshot.frames.get(index);
  return frame?.status === 'ready' && frame.qualification === snapshot.qualification && frame.position?.index === index
    && (!frame.detail || frame.detail.index === index) ? frame : undefined;
}

export function comparison(frame?: ReviewResult) {
  const detail = frame?.detail;
  if (!detail || !frame?.position || frame.position.terminal || detail.index !== frame.position.index
    || point(detail.after) == null || point(frame.position.before) == null) return {};
  const best = detail.best == null ? null : detail.alternatives[detail.best];
  if (best?.status === 'supported' && point(best.estimate) != null && best.delta != null
    && best.low > 0 && best.low <= best.delta && best.delta <= best.high && best.high <= 100) {
    return { alternative: best, award: frame.qualification && frame.qualification !== 'withhold' && detail.award === 'blunder' ? 'Blunder' : undefined };
  }
  const decision = frame.decisions.find((item) => item.index === detail.index);
  const allWorse = decision && detail.alternatives.length === decision.choices - 1
    && detail.alternatives.length > 0 && detail.alternatives.every((alt) => (
      alt.status === 'worse' && point(alt.estimate) != null && alt.high < 0
    ));
  return { award: frame.qualification && frame.qualification !== 'withhold' && allWorse && detail.award === 'brilliant' ? 'Brilliant' : undefined };
}

export function comparisonNote(frame: ReviewResult) {
  const detail = frame.detail;
  if (!detail) return 'No choice to compare here.';
  if (immediateResult(detail.after) === 'Wins now') return 'You won on this move.';
  if (detail.alternatives.some((alt) => immediateResult(alt.estimate) === 'Wins now')) {
    return 'You had an immediate win.';
  }
  if (immediateResult(detail.after) === 'Loses now') return 'This move ends the match in a loss.';
  if (detail.alternatives.some((alt) => immediateResult(alt.estimate) === 'Loses now')) {
    return 'One option loses immediately.';
  }
  if (point(frame.position?.before) == null || point(detail.after) == null || !detail.alternatives.length
    || detail.alternatives.some((alt) => alt.status === 'insufficient' || point(alt.estimate) == null)) {
    return 'Too little evidence to rank these moves.';
  }
  if (detail.alternatives.some((alt) => alt.status === 'sensitive')) return 'The models disagree about this choice.';
  if (detail.alternatives.every((alt) => alt.status === 'worse')) return 'Your move led the tested options.';
  return 'Too close to call.';
}

export function choiceLabel(frame: ReviewResult | undefined, expanded: boolean) {
  const { award, alternative } = comparison(frame);
  if (award === 'Brilliant' || (award && expanded)) return award;
  if (alternative) return `+${alternative.delta} pp`;
  const detail = frame?.detail;
  if (!detail) return expanded ? 'Not checked' : 'View';
  if (immediateResult(detail.after) === 'Wins now') return 'Won here';
  if (immediateResult(detail.after) === 'Loses now') return 'Lost here';
  if (detail.alternatives.some((alt) => immediateResult(alt.estimate) === 'Wins now')) return 'Win available';
  if (detail.alternatives.some((alt) => immediateResult(alt.estimate) === 'Loses now')) return 'Risk avoided';
  if (!detail.alternatives.length || point(detail.after) == null ||
      detail.alternatives.some((alt) => alt.status === 'insufficient')) return 'No estimate';
  if (detail.alternatives.every((alt) => alt.status === 'worse')) return 'Ahead';
  if (detail.alternatives.some((alt) => alt.status === 'sensitive')) return 'Models differ';
  return 'Too close';
}

/** Prefer defensible improvements, then a mix of prompts. A turn is not a unique key. */
export function keyMoments(snapshot: ReviewSnapshot) {
  const priority = (item: ReviewDecision) => {
    const match = comparison(frameAt(snapshot, item.index));
    if (match.alternative) return 10 + match.alternative.low;
    if (match.award) return 9;
    if (frameAt(snapshot, item.index)?.detail?.alternatives.some((alt) => immediateResult(alt.estimate) === 'Wins now')) return 8;
    return item.kind === 'payment' || item.kind === 'response' ? 2 : 1;
  };
  const ranked = [...snapshot.decisions].sort((a, b) => priority(b) - priority(a) || b.index - a.index);
  const chosen: ReviewDecision[] = [];
  for (const item of ranked) {
    if (!chosen.some((other) => other.turn === item.turn) || priority(item) > 2) chosen.push(item);
    if (chosen.length === 3) break;
  }
  for (const item of ranked) {
    if (chosen.length === 3) break;
    if (!chosen.includes(item)) chosen.push(item);
  }
  return chosen;
}

// A display floor, not a statistical test. Sparse coverage still gets counted.
export const MIN_GRADED_DECISIONS = 3;

export function coverage(snapshot: ReviewSnapshot) {
  const total = snapshot.decisions.length;
  const checked = snapshot.decisions.filter(({ index }) => frameAt(snapshot, index)?.detail).length;
  const summary = snapshot.summary;
  const valid = snapshot.qualification === 'conditional' && summary && summary.total === total && Number.isSafeInteger(summary.evaluated)
    && summary.evaluated > 0 && summary.evaluated <= checked && summary.accuracy != null
    && [summary.low, summary.accuracy, summary.high].every(Number.isInteger)
    && 0 <= summary.low && summary.low <= summary.accuracy && summary.accuracy <= summary.high
    && summary.high <= 100 ? summary : undefined;
  const evaluated = valid?.evaluated ?? 0;
  const graded = evaluated >= MIN_GRADED_DECISIONS ? valid : undefined;
  return { checked, total, evaluated, accuracy: graded?.accuracy ?? undefined, graded };
}

/** Leave holes across unscored decisions. Terminal facts aren't estimates. */
export function chartSeries(snapshot: ReviewSnapshot) {
  const runs: { index: number; estimate: ReviewEstimate; x: number }[][] = [];
  let start = true;
  const last = snapshot.decisions.length - 1;
  snapshot.decisions.forEach(({ index }, order) => {
    const position = frameAt(snapshot, index)?.position;
    const value = chartValue(position?.before, snapshot.qualification);
    if (!position || position.terminal || value == null) {
      start = true;
      return;
    }
    if (start) runs.push([]);
    runs[runs.length - 1].push({ index, estimate: { ...position.before, percent: value }, x: last ? 100 * order / last : 50 });
    start = false;
  });
  return runs;
}
