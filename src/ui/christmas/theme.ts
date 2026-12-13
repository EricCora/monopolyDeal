import { createContext } from 'react';
import type { CardDefinition } from '../../cards/catalog';
import sheets from '../../../apps/ios/App/Assets.xcassets/ChristmasCardMap.dataset/ChristmasCards.json';

export const ChristmasTheme = createContext<{ pink: boolean; still: boolean } | null>(null);

// Vite resolves URLs at build time. Only a visible holiday card requests a sheet.
const images = import.meta.glob<string>('../../../apps/ios/App/Assets.xcassets/Christmas*.imageset/*.jpg', {
  eager: true, import: 'default',
});
const locations = new Map(Object.entries(sheets).flatMap(([sheet, ids]) => {
  const image = images[`../../../apps/ios/App/Assets.xcassets/${sheet}.imageset/${sheet}.jpg`];
  return ids.map((id, index) => [id, {
    backgroundImage: `url("${image}")`,
    backgroundPosition: `${(index % 4) * 100 / 3}% ${Math.floor(index / 4) * 100 / 3}%`,
  }] as const);
}));

/** Copies share a recognizable motif. Base IDs in previews and arbitrary
 * suffixes in older replays use the first miniature of the right kind. */
export function christmasCard(card: CardDefinition, instance: string) {
  return locations.get(instance) ?? locations.get(`${card.id}#1`);
}
