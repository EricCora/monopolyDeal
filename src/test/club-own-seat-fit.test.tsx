import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createGame } from '../engine';
import { ClubSeat } from '../ui/table/ClubSeat';

const css = readFileSync(resolve(process.cwd(), 'src/ui/theme/club.css'), 'utf8');

describe('your own club seat with many colors', () => {
  it('breaks its count line only between the two counts, so neither is cut', () => {
    const [player] = createGame({ seed: 13, players: [{ id: 'a', name: 'Jordan' }, { id: 'b', name: 'Eric' }] }).players;
    const { container } = render(<ClubSeat player={player} me goal={3} onBank={vi.fn()} onOpen={vi.fn()} onLane={vi.fn()} laneClass={() => ''} />);
    const line = container.querySelector('.club-identity small')!;
    expect(line.textContent).toBe(`0/3 sets · ${player.hand.length} cards`);
    expect(Array.from(line.querySelectorAll('.club-count'), (part) => part.textContent))
      .toEqual(['0/3 sets ·', `${player.hand.length} cards`]);
    expect(css).toMatch(/\.club-table \.club-seat\.mine \.club-identity small\s*\{[^}]*white-space:\s*normal/);
    expect(css).toMatch(/\.club-count\s*\{[^}]*white-space:\s*nowrap/);
  });

  it('keeps the second row and its shadow inside the panel', () => {
    // Rows start at the top with three pixels between, leaving the spare height below.
    const rail = /\/\* Room under the second row\. \*\/[\s\S]*?\.club-deeds\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rail).toContain('align-content:start');
    expect(rail).toContain('row-gap:3px');
    expect(rail).toContain('padding:1px 3px 0');
  });
});
