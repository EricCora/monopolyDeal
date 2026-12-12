import type { AchievementStateV1 } from '../stats';
import { TABLE_STYLE_OPTIONS, type TableStylePreset } from './experience';

type UnlockProgress = Pick<AchievementStateV1['counters'], 'wins' | 'actions' | 'quickWins'>;

// Table and card appearance are preferences, never gameplay rewards.

export type CardBackId = 'classic_red' | 'ocean_blue' | 'forest_green' | 'midnight_gold' | 'neon_grid';

export const CARD_BACK_OPTIONS: Array<{ value: CardBackId; label: string }> = [
  { value: 'classic_red', label: 'Classic Red' },
  { value: 'ocean_blue', label: 'Ocean Blue' },
  { value: 'forest_green', label: 'Forest Green' },
  { value: 'midnight_gold', label: 'Midnight Gold' },
  { value: 'neon_grid', label: 'Neon Grid' },
];

export interface UnlockableOption<T extends string> {
  value: T;
  label: string;
  unlocked: boolean;
  needs?: string;
}

// Continue accepting the progress argument for old replay and settings consumers.
export const tableStyleOptions: (progress?: UnlockProgress) => Array<UnlockableOption<TableStylePreset>> =
  () => TABLE_STYLE_OPTIONS.map(option => ({ ...option, unlocked: true }));

export const cardBackOptions: (progress?: UnlockProgress) => Array<UnlockableOption<CardBackId>> =
  () => CARD_BACK_OPTIONS.map(option => ({ ...option, unlocked: true }));

/** Results still announce real achievements, but preferences don't need to be earned. */
export const newlyUnlocked: (before: UnlockProgress, after: UnlockProgress) => string[] = () => [];
