import { expect, it } from 'vitest';
import { applyAction, createGame } from '../engine';
import { resolveSpotlight } from '../ui/table/spotlight';

it('never borrows the previous turn’s actor for a batched Heist', () => {
  const before = createGame({ seed: 42, variant: 'no_mercy',
    players: ['A', 'B', 'C'].map(id => ({ id, name: id, controller: 'bot' as const })) });
  before.turn.phase = 'action';
  before.currentPlayerIndex = 0;
  before.players[0].hand = ['pass_go_go_go#1'];
  before.players[0].bank = ['money_5#1'];
  before.players[1].hand = ['heist#1'];
  const play = applyAction(before, { type: 'play_action', playerId: 'A', cardId: 'pass_go_go_go#1' });
  const pass = applyAction(play.state, { type: 'pass_turn', playerId: 'A' });
  const draw = applyAction(pass.state, { type: 'draw_cards', playerId: 'B' });
  const end = applyAction(draw.state, { type: 'play_action', playerId: 'B', cardId: 'heist#1' });
  for (const result of [play, pass, draw, end]) expect(result.error).toBeUndefined();
  expect(resolveSpotlight(before, end.state, 'C')).toMatchObject({ cardId: 'heist#1', playerId: 'B' });
  expect(resolveSpotlight(before, { ...end.state, pending: null }, 'C')).toBeNull();
});
