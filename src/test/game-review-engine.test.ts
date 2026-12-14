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
    expect(counterfactual.qualification).toBe('illustrative');
    expect(summarizeReview(counterfactual.decisions, [counterfactual.detail!], counterfactual.qualification).accuracy)
      .toBeNull();
    // Arithmetic control only. Never present an aggregate for this custom ruleset.
    expect(summarizeReview(counterfactual.decisions, [counterfactual.detail!], 'conditional'))
      .toMatchObject({ evaluated: 1, total: 1, accuracy: 1 });
  });

  it('rejects active, mismatched, remote or incomplete recordings before returning any decision', () => {
    const { source, log } = paymentGame(false);
    const raw = { ...log, id: source.id, endedAt: source.endedAt, mode: source.mode, turnBased: false };
    const shared = structuredClone(raw);
    shared.initial.players[1].controller = 'human';
    const missing = structuredClone(raw);
    missing.initial.drawPile.pop();
    const requests: ReviewRequest[] = [
      { source, log: shared }, { source, log: missing },
      { source: { ...source, mode: 'daily_challenge' }, log },
      { source: { ...source, surface: 'multiplayer' }, log },
      { source: { ...source, roomCode: 'ROOM' }, log },
      { source: { ...source, viewerWon: !source.viewerWon }, log },
      { source: { ...source, endedAt: source.startedAt - 1 }, log },
      ...[{ ...raw, turnBased: true }, { ...raw, endedAt: source.endedAt + 1 },
        { ...raw, actions: raw.actions.slice(0, -1) }, { ...raw, actions: [...raw.actions, raw.actions[0]] },
        { ...raw, actions: [...raw.actions.slice(0, 2), { ...raw.actions[2], playerId: 'p2' }, ...raw.actions.slice(3)] },
      ].map(log => ({ source, log })),
    ];
    expect(reviewGame({ source, log: raw }).status).toBe('ready');
    expect(requests.map(reviewGame)).toEqual(requests.map(() => ({ version: 1, status: 'unavailable', decisions: [] })));
  });

  it('keeps visible card descriptions concise and independent of internal IDs', () => {
    const options = reviewGame(paymentGame(false)).detail?.alternatives;
    expect(options?.map(item => item.label)).toContain('Pay $2 with Utility');
    const list = reviewGame({ ...paymentGame(false), index: undefined });
    expect(list.decisions[0].played).toBe('Place Orange property');
  });
});
