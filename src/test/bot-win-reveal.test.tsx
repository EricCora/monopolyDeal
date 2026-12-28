import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import App from '../App';
import { createGame } from '../engine';
import { saveActiveGame } from '../persistence/storage';

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

it.each([false, true])('shows a neutral, skippable bot win with reduced effects %s', (reducedEffects) => {
  vi.useFakeTimers();
  localStorage.setItem('monopolyDeal.uiPreferences.v1', JSON.stringify({ version: 1, reducedEffects }));
  saveActiveGame(createGame({
    seed: 116,
    ruleset: { winCompleteSets: 1 },
    players: [
      { id: 'p1', name: 'You', controller: 'human' },
      { id: 'p2', name: 'House Bot', controller: 'bot', botDifficulty: 'easy' },
    ],
  }), 'practice');
  const { container } = render(<App />);
  fireEvent.click(screen.getByRole('button', { name: /continue/i }));
  fireEvent.click(screen.getByRole('button', { name: /draw cards/i }));
  fireEvent.click(screen.getByRole('button', { name: /pass turn/i }));
  for (let step = 0; step < 3; step++) act(() => { vi.advanceTimersByTime(480); });

  const dialog = screen.getByRole('dialog', { name: 'Winning play' });
  expect(dialog).toHaveTextContent('Dark Blue set complete');
  expect(dialog).toHaveAttribute('data-phase', reducedEffects ? 'sets' : 'play');
  expect(dialog).toHaveTextContent(reducedEffects ? '1 of 1 sets' : '0 of 1 sets');
  expect(dialog).toHaveTextContent('House Bot wins');
  expect(dialog).not.toHaveTextContent('wins!');
  act(() => { vi.advanceTimersByTime(920); });
  expect(dialog).toHaveTextContent('1 of 1 sets');
  expect(screen.getByLabelText('Dark Blue, winning set')).toBeInTheDocument();
  if (reducedEffects) fireEvent.click(screen.getByRole('button', { name: 'Show results' }));
  else act(() => { vi.advanceTimersByTime(930); });
  expect(dialog).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Defeat' })).toBeInTheDocument();
  expect(container.querySelector('.confetti-dot')).toBeNull();
});
