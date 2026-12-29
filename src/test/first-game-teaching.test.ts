import { describe, expect, it } from 'vitest';
import { createGame } from '../engine';
import { FIRST_GAME_TIPS, firstGameTip } from '../walkthrough/firstGame';

const open = () => createGame({ seed: 1, players: [{ id: 'p1', name: 'You' }, { id: 'p2', name: 'Bot', controller: 'bot' }] });

describe('First game teaching', () => {
  it('says money and property play on one tap', () => {
    expect(FIRST_GAME_TIPS.play).toMatch(/money.*property.*right away/i);
  });

  it('still explains an attack that was answered for the player', () => {
    const game = open();
    game.history.push({ timestamp: 0, type: 'sly_deal', message: 'Bot stole a card.', details: { kind: 'property_steal', sourcePlayerId: 'p2', targetPlayerId: 'p1', cardIds: ['brown_1#1'], mode: 'sly_deal' } });
    expect(firstGameTip(game, { kind: 'draw', playerId: 'p1', text: '' }, 'p1')).toBe('charged');
  });
});
