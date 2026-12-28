import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import App from '../App';
import { applyAction, createGame } from '../engine';
import { saveActiveGame } from '../persistence/storage';

afterEach(() => localStorage.clear());

it('heads the destination chooser with the taken card and tells its options apart, whichever side was picked first', () => {
  const game = createGame({
    seed: 13,
    players: [
      { id: 'p1', name: 'You', controller: 'human' },
      { id: 'p2', name: 'House Bot', controller: 'bot', botDifficulty: 'easy' },
    ],
  });
  game.turn = { phase: 'action', playsUsed: 0, doubleRentMultiplier: 1, endingTurn: false };
  game.currentPlayerIndex = 0;
  game.players[0].properties.brown = [{ cardId: 'brown_1#1', assignedColor: 'brown' }];
  game.players[1].properties.red = [{ cardId: 'wild_red_yellow#1', assignedColor: 'red' }];
  game.players[0].hand = ['forced_deal#1'];
  let state = applyAction(game, { type: 'play_action', playerId: 'p1', cardId: 'forced_deal#1', targetPlayerId: 'p2' }).state;
  state = applyAction(state, { type: 'counter_response', playerId: 'p2', useJustSayNo: false }).state;
  saveActiveGame(state, 'practice');

  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: /continue/i }));
  // Take first, then give: the second tap is the Brown card.
  fireEvent.click(screen.getByRole('button', { name: /^Take Wild Red\/Yellow/ }));
  fireEvent.click(screen.getByRole('button', { name: /^Give Brown/ }));

  const chooser = screen.getByRole('dialog');
  expect(within(chooser).getByRole('heading')).toHaveTextContent('Wild Red/Yellow');
  expect(within(chooser).getByRole('button', { name: /Put in Red/ })).toBeInTheDocument();
  expect(within(chooser).getByRole('button', { name: /Put in Yellow/ })).toBeInTheDocument();
});
