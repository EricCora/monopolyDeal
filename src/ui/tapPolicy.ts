import { getCardDefinition, type GameVariant } from '../cards/catalog';
import type { Action } from '../engine/types';

export type CardInput = 'touch' | 'pointer';

/**
 * Called for a single legal option. Circuit limits immediate play to a fixed
 * placement or money deposit, including keyboard and mouse activation.
 * Other layouts retain their existing pointer and touch behavior.
 */
export function shouldAskFirst(cardId: string, action: Action, input: CardInput, variant: GameVariant, circuit = false): boolean {
  if (circuit) {
    const { kind } = getCardDefinition(cardId, variant);
    return !(kind === 'money' && action.type === 'play_to_bank')
      && !(kind === 'property' && action.type === 'play_property');
  }
  if (input !== 'touch') return false;
  const { kind } = getCardDefinition(cardId, variant);
  const oneTap = kind === 'money' || kind === 'property' || kind === 'wild';
  return !oneTap || action.type === 'discard_card' || action.type === 'repay_debt';
}
