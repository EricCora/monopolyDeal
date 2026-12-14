import { getNextPrompt, isGameOver, type Action, type GameState } from '../engine';
import { advance } from './advance';
import { actionKey, describeChoice } from './choices';
import { chooseVisible, rankVisible, type Policy } from './policy';
import { mix } from './random';
import type { Prompt } from './replay';
import { compare, estimate, pairedRange, type Outcome, type Trials } from './statistics';
import type { ReviewDetail, ReviewOptions, ReviewResult } from './types';
import { actorView } from './visibility';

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
    const next = advance(state, action, eventCount);
    if (!next) return null;
    state = next.state;
    eventCount = next.eventCount;
    const winner = state.winnerId ?? (state.variant === 'no_mercy' ? isGameOver(state).winnerId : undefined);
    if (winner) return winner === viewer ? 1 : 0;
  }
  return null;
}

/** Fix the shortlist before seeing any rollout outcome. Always consider a visible immediate win. */
function shortlist(prompt: Prompt, limit: number) {
  const { choices, view, viewer } = prompt;
  if (!choices.length || !limit) return [];
  const ranked = rankVisible(view, viewer, choices.slice(1), 'standard');
  const labels = new Map(choices.map(item => [item.action, item.label]));
  for (const item of ranked) {
    const a = item.action;
    if (a.type !== 'play_property' && a.type !== 'move_wild' && a.type !== 'sly_deal_pick'
      && a.type !== 'forced_deal_pick' && a.type !== 'deal_breaker_pick') continue;
    // These actions move known cards only. No draw, private transfer or hidden lookup.
    if (advance(view, a, prompt.eventCount)?.state.winnerId === viewer) item.score += 10000;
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
function grade(
  index: number, trials: Trials[], exhaustiveSurprise: boolean,
): Pick<ReviewDetail, 'lossRange' | 'award'> {
  const comparisons = (trials.length - 1) * (64 + index) * (65 + index) / 64;
  let lower = -100;
  let upper = -100;
  for (const other of trials.slice(1)) {
    const a = pairedRange(trials[0].standard, other.standard, comparisons);
    const b = pairedRange(trials[0].pressure, other.pressure, comparisons);
    if (a.delta === null || b.delta === null) return {};
    lower = Math.max(lower, Math.min(a.low, b.low));
    upper = Math.max(upper, a.high, b.high);
  }
  const lossRange = { low: Math.max(0, lower), high: Math.max(0, upper) };
  if (lower >= 10) return { lossRange, award: 'blunder' };
  if (upper <= -10 && exhaustiveSurprise) return { lossRange, award: 'brilliant' };
  return { lossRange };
}

export function evaluate(prompt: Prompt, index: number, options: ReviewOptions = {}): Pick<ReviewResult, 'position' | 'detail'> {
  const maxSteps = bounded(options.maxSteps, 224, 1, 384);
  const moves = shortlist(prompt, bounded(options.maxAlternatives, 2, 0, 4));
  const maxWorlds = Math.min(256, Math.floor(196608 / (maxSteps * (1 + 2 * moves.length))));
  const worlds = bounded(options.worlds, 24, 1, maxWorlds);
  const trials: Trials[] = moves.map(() => ({ standard: [], pressure: [] }));
  const before: Outcome[] = [];
  const { viewer, eventCount, view } = prompt;
  // A human's standard policy sees exactly the same hand in all worlds. Keep
  // the baseline independent of the recorded move and of candidate selection.
  const usual = moves.length ? chooseVisible(view, viewer, 'standard', 0) : undefined;
  const baseline = usual ? moves.findIndex(item => actionKey(item.action) === actionKey(usual)) : -1;
  for (let world = 0; world < worlds; world++) {
    const initial = prompt.sample(world);
    const run = (policy: Policy, first?: Action) => initial
      ? continuation(initial, viewer, eventCount, world, policy, maxSteps, first) : null;
    for (const [i, item] of moves.entries()) {
      trials[i].standard.push(run('standard', item.action));
      trials[i].pressure.push(run('pressure', item.action));
    }
    before.push(baseline < 0 ? run('standard', usual) : trials[baseline].standard[world]);
  }
  const position = { index, before: estimate(before), terminal: false };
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
  const exhaustiveSurprise = !!usual && moves.length === prompt.choices.length
    && moves[0].action.type !== 'pay_request' && describeChoice(view, usual) !== moves[0].label;
  const gradeResult = grade(index, trials, exhaustiveSurprise);
  return { position, detail: { index, after: estimate(trials[0].standard), alternatives, best, ...gradeResult } };
}
