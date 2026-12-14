// Synthetic rendering examples only. No replay inputs. Never import from the app.
import type { ReviewDecision, ReviewEstimate, ReviewResult, ReviewSnapshot } from '../ui/review/model';

const labels = ['Build your bank', 'Play a property', 'Charge rent', 'Draw two', 'Block the action',
  'Move a Wild', 'Collect a debt', 'End your turn', 'Pay with a property', 'Play a property', 'Collect rent'];
const odds = [48, 51, 44, 56, 69, 60, 54, 63, 56, 27, 34];

export const decisions: ReviewDecision[] = labels.map((played, i) => ({
  turn: Math.floor(i / 2) + 1, index: i * 3 + 1, kind: i === 8 ? 'payment' : i === 4 ? 'response' : 'main',
  played, choices: 2,
}));

export function estimate(percent: number | null, margin = 6): ReviewEstimate {
  return { percent, low: percent == null ? 0 : percent - margin, high: percent == null ? 100 : percent + margin, simulations: 320, censored: 0 };
}

export function exampleFrame(choice: ReviewDecision, before: number): ReviewResult {
  const index = choice.index;
  return {
    version: 1, status: 'ready', qualification: 'conditional', decisions,
    position: { index, before: estimate(before), terminal: false },
    detail: {
      index, after: estimate(before - 2), best: null,
      alternatives: [{ label: 'End your turn', estimate: estimate(before), status: 'uncertain', delta: 2, low: -4, high: 8 }],
    },
  };
}

export function exampleSnapshot(): ReviewSnapshot {
  const frames = new Map(decisions.map((choice, i) => [choice.index, exampleFrame(choice, odds[i])]));
  const cost = decisions[8].index;
  const good = decisions[4].index;
  frames.get(cost)!.detail = {
    index: cost, after: estimate(32), best: 0, award: 'blunder',
    alternatives: [{ label: 'Pay from the bank', estimate: estimate(58), status: 'supported', delta: 26, low: 18, high: 34 }],
  };
  frames.get(good)!.detail = {
    index: good, after: estimate(72), best: null, award: 'brilliant',
    alternatives: [{ label: 'Let it through', estimate: estimate(48), status: 'worse', delta: -24, low: -32, high: -16 }],
  };
  frames.set(cost + 1, { version: 1, qualification: 'conditional', decisions, status: 'ready', position: { index: cost + 1, before: estimate(29), terminal: false } });
  return { decisions, frames, qualification: 'conditional', summary: { accuracy: 86, low: 78, high: 94, evaluated: decisions.length, total: decisions.length } };
}
