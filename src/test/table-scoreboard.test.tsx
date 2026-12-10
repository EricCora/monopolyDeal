import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createGame } from '../engine/game';
import { TableScoreboard } from '../ui/table/TableScoreboard';
import { tableScoreboard } from '../ui/table/tableScoreboardModel';

function publicBoard() {
  const [player] = createGame({ seed: 42, players: [{ id: 'p1', name: 'Player' }, { id: 'p2', name: 'Friend' }] }).players;
  player.hand = ['deal_breaker#private'];
  player.bank = ['money_5#public', 'money_1#public'];
  player.properties.brown = [
    { cardId: 'brown_1#b1', assignedColor: 'brown', setId: 'first' },
    { cardId: 'brown_1#b2', assignedColor: 'brown', setId: 'first' },
    { cardId: 'brown_1#b3', assignedColor: 'brown', setId: 'second' },
    { cardId: 'brown_1#b4', assignedColor: 'brown', setId: 'second' },
  ];
  player.properties.dark_blue = [
    { cardId: 'dark_blue_1#d1', assignedColor: 'dark_blue' },
    { cardId: 'dark_blue_1#d2', assignedColor: 'dark_blue' },
  ];
  player.properties.green = [{ cardId: 'green_1#g1', assignedColor: 'green' }];
  return player;
}

describe('public table scoreboards', () => {
  it('counts distinct finished colors, keeps distinct completed colors visible before any duplicate or unfinished set, and renders only public information', () => {
    const player = publicBoard();
    const score = tableScoreboard(player, 'classic', 3, false);
    expect(score).toMatchObject({ complete: 2, bank: 6, nearWin: true });
    expect(score.lanes.map((lane) => lane.color)).toEqual(['brown', 'dark_blue', 'brown', 'green']);
    expect(JSON.stringify(score)).not.toContain('private');
    const { container } = render(<TableScoreboard player={player} variant="classic" goal={3} finished={false} />);
    expect(container.querySelector('[data-near-win="true"]')).toBeTruthy();
    expect(screen.getByText('1 away')).toBeInTheDocument();
    expect(screen.getByText('DB 2/2 ✓')).toBeInTheDocument();
    expect(screen.queryByText('Gr 1/3')).not.toBeInTheDocument();
    expect(screen.getByText('Br 2/2 ✓')).toBeInTheDocument();
    expect(screen.getByText('+2')).toBeInTheDocument();
    expect(screen.getByText(/2 of 3 sets complete. Bank 6 dollars/)).toBeInTheDocument();
  });

  it('does not show a win threat after the game finishes or against a different goal', () => {
    expect(tableScoreboard(publicBoard(), 'classic', 3, true).nearWin).toBe(false);
    expect(tableScoreboard(publicBoard(), 'classic', 4, false).nearWin).toBe(false);
  });
});
