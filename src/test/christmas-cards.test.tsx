import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import sheets from '../../apps/ios/App/Assets.xcassets/ChristmasCardMap.dataset/ChristmasCards.json';
import { getDeckDefinitions } from '../cards/catalog';
import { ChristmasScene, ChristmasScore } from '../ui/christmas/ChristmasScene';
import { christmasCard } from '../ui/christmas/theme';
import { CardView } from '../ui/components/CardView';
import { GameShell } from '../ui/layout/GameShell';

describe('Christmas miniatures', () => {
  it('maps both complete decks to real, distinct pictures, including every repeated card', () => {
    const illustrations = new Map<string, string>();
    for (const variant of ['classic', 'no_mercy'] as const) {
      for (const card of getDeckDefinitions(variant)) {
        for (let copy = 1; copy <= card.quantity; copy++) {
          const instance = `${card.id}#${copy}`;
          const key = instance;
          const picture = christmasCard(card, instance);
          expect(picture, key).toBeDefined();
          expect(picture?.backgroundImage, key).toMatch(/Christmas\w+\.jpg/);
          const position = JSON.stringify(picture);
          if (illustrations.has(key)) expect(position).toBe(illustrations.get(key));
          illustrations.set(key, position);
          if (copy === 1) {
            expect(christmasCard(card, card.id)).toEqual(picture);
            expect(christmasCard(card, `${card.id}#legacy`)).toEqual(picture);
          }
        }
      }
    }
    const ids = Object.values(sheets).flat();
    expect(ids.sort()).toEqual([...illustrations.keys()].sort());
    expect(new Set(illustrations.values()).size).toBe(illustrations.size);
    expect(Object.values(sheets).every(sheet => sheet.length <= 16)).toBe(true);
  });

  it.each(['christmas', 'christmas_pink'] as const)('keeps card information live in %s', tableStyle => {
    const { container } = render(
      <GameShell tableStyle={tableStyle}>
        <CardView cardId="railroad_1#4" />
        <CardView cardId="wild_red_yellow#2" assignedColor="yellow" />
        <CardView cardId="double_rent_green_dark_blue#1" gameVariant="no_mercy" />
        <CardView cardId="money_15#1" gameVariant="no_mercy" />
        <CardView cardId="__hidden__" faceUp={false} />
      </GameShell>,
    );
    expect(container.querySelectorAll('.christmas-art[aria-hidden=true]')).toHaveLength(4);
    expect(container.querySelector('.card-rent-step.is-fullset')).toHaveTextContent('$4');
    expect(container.querySelector('.card-wild-band:not(.is-flipped)')).toHaveTextContent('Yellow');
    expect(container.querySelector('.card-emblem-rent-word.is-double')).toHaveTextContent('x2');
    expect(container.querySelector('.face-action .card-title')).toHaveTextContent('Double Rent Green/Dark Blue');
    expect(container.querySelector('.card-money-amount')).toHaveTextContent('$15');
    const back = screen.getByRole('button', { name: 'Hidden card' });
    expect(back.querySelector('.christmas-art')).toBeNull();
    expect(back.outerHTML).not.toContain('__hidden__');
  });

  it('tracks actual gains, losses and custom goals, and removes decoration in high contrast or another style', () => {
    const table = (count: number, goal: number, highContrast = false, tableStyle: 'christmas' | 'carbon' = 'christmas') => (
      <GameShell tableStyle={tableStyle} highContrast={highContrast} reducedMotion>
        <ChristmasScene surface="table" />
        <ChristmasScore count={count} goal={goal} />
        <CardView cardId="pink_1" />
      </GameShell>
    );
    const { container, rerender } = render(table(0, 2));
    const lights = () => container.querySelectorAll('.christmas-score [data-lit=true]');
    expect(container.querySelector('.game-shell')).toHaveAttribute('data-still', 'true');
    expect(container.querySelectorAll('.christmas-score > span')).toHaveLength(2);
    expect(lights()).toHaveLength(0);
    expect(container.querySelector('.christmas-art')).not.toBeNull();
    rerender(table(2, 2));
    expect(lights()).toHaveLength(2);
    rerender(table(1, 4));
    expect(lights()).toHaveLength(1);
    expect(container.querySelectorAll('.christmas-score > span')).toHaveLength(4);
    for (const fallback of [table(1, 4, true), table(1, 4, false, 'carbon')]) {
      rerender(fallback);
      expect(container.querySelector('.christmas-art, .christmas-scene, .christmas-score')).toBeNull();
      expect(screen.getByRole('button', { name: 'Pink card' })).toBeInTheDocument();
    }
  });
});
