// What the panel at the top of home shows. Mirrors `DealStats/HomePanel.swift`.
import type { GameVariant, PropertyColor } from '../cards/catalog';
import { countCompleteSets, PROPERTY_COLORS, totalBankValue } from '../engine/core';
// From the module, not the engine's index, so a test that mocks the index still deals the real hand.
import { createGame } from '../engine/game';
import type { GameState } from '../engine/types';
import { todayDay } from './retention';
import type { DailyChallengeV1, MatchRecordV1 } from './types';

export interface HomeSeat {
  id: string;
  name: string;
  handCount: number;
  bank: number;
  /** Colors the seat has properties in. */
  colors: PropertyColor[];
  completeSets: number;
  isTurn: boolean;
}

export interface HomeTable {
  headline: string;
  setsToWin: number;
  seats: HomeSeat[];
}

export interface HomeRecap {
  headline: string;
  beat: string;
  meta: string;
  when: string;
  sets: PropertyColor[];
}

export type HomePanelModel =
  | { kind: 'table'; table: HomeTable }
  | { kind: 'deal'; day: string; hand: string[]; targetTurns: number }
  | { kind: 'recap'; recap: HomeRecap };

/** Public information only: what anyone at the table can see. Never a hand. */
export function tableSummary(state: GameState): HomeTable {
  const variant: GameVariant = state.variant ?? 'classic';
  const current = state.players[state.currentPlayerIndex];
  return {
    headline: state.winnerId ? 'Game over' : current?.name === 'You' ? 'Your turn' : `${current?.name}'s turn`,
    setsToWin: state.ruleset?.winCompleteSets ?? 3,
    seats: state.players.map((player) => ({
      id: player.id,
      name: player.name,
      handCount: player.hand.length,
      bank: totalBankValue(player, variant),
      colors: PROPERTY_COLORS.filter((color) => player.properties[color].length > 0),
      completeSets: countCompleteSets(player, variant),
      isTurn: !state.winnerId && player.id === current?.id,
    })),
  };
}

/** The first seat's opening hand in today's daily challenge. */
export function dailyOpeningHand(seed: number): string[] {
  return createGame({
    seed,
    players: [{ id: 'p1', name: 'You' }, { id: 'p2', name: 'Daily Rival', controller: 'bot' }],
  }).players[0].hand;
}

function listed(names: string[]): string {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function whenText(endedAt: number, now: number): string {
  const day = todayDay(endedAt);
  if (day === todayDay(now)) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (day === todayDay(yesterday.getTime())) return 'Yesterday';
  return new Date(endedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function recapText(record: MatchRecordV1, now = Date.now()): HomeRecap {
  const winner = record.winnerName;
  const others = [...record.players];
  const seat = winner ? others.indexOf(winner) : -1;
  if (seat >= 0) others.splice(seat, 1);
  const names = listed(others.map((name) => (name === 'You' ? 'you' : name)));
  const variant = record.variant === 'no_mercy' ? 'No Mercy' : record.variant === 'classic' ? 'Classic' : null;
  return {
    headline: !winner ? 'Nobody wins' : winner === 'You' ? 'You win!' : `${winner} wins!`,
    beat: winner ? `Beat ${names}` : names,
    meta: [variant, `${record.turnCount} ${record.turnCount === 1 ? 'turn' : 'turns'}`].filter(Boolean).join(' · '),
    when: whenText(record.endedAt, now),
    sets: record.winningSets ?? [],
  };
}

/**
 * The first that applies: the game in progress; the last game, once any game has finished today;
 * today's daily hand; with the daily off, the last game whenever it was.
 */
export function selectHomePanel({ activeGame, history, daily, dailyEnabled, now = Date.now() }: {
  activeGame: GameState | null;
  /** Newest first. */
  history: MatchRecordV1[];
  daily: DailyChallengeV1;
  dailyEnabled: boolean;
  now?: number;
}): HomePanelModel | null {
  if (activeGame) return { kind: 'table', table: tableSummary(activeGame) };
  const last = history[0];
  const playedToday = history.some((record) => todayDay(record.endedAt) === todayDay(now));
  if (dailyEnabled && !playedToday) {
    return { kind: 'deal', day: daily.day, hand: dailyOpeningHand(daily.seed), targetTurns: daily.targetTurns };
  }
  return last ? { kind: 'recap', recap: recapText(last, now) } : null;
}
