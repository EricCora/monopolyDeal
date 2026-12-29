import { completeSetColors } from '../engine/core';
import type { GameState } from '../engine';
import { sumActionCounts } from './matchActions';
import type { LifetimePlayerStats, LifetimeStatsV1, MatchRecordV1, MatchSurface } from './types';
import type { MatchMode, MultiplayerSessionPresetId } from '../ui/experience';

interface MatchRecordMetadata {
  mode: MatchMode;
  surface: MatchSurface;
  presetId?: MultiplayerSessionPresetId;
  roomCode?: string;
  /** Online, the seat on this device. Locally, any person at the device counts, and bots don't. */
  viewerId?: string;
}

export function buildMatchRecord(state: GameState, metadata: MatchRecordMetadata): MatchRecordV1 {
  const actionsByType: Record<string, number> = {};
  for (const event of state.history) {
    actionsByType[event.type] = (actionsByType[event.type] ?? 0) + 1;
  }

  const winner = state.players.find((player) => player.id === state.winnerId);
  const viewerActionCount = state.players
    .filter((player) => player.controller !== 'bot' && (metadata.viewerId == null || metadata.viewerId === player.id))
    .reduce((count, player) => count + sumActionCounts(state.statsActions?.[player.id]?.manual), 0);
  const playerActions = state.players.map((player) => ({
    id: player.id,
    name: player.name,
    actionsByType: { ...(player.controller === 'bot'
      ? state.statsActions?.[player.id]?.automated
      : state.statsActions?.[player.id]?.manual) },
  }));

  return {
    id: `${state.createdAt}-${state.updatedAt}`,
    startedAt: state.createdAt,
    endedAt: state.updatedAt,
    players: state.players.map((player) => player.name),
    winnerId: state.winnerId,
    winnerName: winner?.name,
    viewerWon: Boolean(winner) && (metadata.viewerId ? winner?.id === metadata.viewerId : winner?.controller !== 'bot'),
    turnCount: state.turnCount,
    durationSec: Math.max(1, Math.floor((state.updatedAt - state.createdAt) / 1000)),
    actionsByType,
    viewerActionCount,
    playerActions,
    mode: metadata.mode,
    surface: metadata.surface,
    presetId: metadata.presetId,
    roomCode: metadata.roomCode,
    variant: state.variant ?? 'classic',
    practiceDifficulty: metadata.mode === 'practice' && state.players.length === 2
      ? state.players.find(player => player.controller === 'bot')?.botDifficulty : undefined,
    winningSets: winner ? completeSetColors(winner, state.variant ?? 'classic') : [],
  };
}

function ensurePlayer(stats: LifetimeStatsV1, name: string): LifetimePlayerStats {
  const existing = stats.players[name];
  if (existing) return existing;

  const created: LifetimePlayerStats = {
    name,
    gamesPlayed: 0,
    wins: 0,
    totalTurns: 0,
    totalDurationSec: 0,
    actionsByType: {},
  };
  stats.players[name] = created;
  return created;
}

export function applyMatchToLifetime(stats: LifetimeStatsV1, match: MatchRecordV1): LifetimeStatsV1 {
  const next = structuredClone(stats);

  for (const [index, playerName] of match.players.entries()) {
    const playerStats = ensurePlayer(next, playerName);
    playerStats.gamesPlayed += 1;
    playerStats.totalTurns += match.turnCount;
    playerStats.totalDurationSec += match.durationSec;
    for (const [eventType, count] of Object.entries(match.playerActions?.[index]?.actionsByType ?? {})) {
      playerStats.actionsByType[eventType] = (playerStats.actionsByType[eventType] ?? 0) + count;
    }
  }

  if (match.winnerName) {
    ensurePlayer(next, match.winnerName).wins += 1;
  }

  return next;
}
