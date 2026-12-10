import { getCardDefinition, type GameVariant } from '../../cards/catalog';
import { getRentAmount, type Action, type GameState } from '../../engine';

interface Choice {
  action: Action;
  description?: string;
  hideRiskBadge?: boolean;
}

/**
 * Puts a rent card's colors in order of what they'd earn, and says how much. Other options keep their place.
 * Only the colors that earn the most keep the "Big play" badge. Mirrored in iOS `RentChoiceOrder`.
 */
export function orderRentChoices<T extends Choice>(choices: T[], game: GameState | null | undefined, playerId: string | undefined, variant: GameVariant): T[] {
  const player = game?.players.find((entry) => entry.id === playerId);
  if (!game || !player) return choices;
  const multiplier = Math.max(1, game.turn.doubleRentMultiplier || 1);
  const rentOf = (choice: T): number | null => {
    const { action } = choice;
    if (action.type !== 'play_action' || !action.color) return null;
    const kind = getCardDefinition(action.cardId, variant).actionKind;
    return kind === 'rent' || kind === 'rent_wild' ? getRentAmount(player, action.color, variant) * multiplier : null;
  };
  const rents = choices
    .map((choice, index) => ({ choice, index, rent: rentOf(choice) }))
    .filter((item): item is { choice: T; index: number; rent: number } => item.rent != null)
    .sort((left, right) => right.rent - left.rent || left.index - right.index);
  const topRent = rents[0]?.rent ?? 0;
  let nextRent = 0;
  return choices.map((choice) => {
    if (rentOf(choice) == null) return choice;
    const { choice: placed, rent } = rents[nextRent];
    nextRent += 1;
    const described = { ...placed, description: `${multiplier > 1 ? `Charge $${rent} (×${multiplier})` : `Earns $${rent}`}.${placed.description ? ` ${placed.description}` : ''}` };
    return rent < topRent ? { ...described, hideRiskBadge: true } : described;
  });
}
