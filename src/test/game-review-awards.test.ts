import { describe, expect, it } from 'vitest';
import { chooseHeuristicAction } from '../ai/heuristic';
import { applyAction, createGame, getLegalActions, getNextPrompt, isGameOver, type Action } from '../engine';
import { reviewGame, type ReviewRequest } from '../gameReview';
import { inspectReplay } from '../gameReview/replay';
import { evaluate, grade } from '../gameReview/rollout';
import { compare, type Outcome } from '../gameReview/statistics';
import { buildMatchRecord } from '../stats';

// An intentionally selected tactical control, not an estimate of how often
// awards should occur. Two legal human choices, two actual victories. One
// target has to hand over the last railroad unless it can counter the rent.
function charge(third: boolean): ReviewRequest {
  const players = [
    { id: 'p1', name: 'You', controller: 'human' as const },
    { id: 'p2', name: 'Ada', controller: 'bot' as const },
    { id: 'p3', name: 'Bruno', controller: 'bot' as const },
  ];
  const initial = createGame({ seed: 1032, players, ruleset: { winCompleteSets: 1 } });
  const actions: Action[] = [];
  let state = initial;
  while (!isGameOver(state).done && actions.length < 150) {
    const actor = getNextPrompt(state).playerId;
    const legal = getLegalActions(state, actor);
    const action = third && actions.length === 51
      ? legal.find(({ action }) => action.type === 'play_action' && action.targetPlayerId === 'p3')?.action
      : chooseHeuristicAction(state, actor, legal)?.action ?? legal[0].action;
    if (!action) throw new Error('Missing legal rent target');
    const next = applyAction(state, action);
    if (next.error) throw new Error('Invalid rent fixture');
    state = next.state;
    actions.push(action);
  }
  expect(state.winnerId).toBe('p1');
  const source = buildMatchRecord(state, { mode: 'practice', surface: 'local' });
  return { log: { initial, actions }, source, index: 51 };
}

describe('Evidence-gated move awards', () => {
  it('reverses the grade when the target changes, not in response to who won', () => {
    const brilliant = reviewGame(charge(true));
    const blunder = reviewGame(charge(false));
    expect(brilliant.position).toEqual(blunder.position);
    expect(brilliant.qualification).toBe('illustrative');
    expect(brilliant.decisions[0]).toMatchObject({ played: 'Charge Seat 3 $6', choices: 2 });
    expect(brilliant.detail).toMatchObject({
      after: { wins: 40, simulations: 48, percent: 83 }, award: 'brilliant',
      alternatives: [{ status: 'worse', delta: -64, low: -85, high: -30 }],
    });
    expect(blunder.detail).toMatchObject({
      after: { wins: 9, simulations: 48, percent: 19 }, award: 'blunder',
      alternatives: [{ status: 'supported', delta: 64, low: 30, high: 85 }],
    });
  });

  it('does not turn a shortlist, a duplicated raw action or a weak sample into brilliance', () => {
    const request = charge(true);
    const prompt = inspectReplay(request)!.prompt!;
    expect(prompt.totalLegal).toBe(2);
    expect(evaluate({ ...prompt, totalLegal: 3 }, 51).detail?.award).toBeUndefined();
    for (const options of [{ worlds: 16 }, { maxSteps: 1 }, { maxAlternatives: 0 }]) {
      const result = reviewGame({ ...request, options });
      expect(result.status).toBe('ready');
      expect(result.detail?.award).toBeUndefined();
      expect(result.detail?.lossRange).toBeUndefined();
    }
  });

  it('can support a direction without claiming a robust magnitude or contributing to accuracy', () => {
    const losses = Array<Outcome>(48).fill(0);
    const wins = Array<Outcome>(48).fill(1);
    const played = { standard: losses, pressure: losses };
    const disputed = { standard: wins, pressure: [...wins.slice(0, 24), ...losses.slice(0, 24)] };
    expect(compare('Risk', played, disputed, 1)).toMatchObject({ status: 'supported', delta: 98 });
    expect(grade(0, [played, disputed], true)).toEqual({});
    expect(grade(0, [disputed, played], true)).toEqual({});
    const small = (a: Outcome[]) => ({ standard: a.slice(0, 16), pressure: a.slice(0, 16) });
    expect(grade(0, [small(losses), small(wins)], true)).toEqual({});
    expect(grade(0, [played, { standard: wins, pressure: wins }], true).award).toBe('blunder');
  });
});
