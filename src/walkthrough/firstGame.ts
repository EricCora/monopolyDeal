import { getCardDefinition } from '../cards/catalog';
import type { GameState, TurnPrompt } from '../engine';

/** The guided first game: short tips over an ordinary Easy practice game. */
export type FirstGameTip = 'draw' | 'play' | 'sets' | 'wild' | 'rent' | 'end' | 'charged';

export const FIRST_GAME_TIPS: Record<FirstGameTip, string> = {
  draw: 'Start every turn by drawing 2 cards. Three full sets of different colors win.',
  play: 'You have 3 plays. Tap money to bank it or a property to lay it down right away. Wilds and action cards show choices first.',
  sets: 'Each color needs its own number of properties to make a full set. A full set charges more rent and counts toward winning.',
  wild: 'A Wild counts as one of its colors. You pick the color when you play it, and can move it later on your turn.',
  rent: 'A Rent card charges for one of your colors. The more properties you have in that color, the more it asks.',
  end: 'End your turn when you are done. Unused plays are lost, and you keep at most 7 cards.',
  charged: 'A rival played on you. The table log says what changed. With Just Say No in hand you can stop such a card, and if you owe money you choose what to pay with.',
};

/** Which tip fits this moment for the player, skipping ones already read. Mirrors FirstGameTip.swift. */
export function firstGameTip(game: GameState, prompt: TurnPrompt, viewerId: string, seen: readonly FirstGameTip[] = []): FirstGameTip | null {
  if (game.winnerId || prompt.playerId !== viewerId) return null;
  const fresh = (tips: FirstGameTip[]) => tips.find((tip) => !seen.includes(tip)) ?? null;
  if (prompt.kind === 'response' || prompt.kind === 'payment') {
    const source = game.pending?.kind === 'counter' || game.pending?.kind === 'payment' ? game.pending.payload.sourcePlayerId : viewerId;
    return source === viewerId ? null : fresh(['charged']);
  }
  if (prompt.kind !== 'draw' && prompt.kind !== 'main') return null;
  // An attack answered for the player is explained once they can read it.
  const robbed = game.history.some(({ details }) => details?.kind === 'property_steal' && details.targetPlayerId === viewerId);
  const tips: FirstGameTip[] = robbed ? ['charged'] : [];
  if (prompt.kind === 'draw') return fresh([...tips, 'draw']);
  if (game.turn.playsUsed === 0) tips.push('play');
  const viewer = game.players.find((player) => player.id === viewerId);
  const kinds = (viewer?.hand ?? []).map((id) => getCardDefinition(id, game.variant ?? 'classic'));
  const hasProperty = Object.values(viewer?.properties ?? {}).some((cards) => cards.length > 0);
  if (kinds.some((card) => card.kind === 'wild')) tips.push('wild');
  if (hasProperty && kinds.some((card) => card.rentMatrix)) tips.push('rent');
  if (hasProperty) tips.push('sets');
  if (game.turn.playsUsed > 0) tips.push('end');
  return fresh(tips);
}

const KEY = 'monopoly-deal:first-game-offered';

export function firstGameOffered(): boolean {
  try { return localStorage.getItem(KEY) === 'yes'; } catch { return true; }
}

export function markFirstGameOffered(): void {
  try { localStorage.setItem(KEY, 'yes'); } catch { /* private browsing: offer again next time */ }
}

/** Offered once, and never to someone with a game saved, in progress or finished, or an online room. */
export function shouldOfferFirstGame(state: { offered: boolean; activeGame: boolean; savedGames: number; finishedGames: number; hasRoom?: boolean }): boolean {
  return !state.offered && !state.activeGame && state.savedGames === 0 && state.finishedGames === 0 && !state.hasRoom;
}
