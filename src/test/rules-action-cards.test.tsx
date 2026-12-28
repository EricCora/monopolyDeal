import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import guide from '../../apps/ios/App/Assets.xcassets/ActionCardGuide.dataset/ActionCards.json';
import { getDeckDefinitions, type GameVariant } from '../cards/catalog';
import { RulesDrawer } from '../ui/components/RulesDrawer';

const variants: Array<[GameVariant, keyof typeof guide & ('classic' | 'noMercy'), string]> = [
  ['classic', 'classic', 'Action Cards: Classic'],
  ['no_mercy', 'noMercy', 'Action Cards: No Mercy'],
];

describe.each(variants)('Rules for %s action cards', (variant, key, heading) => {
  // Buildings are played like actions, so they need explaining too.
  const catalog = getDeckDefinitions(variant).filter((card) => card.kind === 'action' || card.kind === 'building');

  it('explains every action card in the catalog exactly once', () => {
    const explained = guide[key].flatMap((entry) => entry.cards);
    expect([...explained].sort()).toEqual(catalog.map((card) => card.id).sort());
    for (const entry of guide[key]) expect(entry.text.length).toBeGreaterThan(10);
  });

  it('shows each one in the Rules sheet', () => {
    render(<RulesDrawer onClose={() => {}} />);
    const section = screen.getByRole('region', { name: heading });
    for (const entry of guide[key]) {
      expect(within(section).getByText(entry.name)).toBeVisible();
      expect(within(section).getByText(entry.text)).toBeVisible();
    }
  });
});

describe('Rules that are easy to get wrong', () => {
  const text = (key: 'classic' | 'noMercy', name: string) => guide[key].find((entry) => entry.name === name)!.text;

  it('says a Forced Debt repayment uses one of the debtor’s 3 plays', () => {
    expect(text('noMercy', 'Forced Debt')).toMatch(/uses one of their 3 plays/);
  });

  it.each([
    ['classic', 'Rent (two colors)'],
    ['classic', 'Rent (Any Color)'],
    ['noMercy', 'Rent (two colors)'],
    ['noMercy', 'Rent (Any Color)'],
    ['noMercy', 'Double Rent'],
  ] as const)('says %s %s cannot charge a color held only by anywhere-Wilds', (key, name) => {
    // Each game has its own name for the Wild that goes anywhere.
    expect(text(key, name)).toMatch(new RegExp(`only ${key === 'classic' ? 'any' : 'Every'}-color Wilds can't be charged`));
  });
});
