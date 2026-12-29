import { describe, expect, it } from 'vitest';
import { chooseMonteCarloAction } from '../ai/rollout';
import { applyAction, createGame, getLegalActions, type Action, type GameState } from '../engine';

function opening(seed: number, matchReport = true): GameState {
  const move = (game: GameState, action: Action) => {
    const result = applyAction(game, action);
    if (result.error) throw new Error(result.error.message);
    return result.state;
  };
  let game = createGame({ seed, players: [{ id: 'p1', name: 'You' }, { id: 'p2', name: 'House Bot', controller: 'bot' }] });
  game = move(move(move(game, { type: 'draw_cards', playerId: 'p1' }), { type: 'pass_turn', playerId: 'p1' }), { type: 'draw_cards', playerId: 'p2' });
  if (!matchReport) return game;
  const cards = [...game.drawPile, ...game.players.flatMap((player) => player.hand)];
  const take = (id: string) => cards.splice(cards.findIndex((card) => card.startsWith(id + '#')), 1)[0];
  game.players[1].hand = ['deal_breaker', 'yellow_1', 'pass_go', 'wild_red_yellow', 'sly_deal', 'sly_deal', 'red_1'].map(take);
  game.players[0].properties.pink = [take('pink_1'), take('pink_1')].map((cardId) => ({ cardId, assignedColor: 'pink', setId: 'p1:pink:1' }));
  game.players[0].hand = cards.splice(0, 6);
  game.drawPile = cards;
  return game;
}

describe('Hard opening tempo', () => {
  // A long cap keeps the app's heuristic search order without depending on CI machine speed.
  const options = { simulations: 18, depth: 11, timeBudgetMs: 60_000 };
  it.each([2, 3])('does not pass a full opening with Pass Go in the reported position (seed %d)', (seed) => {
    const game = opening(seed);
    const legal = getLegalActions(game, 'p2');
    expect(legal.some((item) => item.action.type === 'pass_turn')).toBe(true);
    expect(chooseMonteCarloAction(game, 'p2', legal, options)?.action.type).not.toBe('pass_turn');
  });
  it('leaves pass available if the player has no useful draw action', () => {
    const game = opening(42, false);
    const legal = getLegalActions(game, 'p2');
    expect(legal.some((item) => item.action.type === 'play_property')).toBe(true);
    expect(legal.some((item) => item.action.type === 'pass_turn')).toBe(true);
    expect(['play_property', 'play_to_bank', 'play_action']).toContain(chooseMonteCarloAction(game, 'p2', legal, options)?.action.type);
  });
});
