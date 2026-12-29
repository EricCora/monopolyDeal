import type { GameState } from '../../engine';
import { shownEvents } from '../../ui/table/gameLog';

/** Local context only. Share links deliberately include just the public exchange. */
export function finalPlayLeadIn(game: GameState): string[] {
  const events = game.history.slice(game.history.map(event => event.type).lastIndexOf('turn_passed') + 1);
  const attempt = events.map(event => event.type).lastIndexOf('action');
  if (attempt < 1) return [];
  return shownEvents(events.slice(0, attempt), game.players.map(player => player.name), game.variant)
    .filter(event => event.type !== 'draw' && event.type !== 'rent_target')
    .slice(-3).map(event => event.message);
}
