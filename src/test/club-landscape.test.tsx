import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createGame } from '../engine/game';
import { ClubOpponent, ClubSeat } from '../ui/table/ClubSeat';
import { PlayChooser } from '../ui/components/PlayChooser';

function publicSeat() {
  const [player] = createGame({ seed: 13, players: [{ id: 'a', name: 'Jordan' }, { id: 'b', name: 'Eric' }] }).players;
  player.hand = ['deal_breaker#private'];
  player.bank = ['money_5#public'];
  player.properties.brown = [{ cardId: 'brown_1#1', assignedColor: 'brown' }];
  player.properties.yellow = [1, 2, 3].map(id => ({ cardId: `yellow_1#${id}`, assignedColor: 'yellow' as const }));
  return player;
}

describe('landscape Club table', () => {
  it('shows a completed color first, indicates the active seat and does not leak hand contents', () => {
    const open = vi.fn();
    const { container } = render(<ClubOpponent player={publicSeat()} goal={3} active selected={false} onOpen={open} />);
    const button = screen.getByRole('button', { name: /Inspect Jordan, 1 of 3 sets, bank \$5/ });
    expect(button).toHaveAttribute('aria-current', 'true');
    expect(container.querySelector('.club-suits > span')).toHaveAttribute('title', 'Yellow · ✓');
    expect(screen.getByTitle('Brown · 1/2')).toBeInTheDocument();
    expect(container.innerHTML).not.toContain('private');
    fireEvent.click(button);
    expect(open).toHaveBeenCalledOnce();
  });

  it('opens the same three-card deed that produced the displayed six dollars', () => {
    const onLane = vi.fn();
    render(<ClubSeat player={publicSeat()} me goal={3} onBank={vi.fn()} onOpen={vi.fn()} onLane={onLane} laneClass={() => ''} />);
    fireEvent.click(screen.getByRole('button', { name: /Yellow · Complete, rent \$6/ }));
    expect(onLane.mock.calls[0][0].entries).toHaveLength(3);
  });

  it('explains both equally doubled charges without implying one pays more', () => {
    const onChoose = vi.fn();
    render(<PlayChooser docked confirmRisky cardId="rent_red_yellow#1" onClose={vi.fn()} onChoose={onChoose}
      options={['Red', 'Yellow'].map(id => ({
        id, label: `Charge rent on ${id}`, charge: 'Double Rent: $2 ×2 = $4', requiresConfirmation: true, riskLevel: 'medium',
      }))} />);
    expect(screen.queryByText('Big play')).toBeNull();
    expect(screen.getAllByText('Double Rent: $2 ×2 = $4')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: /Yellow/ }));
    expect(onChoose).toHaveBeenCalledWith('Yellow');
  });
});
