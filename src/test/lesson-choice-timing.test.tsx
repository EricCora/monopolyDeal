import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { TableSchool } from '../school/TableSchool';

it('keeps the chooser off the hand until the learner selects a card', () => {
  render(<TableSchool onHome={() => {}} onOpenRules={() => {}} reducedMotion />);
  fireEvent.click(screen.getByRole('button', {name: 'No Mercy · Create a debt'}));
  expect(screen.queryByRole('button', {name: /Play Yoink! on Rival/})).toBeNull();
  fireEvent.click(screen.getByRole('button', {name: 'Yoink! card'}));
  expect(screen.getByRole('button', {name: /Play Yoink! on Rival/})).toBeVisible();
});
