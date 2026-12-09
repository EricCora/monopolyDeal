import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { applyAction, createGame, type Action, type GameState } from '../engine';
import { FinalPlayView } from '../features/finalPlay/FinalPlayView';
import { finalPlayUrl, getFinalPlay, parseFinalPlay } from '../features/finalPlay/replay';

function oneSetAway() {
  const game = createGame({ seed: 41, players: [{ id: 'p1', name: 'Alex & Jo' }, { id: 'p2', name: 'Sam 🐈' }] });
  game.turn.phase = 'action';
  game.players[0].properties.brown = [
    { cardId: 'brown_1#1', assignedColor: 'brown' },
    { cardId: 'brown_1#2', assignedColor: 'brown' },
  ];
  game.players[0].properties.dark_blue = [
    { cardId: 'dark_blue_1#1', assignedColor: 'dark_blue' },
    { cardId: 'dark_blue_1#2', assignedColor: 'dark_blue' },
  ];
  game.players[1].properties.utility = [
    { cardId: 'utility_1#1', assignedColor: 'utility' },
    { cardId: 'utility_1#2', assignedColor: 'utility' },
  ];
  game.players[0].hand = ['deal_breaker#1', 'just_say_no#1', 'money_1#secret'];
  game.players[1].hand = ['just_say_no#2'];
  return game;
}

function play(game: GameState, action: Action) {
  const result = applyAction(game, action);
  expect(result.error).toBeUndefined();
  return result.state;
}

function stealAttempt(game: GameState) {
  return play(game, { type: 'play_action', playerId: 'p1', cardId: 'deal_breaker#1', targetPlayerId: 'p2' });
}

function pickSet(game: GameState) {
  return play(game, { type: 'deal_breaker_pick', playerId: 'p1', color: 'utility' });
}

function doubleCounterWin() {
  let game = stealAttempt(oneSetAway());
  game = play(game, { type: 'counter_response', playerId: 'p2', useJustSayNo: true, cardId: 'just_say_no#2' });
  game = play(game, { type: 'counter_response', playerId: 'p1', useJustSayNo: true, cardId: 'just_say_no#1' });
  game = play(game, { type: 'counter_response', playerId: 'p2', useJustSayNo: false });
  return pickSet(game);
}

describe('final play', () => {
  it('round trips the public exchange without serializing private game state', () => {
    const game = doubleCounterWin();
    const replay = getFinalPlay(game, true)!;
    expect(replay).toEqual({
      version: 1, variant: 'classic', winner: 'Alex & Jo', rival: 'Sam 🐈', color: 'utility',
      cards: ['utility_1', 'utility_1'], counters: 2, winningSets: 3,
      match: game.createdAt,
    });
    const link = new URL(finalPlayUrl(replay, 'https://example.test'));
    expect(link.pathname).toBe('/final-play');
    expect(link.search).toBe('');
    expect(parseFinalPlay(link.hash)).toEqual(replay);
    expect(decodeURIComponent(link.hash)).not.toMatch(/p1|p2|secret|drawPile|sessionToken|utility_1#/);
  });

  it('includes an uncontested winning steal and excludes an unfinished or unrelated match', () => {
    const game = oneSetAway();
    game.players[1].hand = [];
    const unstoppedSteal = (state: GameState) => play(stealAttempt(state), {
      type: 'counter_response', playerId: 'p2', useJustSayNo: false,
    });
    expect(getFinalPlay(pickSet(unstoppedSteal(game)))?.counters).toBe(0);
    expect(getFinalPlay(stealAttempt(oneSetAway()))).toBeNull();

    game.players[0].properties.dark_blue.pop();
    expect(getFinalPlay(pickSet(unstoppedSteal(game)))).toBeNull();

    const finished = doubleCounterWin();
    finished.history.push({ timestamp: 1, type: 'draw', message: 'Other ending' });
    expect(getFinalPlay(finished)).toBeNull();
  });

  it('rejects malformed replay links and unknown cards', () => {
    const replay = getFinalPlay(doubleCounterWin())!;
    const hash = (data: unknown) => '#' + encodeURIComponent(JSON.stringify(data));
    expect(parseFinalPlay('#%')).toBeNull();
    expect(parseFinalPlay(hash({ ...replay, cards: ['unknown'] }))).toBeNull();
    expect(parseFinalPlay(hash({ ...replay, counters: 1 }))).toBeNull();
    expect(parseFinalPlay(hash({ ...replay, match: 'not a timestamp' }))).toBeNull();
  });

  it('shows counters in order, moves the cards, and can play again', () => {
    vi.useFakeTimers();
    try {
      render(<FinalPlayView replay={getFinalPlay(doubleCounterWin())!} reducedMotion shared onClose={() => {}} />);
      const advance = (duration: number) => act(() => { vi.advanceTimersByTime(duration); });
      expect(within(screen.getByRole('region', { name: 'Defender' })).getByRole('group', { name: 'Utility set' })).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
      advance(2000);
      expect(screen.getByRole('status')).toHaveTextContent('Alex & Jo plays Deal Breaker on Sam');
      fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
      advance(1650);
      expect(screen.getByRole('status')).toHaveTextContent('Sam 🐈 plays Just Say No.');
      advance(1650);
      expect(screen.getByRole('status')).toHaveTextContent('Alex & Jo plays Just Say No.');
      advance(1650);
      expect(within(screen.getByRole('region', { name: 'Attacker' })).getByRole('group', { name: 'Utility set' })).toBeVisible();
      advance(1450);
      expect(screen.getByRole('status')).toHaveTextContent('Alex & Jo wins!');
      fireEvent.click(screen.getByRole('button', { name: 'Play again' }));
      expect(screen.getByRole('status')).toHaveTextContent('plays Deal Breaker');
    } finally {
      vi.useRealTimers();
    }
  });
});
