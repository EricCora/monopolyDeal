import { PROPERTY_SET_SIZES } from '../cards/catalog';
import {
  countCompleteSets, getNextPrompt, isCompleteSet, isGameOver, PROPERTY_COLORS, propertySets, ruleset,
  type Action, type GameState,
} from '../engine';
import { advance } from './advance';
import { actionKey, describeChoice } from './choices';
import { chooseVisible, rankVisible, type Policy } from './policy';
import { mix } from './random';
import type { Prompt } from './replay';
import { compare, comparisonRange, estimate, type Outcome, type Terminal, type Trials } from './statistics';
import type { ReviewDetail, ReviewOptions, ReviewResult } from './types';
import { actorView } from './visibility';
import { visibleDomain } from './worlds';

function bounded(input: number | undefined, fallback: number, minimum: number, maximum: number): number {
  return input !== undefined && Number.isFinite(input) ? Math.max(minimum, Math.min(maximum, Math.floor(input))) : fallback;
}

/** The first action is the only intervention. All later actors play from their own views. */
export function continuation(
  initial: GameState, viewer: string, eventCount: number, world: number, policy: Policy,
  maxSteps: number, first?: Action,
): Outcome {
  let state = initial;
  let turn = state.turnCount;
  let refill = 0;
  const visits = state.players.map(() => 0);
  for (let step = 0; step < maxSteps; step++) {
    const actor = getNextPrompt(state).playerId;
    const seat = state.players.findIndex(p => p.id === actor);
    if (state.turnCount !== turn) {
      visits.fill(0);
      turn = state.turnCount;
    }
    const slot = visits[seat]++;
    const noise = mix(mix(world) ^ mix(turn * 4096 + seat * 512 + slot)) / 0x100000000;
    const action = step === 0 && first ? first : chooseVisible(actorView(state, actor), actor, policy, noise);
    if (!action || action.playerId !== actor) return null;
    const next = advance(state, action, eventCount, world, refill);
    if (!next) return null;
    if (next.drawn > state.drawPile.length) refill++;
    state = next.state;
    eventCount = next.eventCount;
    const winner = state.winnerId ?? (state.variant === 'no_mercy' ? isGameOver(state).winnerId : undefined);
    if (winner) return winner === viewer ? 1 : 0;
  }
  return null;
}

/** Spend more on close finishes, never on the basis of sampled results, future moves or their count. */
function nearFinish(view: GameState): boolean {
  const goal = ruleset(view).winCompleteSets;
  return view.players.some(player => countCompleteSets(player, view.variant) === goal - 1
    && PROPERTY_COLORS.some(color => !isCompleteSet(player, color, undefined, view.variant)
      && propertySets(player, color, view.variant).some(group => group.entries.length + 1 >= PROPERTY_SET_SIZES[color])));
}

/** Resolve only public transfers/placements that cannot draw or inspect any hidden card. */
function provenOutcome(prompt: Prompt, action: Action): Terminal | undefined {
  if (action.playerId !== prompt.viewer) return;
  if (action.type !== 'play_property' && action.type !== 'move_wild' && action.type !== 'pay_request'
    && action.type !== 'sly_deal_pick' && action.type !== 'forced_deal_pick' && action.type !== 'deal_breaker_pick') return;
  const winner = advance(prompt.view, action, prompt.eventCount)?.state.winnerId;
  if (winner) return winner === prompt.viewer ? 1 : 0;
}

/** Fix the shortlist before seeing any rollout outcome. Always consider a visible immediate win. */
function shortlist(prompt: Prompt, limit: number) {
  const { choices, view, viewer } = prompt;
  if (!choices.length || !limit) return [];
  const ranked = rankVisible(view, viewer, choices.slice(1), 'standard');
  const labels = new Map(choices.map(item => [item.action, item.label]));
  for (const item of ranked) {
    const terminal = provenOutcome(prompt, item.action);
    if (terminal === 1) item.score += 10000;
  }
  ranked.sort((a, b) => b.score - a.score);
  return [choices[0], ...ranked.slice(0, limit).map(item => ({ label: labels.get(item.action)!, action: item.action }))];
}

/**
 * A predeclared error budget per replay index: sum 64/((64+i)(65+i)) = 1.
 * The allocation never uses future events or the eventual length of the game.
 * This stronger family is for post-selection labels and aggregate ranges;
 * per-decision comparison ranges remain more informative for close calls.
 */
