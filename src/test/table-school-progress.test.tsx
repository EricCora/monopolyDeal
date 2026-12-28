import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { TableSchool } from '../school/TableSchool';

beforeEach(() => localStorage.clear());

it('ticks a lesson once it is finished, and keeps the tick', () => {
  const view = () => render(<TableSchool onHome={() => {}} onOpenRules={() => {}} reducedMotion />);
  const first = view();
  const rent = () => screen.getByRole('button', { name: /Pay rent, keep your set/ });
  expect(within(rent()).queryByRole('img', { name: 'Finished' })).not.toBeInTheDocument();
  fireEvent.click(rent());
  fireEvent.click(screen.getByRole('button', { name: 'Auto-select Payment' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm Payment of $1' }));
  first.unmount();
  view();
  expect(within(rent()).getByRole('img', { name: 'Finished' })).toBeVisible();
  expect(screen.getAllByRole('img', { name: 'Finished' })).toHaveLength(1);
});
