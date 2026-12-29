import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import App from '../App';
import { applyAction, createGame } from '../engine';
import { loadActiveGame, upsertSavedGameSlot } from '../persistence/storage';
import { defaultDailyChallenge } from '../stats';
import { dailyOpeningHand } from '../stats/homePanel';

afterEach(() => localStorage.clear());

it('keeps the daily seed and goal when retrying from the final play', async () => {
  const daily = defaultDailyChallenge();
  let game = createGame({ seed: daily.seed, players: [
    { id: 'p1', name: 'You' }, { id: 'p2', name: 'Daily Rival', controller: 'bot' },
  ] });
  game.turn.phase = 'action';
  game.players[0].hand = ['deal_breaker#1'];
  game.players[1].hand = [];
  for (const color of ['brown', 'dark_blue', 'utility'] as const) {
    game.players[color === 'utility' ? 1 : 0].properties[color] = [1, 2].map(n => ({
      assignedColor: color, cardId: color + '_1#' + n,
    }));
  }
  game = applyAction(game, { type: 'play_action', playerId: 'p1', cardId: 'deal_breaker#1', targetPlayerId: 'p2' }).state;
  game = applyAction(game, { type: 'counter_response', playerId: 'p2', useJustSayNo: false }).state;
  game = applyAction(game, { type: 'deal_breaker_pick', playerId: 'p1', color: 'utility' }).state;
  expect(game.winnerId).toBe('p1');
  upsertSavedGameSlot({ gameState: game, matchMode: 'daily_challenge' });
  render(<App />);
  for (const name of [/Saved Games/i, /^Load$/, /Watch final play/i, /Rematch|Retry today/i]) {
    fireEvent.click(screen.getByRole('button', { name }));
  }
  await waitFor(() => expect(loadActiveGame()?.matchMode).toBe('daily_challenge'));
  expect(loadActiveGame()?.gameState.players[0].hand).toEqual(dailyOpeningHand(daily.seed));
  expect(screen.getByText(/Daily goal: win by turn/)).toBeVisible();
});