export function grade(
  index: number, trials: Trials[], exhaustiveSurprise: boolean,
): Pick<ReviewDetail, 'lossRange' | 'award'> {
  // Both policies may support the same direction while predicting very
  // different magnitudes. Keep the paired range in that case but issue no
  // award or aggregate credit. Exact public outcomes do not need sampling.
  if (trials.length < 2 || trials.some(t => t.terminal === undefined
    && (t.standard.length < 24 || t.standard.length !== t.pressure.length))) return {};
  const comparisons = (trials.length - 1) * (64 + index) * (65 + index) / 64;
  let lower = -100;
  let upper = -100;
  for (const other of trials.slice(1)) {
    const a = comparisonRange(trials[0], other, 'standard', comparisons);
    const b = comparisonRange(trials[0], other, 'pressure', comparisons);
    if (a.delta === null || b.delta === null || Math.abs(a.delta - b.delta) > 15) return {};
    lower = Math.max(lower, Math.min(a.low, b.low));
    upper = Math.max(upper, a.high, b.high);
  }
  const lossRange = { low: Math.max(0, lower), high: Math.max(0, upper) };
  if (lower >= 10) return { lossRange, award: 'blunder' };
  if (upper <= -10 && exhaustiveSurprise) return { lossRange, award: 'brilliant' };
  return { lossRange };
}

export function evaluate(prompt: Prompt, index: number, options: ReviewOptions = {}): Pick<ReviewResult, 'position' | 'detail'> {
  const { viewer, eventCount, view } = prompt;
  const maxSteps = bounded(options.maxSteps, view.players.length > 3 ? 512 : 384, 1, 512);
  const moves = shortlist(prompt, bounded(options.maxAlternatives, 2, 0, 4));
  // 11 continuations = 2 policies × (1 played + up to 4 others) + baseline.
  // A uniform ceiling keeps odds-only and detailed queries exactly aligned.
  const maxWorlds = Math.min(256, Math.floor(270336 / (maxSteps * 11)));
  const worlds = bounded(options.worlds, nearFinish(view) ? 48 : 24, 1, maxWorlds);
  const trials: Trials[] = moves.map(item => ({
    standard: [], pressure: [], terminal: provenOutcome(prompt, item.action),
  }));
  const before: Outcome[] = [];
  const policyKey = mix(visibleDomain(view, viewer) ^ 0x5e4accb1);
  // A human's standard policy sees exactly the same hand in all worlds. Keep
  // the baseline independent of the recorded move and of candidate selection.
  const usual = getNextPrompt(view).playerId === viewer ? chooseVisible(view, viewer, 'standard', 0) : undefined;
  const knownBefore = usual ? provenOutcome(prompt, usual) : undefined;
  const baseline = usual ? moves.findIndex(item => actionKey(item.action) === actionKey(usual)) : -1;
  for (let world = 0; world < worlds; world++) {
    if (knownBefore !== undefined && trials.every(t => t.terminal !== undefined)) break;
    const initial = prompt.sample(world);
    const run = (policy: Policy, first?: Action) => initial
      ? continuation(initial, viewer, eventCount, mix(world ^ policyKey), policy, maxSteps, first) : null;
    for (const [i, item] of moves.entries()) {
      if (trials[i].terminal !== undefined) continue;
      trials[i].standard.push(run('standard', item.action));
      trials[i].pressure.push(run('pressure', item.action));
    }
    if (knownBefore === undefined) before.push(baseline < 0 ? run('standard', usual) : trials[baseline].standard[world]);
  }
  const position = { index, before: estimate(before, 1, knownBefore), terminal: false };
  if (!moves.length) return { position };
  const alternatives = moves.slice(1).map((item, i) =>
    compare(item.label, trials[0], trials[i + 1], moves.length - 1));
  let best: number | null = null;
  for (const [i, other] of alternatives.entries()) {
    if (other.status === 'supported' && (best === null || other.low > alternatives[best].low)) best = i;
  }
  // Payments are user-composable and legal suggestions can be truncated.
  // A surprising move is one the standard policy would NOT have selected;
  // a great result against a convenient shortlist is not a brilliant move.
  const exhaustiveSurprise = !!usual && moves.length === prompt.totalLegal && moves.length === prompt.choices.length
    && moves[0].action.type !== 'pay_request' && describeChoice(view, usual) !== moves[0].label;
  const gradeResult = grade(index, trials, exhaustiveSurprise);
  return { position, detail: { index, after: estimate(trials[0].standard, 1, trials[0].terminal), alternatives, best, ...gradeResult } };
}
