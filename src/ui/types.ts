import type { Action, BotDifficulty, GameVariant, PlayerController } from '../engine';

export interface SetupViewModel {
  variant?: GameVariant;
  playerCount: number;
  playerNames: string[];
  playerControllers: PlayerController[];
  botDifficulties: BotDifficulty[];
  /** A stable key per seat, in seat order, so a seat keeps its identity when the turn order changes. */
  seatKeys?: string[];
  customRules: {
    winCompleteSets: number;
    maxHandAtEndTurn: number;
    maxPlaysPerTurn: number;
  };
  /** 45 seconds a turn, then a bot moves. Without it the clock only counts up. */
  speedMode?: boolean;
  /** How long a Speed turn lasts: 30, 45 or 60. */
  speedSeconds?: number;
  bestOf?: 1 | 3;
}

export interface RiskyActionConfirmation {
  action: Action;
  mode: 'local' | 'multiplayer';
  label: string;
  riskLevel: 'low' | 'medium' | 'high';
  previewText: string;
}

export type ShareStatus = { tone: 'success' | 'error'; message: string } | null;
