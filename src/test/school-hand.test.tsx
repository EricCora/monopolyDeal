import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { TableSchool } from '../school/TableSchool';

it('plays a lesson directly from the visible hand and explains the outcome', () => {
  render(<TableSchool onHome={() => {}} onOpenRules={() => {}} reducedMotion />);
  fireEvent.click(screen.getByRole('button', {name: 'No Mercy · Create a debt'}));
  fireEvent.click(screen.getByRole('button', {name: 'Yoink! card'}));
  fireEvent.click(screen.getByRole('button', {name: /Play Yoink! on Rival/}));
  expect(screen.getByRole('status')).toHaveTextContent('owe one card');
});
