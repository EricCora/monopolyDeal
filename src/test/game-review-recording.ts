import { expect } from 'vitest';
import { actionAsRecorded } from '../engine/drawPick';
import { chooseHeuristicAction } from '../ai';
import { applyAction, createGame, getLegalActions, getNextPrompt, isGameOver, type Action } from '../engine';
import { buildMatchRecord } from '../stats';

export function completedGame(goal: 1 | 3 = 1, seed = 3446) {
  const initial = createGame({
    seed, ruleset: { winCompleteSets: goal },
    players: [{ id: 'p1', name: 'You' }, { id: 'p2', name: 'Ada', controller: 'bot' }],
  });
  let game = initial;
  const actions: Action[] = [];
  while (!isGameOver(game).done && actions.length < 240) {
    const actor = getNextPrompt(game).playerId;
    const legal = getLegalActions(game, actor);
    const action = chooseHeuristicAction(game, actor, legal)?.action ?? legal[0].action;
    const next = applyAction(game, action);
    if (next.error) throw new Error(next.error.code);
    actions.push(actionAsRecorded(game, next.state, action));
    game = next.state;
  }
  expect(isGameOver(game).done).toBe(true);
  if (goal === 1 && seed === 3446) expect(actions[27]).toMatchObject({ playerId: 'p1', type: 'pay_request', cards: ['hotel#2'] });
  return { log: { initial, actions }, source: buildMatchRecord(game, { mode: 'practice', surface: 'local' }) };
}
