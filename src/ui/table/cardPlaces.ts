import type { GameState } from '../../engine';

/** Which pile each card is in, and whose. Travel compares this, not screen positions,
 * so a board that only re-flows or is inspected never sends cards flying. */
export function cardPlaces(game: GameState): Record<string, string> {
  const places: Record<string, string> = {};
  for (const player of game.players) {
    for (const id of player.hand) places[id] = `hand:${player.id}`;
    for (const id of player.bank) places[id] = `bank:${player.id}`;
    for (const [color, entries] of Object.entries(player.properties)) {
      for (const entry of entries) places[entry.cardId] = `set:${player.id}:${color}`;
    }
  }
  for (const id of game.discardPile) places[id] = 'discard';
  return places;
}
