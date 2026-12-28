import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '../App';
import { createGame } from '../engine';
import { saveActiveGame } from '../persistence/storage';
import { LANDSCAPE_PHONE_QUERY } from '../ui/table/useLandscapePhone';

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('opens Table School from Home, pays rent both ways, and leaves the active save and stats untouched', () => {
  saveActiveGame(createGame({ seed: 123, players: [{ id: 'p1', name: 'A' }, { id: 'p2', name: 'B' }] }));
  vi.stubGlobal('matchMedia', (media: string) => ({
    media, matches: media === LANDSCAPE_PHONE_QUERY,
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
  render(<App />);
  const saved = { ...localStorage };

  fireEvent.click(screen.getByRole('button', { name: /table school/i }));
  fireEvent.click(screen.getByRole('button', { name: 'Pay rent, keep your set' }));
  expect(document.querySelector('.game-table-screen')).toHaveClass('is-landscape');
  fireEvent.click(screen.getAllByRole('button', { name: /pay with.*breaks complete set/i })[0]);
  fireEvent.click(screen.getByRole('button', { name: 'Confirm Payment of $1' }));
  expect(screen.getByText(/paying with a brown property broke/i)).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(screen.getByRole('button', { name: 'Confirm Payment of $0' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Auto-select Payment' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm Payment of $1' }));
  expect(screen.getByText(/bank covered the rent/i)).toBeInTheDocument();
  fireEvent.click(within(screen.getByRole('region', { name: 'Puzzle result' })).getByRole('button', { name: 'Back to Table School' }));
  fireEvent.click(screen.getByRole('button', { name: /^Home$/ }));

  expect(screen.getByRole('button', { name: /resume saved game/i })).toBeInTheDocument();
  // The finished lesson's tick is the only thing Table School may save.
  expect({ ...localStorage }).toEqual({ ...saved, 'monopoly-deal:school-done': '["rent"]' });
});

it('spends or saves Just Say No through the regular counter panel and restores both choices on retry', () => {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: /table school/i }));
  fireEvent.click(screen.getByRole('button', { name: 'Spend or save Just Say No' }));
  fireEvent.click(screen.getByRole('button', { name: /^Just Say No$/ }));
  expect(screen.getByText(/deal breaker took your complete brown set/i)).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(screen.getByRole('button', { name: /^Just Say No$/ })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: /^Accept$/ }));
  expect(screen.getByText(/it stopped deal breaker/i)).toBeInTheDocument();
  expect(screen.getByText('Just Say No!', { exact: true }).closest('[role="status"]')).toHaveTextContent('You');
});
