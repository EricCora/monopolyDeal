import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PlayChooser } from '../ui/components/PlayChooser';

describe('PlayChooser', () => {
  it('renders numbered options and color-highlighted label tokens', () => {
    render(
      <PlayChooser
        cardId="wild_all#1"
        cardLabel="Wild Any"
        options={[
          { id: 'a', label: 'Play Wild Any to Light Blue' },
          { id: 'b', label: 'Play Wild Any to Green' },
        ]}
        onChoose={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText('1.')).toBeInTheDocument();
    expect(screen.getByText('2.')).toBeInTheDocument();
    expect(document.querySelector('.action-color-token.is-any')?.textContent).toMatch(/any/i);
    expect(document.querySelector('.action-color-token.is-light-blue')?.textContent).toMatch(/light blue/i);
  });

  it('shows Big play only on options that keep the badge', () => {
    render(
      <PlayChooser
        cardId="rent_color#1"
        cardLabel="Rent (Any Color)"
        confirmRisky
        options={[
          { id: 'a', label: 'Charge Dark Blue rent', requiresConfirmation: true, riskLevel: 'medium' },
          { id: 'b', label: 'Charge Yellow rent', requiresConfirmation: true, riskLevel: 'medium', hideRiskBadge: true },
        ]}
        onChoose={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getAllByText('Big play')).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Dark Blue/ }).textContent).toContain('Big play');
  });
});
