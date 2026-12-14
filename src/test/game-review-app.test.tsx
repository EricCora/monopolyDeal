import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import App from '../App';
import { saveActiveReplay } from '../persistence/replays';
import { saveActiveGame } from '../persistence/storage';
import { replayPositions } from '../replay/positions';
import { request } from '../review/host';
import { completedGame } from './game-review-recording';

// jsdom has no workers. Exercise the real, serialized worker request and UI
// asynchronously without faking the answer or touching a network service.
class ReviewWorker {
  static count = 0;
  onmessage?: (event: MessageEvent<string>) => void;
  timer?: ReturnType<typeof setTimeout>;
  constructor() { ReviewWorker.count++; }
  postMessage({ opening, index, preview, history }: {
    opening: string | null; index: number | null; preview?: boolean; history?: string[];
  }) {
    this.timer = setTimeout(() => this.onmessage?.(new MessageEvent('message', {
      data: request(opening, index, preview, history),
    })), 5);
  }
  terminate() { clearTimeout(this.timer); }
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('opts in only after a real solo loss, compares that payment, scrubs and tries another move without overwriting it', async () => {
  localStorage.clear();
  vi.stubGlobal('Worker', ReviewWorker);
  const { log } = completedGame();
  const prefix = { initial: log.initial, actions: log.actions.slice(0, 27) };
  saveActiveGame(replayPositions(prefix)[27], 'practice');
  saveActiveReplay(prefix);
  render(<App />);
  const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  click(/Continue game/i);
  expect(screen.queryByRole('button', { name: 'Review Match' })).toBeNull();
  click(/Pay with Utility/i);
  click('Confirm Payment of $2');
  await screen.findByRole('button', { name: 'Review Match' }, { timeout: 5000 });
  const original = Object.fromEntries(Object.entries(localStorage));
  click('Watch Replay');
  expect(screen.queryByRole('button', { name: /Show review details/ })).toBeNull();
  click('Close replay');
  expect(ReviewWorker.count).toBe(0);
  click('Review Match');
  const panel = await screen.findByRole('dialog', { name: 'Game Review' });
  await within(panel).findByText('Blunder', {}, { timeout: 5000 });
  expect(ReviewWorker.count).toBeGreaterThan(0);
  expect(panel).toHaveTextContent('Turn 4 · Move 28');
  expect(panel).toHaveTextContent('Best supported alternative');
  click('See in replay');
  expect(screen.getByText('Move 27 of 28')).toBeVisible();
  click('Next move');
  expect(screen.getByText('Move 28 of 28')).toBeVisible();
  click('Previous move');
  click(/Show review details/);
  click('Try another move');
  expect(screen.getByRole('button', { name: 'Confirm Payment of $0' })).toBeDisabled();
  click('Game menu');
  click('Back to Replay');
  expect(screen.getByText('Move 27 of 28')).toBeVisible();
  expect(screen.getByRole('button', { name: /Show review details/ })).toBeVisible();
  click('Close replay');
  expect(screen.getByRole('button', { name: 'Review Match' })).toBeVisible();
  expect(Object.fromEntries(Object.entries(localStorage))).toEqual(original);
}, 15000);
