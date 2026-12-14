import { describe, expect, it } from 'vitest';
import { chooseHeuristicAction } from '../ai/heuristic';
import { applyAction, createGame, getLegalActions, getNextPrompt, isGameOver, type Action } from '../engine';
import { reviewGame, summarizeReview, type ReviewRequest } from '../gameReview';
import { buildMatchRecord } from '../stats';

// Two actual, legal completions of the Play It Again deal. The next card is
// never needed to know that paying Utility immediately ends this one-set game.
function paymentGame(payUtility: boolean): ReviewRequest {
  const players = [
    { id: 'p1', name: 'You', controller: 'human' as const },
    { id: 'p2', name: 'Ada', controller: 'bot' as const },
  ];
  const initial = createGame({ seed: 3446, players, ruleset: { winCompleteSets: 1 } });
  const actions: Action[] = [];
  let state = initial;
  while (!isGameOver(state).done && actions.length < 100) {
    const actor = getNextPrompt(state).playerId;
    const legal = getLegalActions(state, actor);
    const action: Action = payUtility && actions.length === 27
      ? { type: 'pay_request', playerId: actor, cards: [state.players[0].properties.utility[0].cardId] }
      : chooseHeuristicAction(state, actor, legal)?.action ?? legal[0].action;
    const next = applyAction(state, action);
    if (next.error) throw new Error('Invalid fixture');
    state = next.state;
    actions.push(action);
  }
  expect(state.winnerId).toBe(payUtility ? 'p2' : 'p1');
  const source = buildMatchRecord(state, { mode: 'practice', surface: 'local' });
  return { log: { initial, actions }, source, index: 27 };
}

const loss = { percent: 0, low: 0, high: 0, simulations: 0, censored: 0 };

describe('Information-set review', () => {
  it('proves immediate public outcomes and never infers certainty from a winning streak', () => {
    const saved = paymentGame(false);
    const lost = paymentGame(true);
    const original = reviewGame(saved);
    const counterfactual = reviewGame(lost);
    const preview = reviewGame({ ...saved, options: { maxAlternatives: 0 } });
    expect(preview.detail).toBeUndefined();
    expect(preview.position).toEqual(original.position);
    expect(counterfactual.position).toEqual(original.position);
    expect(original.detail?.after).toMatchObject({ simulations: 48, percent: 97 });
    expect(original.detail?.alternatives.find(alt => alt.label.includes('Utility')))
      .toMatchObject({ status: 'worse', estimate: loss, delta: -97, high: -85 });
    expect(counterfactual.detail).toMatchObject({ after: loss, award: 'blunder' });
    expect(counterfactual.detail?.alternatives[0].low).toBeGreaterThan(80);
    expect(summarizeReview(counterfactual.decisions, [counterfactual.detail!]))
      .toMatchObject({ evaluated: 1, total: 1, accuracy: 1 });
  });

  it('keeps visible card descriptions concise and independent of internal IDs', () => {
    const options = reviewGame(paymentGame(false)).detail?.alternatives;
    expect(options?.map(item => item.label)).toContain('Pay $2 with Utility');
    const list = reviewGame({ ...paymentGame(false), index: undefined });
    expect(list.decisions[0].played).toBe('Place Orange property');
  });
});
