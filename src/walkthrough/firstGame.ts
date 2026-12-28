import type { GameState, TurnPrompt } from '../engine';

/** The guided first game: short tips over an ordinary Easy practice game. */
export type FirstGameTip = 'draw' | 'play' | 'end' | 'charged';

export const FIRST_GAME_TIPS: Record<FirstGameTip, string> = {
  draw: 'Start every turn by drawing 2 cards. Three full sets of different colors win.',
  play: 'You have 3 plays. Tap a card to see its choices: bank it as money, lay it as property, or use it.',
  end: 'End your turn when you are done. Unused plays are lost, and you keep at most 7 cards.',
  charged: 'A rival played on you. Read what is at stake. Just Say No stops it. If you owe money, you choose what to pay with.',
};

/** Which tip fits this moment for the player, if any. Mirrors FirstGameTip.swift. */
export function firstGameTip(game: GameState, prompt: TurnPrompt, viewerId: string): FirstGameTip | null {
  if (game.winnerId || prompt.playerId !== viewerId) return null;
  if (prompt.kind === 'response' || prompt.kind === 'payment') {
    const source = game.pending?.kind === 'counter' || game.pending?.kind === 'payment' ? game.pending.payload.sourcePlayerId : viewerId;
    return source === viewerId ? null : 'charged';
  }
  if (prompt.kind === 'draw') return 'draw';
  if (prompt.kind === 'main') return game.turn.playsUsed === 0 ? 'play' : 'end';
  return null;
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
