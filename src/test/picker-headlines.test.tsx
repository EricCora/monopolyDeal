import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import App from '../App';
import { createGame } from '../engine';
import { saveActiveGame } from '../persistence/storage';
import type { PendingInteraction } from '../engine/types';
import { canCancelPick, selectionHeadline } from '../ui/table/promptCopy';

afterEach(() => localStorage.clear());

// The same cases as DealKit's PromptCopyTests.
const deal = { sourcePlayerId: 'p1', targetPlayerId: 'p2', actionCardId: 'x' };

describe('picker headlines', () => {
  it('are short, whoever the other player is', () => {
    const headline = (kind: string, payload: object) => selectionHeadline({ kind, payload } as PendingInteraction);
    expect(headline('sly_deal', deal)).toBe('Steal a property');
    expect(headline('forced_deal', deal)).toBe('Swap properties');
    expect(headline('deal_breaker', deal)).toBe('Steal a set');
    expect(headline('rent', { sourcePlayerId: 'p1', amount: 3, color: 'red' })).toBe('Choose who pays');
    expect(headline('payment', deal)).toBeNull();
    expect(selectionHeadline(undefined)).toBeNull();
  });

  it('offer Cancel only on the rent target, the one play that can still be taken back', () => {
    const pending = (kind: string) => ({ kind, payload: {} }) as PendingInteraction;
    expect(canCancelPick(pending('rent'), true)).toBe(true);
    expect(canCancelPick(pending('rent'), false)).toBe(false);
    for (const kind of ['sly_deal', 'forced_deal', 'deal_breaker', 'no_mercy']) expect(canCancelPick(pending(kind), true)).toBe(false);
  });
});

it('takes the rent card back when the target choice is cancelled', () => {
  const game = createGame({
    seed: 13,
    players: [
      { id: 'p1', name: 'You', controller: 'human' },
      { id: 'p2', name: 'House Bot', controller: 'bot', botDifficulty: 'easy' },
    ],
  });
  game.turn = { phase: 'action', playsUsed: 0, doubleRentMultiplier: 1, endingTurn: false };
  game.currentPlayerIndex = 0;
  game.players[0].properties.red = [{ cardId: 'red_1#1', assignedColor: 'red' }];
  game.players[0].hand = ['rent_color#1'];
  game.players[1].bank = ['money_5#1'];
  saveActiveGame(game, 'practice');

  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: /continue/i }));
  const hand = () => screen.queryAllByRole('button', { name: /Rent \(Any Color\)/i });
  fireEvent.click(hand()[0]);
  const dialog = screen.queryByRole('dialog');
  if (dialog) fireEvent.click(within(dialog).getAllByRole('button', { name: /red/i })[0]);
  expect(screen.getAllByText(/Choose a player|Choose who pays/).length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel rent' }));
  expect(hand().length).toBeGreaterThan(0);
  expect(screen.queryByRole('button', { name: 'Cancel rent' })).not.toBeInTheDocument();
});
