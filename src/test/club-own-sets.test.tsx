/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createGame, type PlayerState } from '../engine';
import { ClubSeat } from '../ui/table/ClubSeat';

const colors = ['brown', 'light_blue', 'pink', 'orange', 'red', 'yellow', 'green', 'dark_blue', 'railroad', 'utility'] as const;

function seat(count: number, me = true) {
  const game = createGame({ players: [{ id: 'p1', name: 'You' }, { id: 'p2', name: 'Ada' }], seed: 11 });
  const player: PlayerState = { ...game.players[0], properties: { ...game.players[0].properties } };
  for (const color of colors.slice(0, count)) {
    player.properties[color] = [{ cardId: `${color}_1#1`, assignedColor: color }];
  }
  const { container } = render(<ClubSeat player={player} me={me} goal={3} onOpen={() => {}} onBank={() => {}} onLane={() => {}} laneClass={() => ''} />);
  return {
    seat: container.querySelector<HTMLElement>('.club-seat')!,
    rail: container.querySelector<HTMLElement>('.club-deeds')!,
  };
}

describe('own sets on the landscape table', () => {
  it('packs six or more colors into two rows that keep every set', () => {
    for (const count of [6, 7, 10]) {
      const { seat: root, rail } = seat(count);
      expect(root.classList.contains('two-rows')).toBe(true);
      expect(rail.style.getPropertyValue('--deed-columns')).toBe(String(Math.ceil(count / 2)));
      expect(rail.querySelectorAll('.club-deed')).toHaveLength(count);
    }
  });

  it('keeps one row for five colors and for a rival', () => {
    expect(seat(5).seat.classList.contains('two-rows')).toBe(false);
    expect(seat(8, false).seat.classList.contains('two-rows')).toBe(false);
  });

  it('uses two rows only when the screen is tall enough, and fades the hidden edge', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/ui/theme/club.css'), 'utf8');
    expect(css).toMatch(/@media\s*\(min-height:\s*375px\)\s*{[\s\S]*\.club-seat\.two-rows \.club-deeds\s*{[^}]*grid-template-columns:\s*repeat\(var\(--deed-columns\),\s*minmax\(56px/);
    expect(css).toMatch(/\.club-deeds\[data-after\]\s*{[^}]*mask-image/);
  });
});
