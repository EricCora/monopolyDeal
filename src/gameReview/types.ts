import type { TurnPrompt } from '../engine/types';
import type { GameReplayLog } from '../persistence/replays';
import type { MatchRecordV1 } from '../stats/types';

/** Fixed work, independent of the speed of the device. Each policy sees the same worlds. */
export interface ReviewOptions {
  worlds?: number;
  maxSteps?: number;
  maxAlternatives?: number;
}

export interface ReviewRequest {
  log: GameReplayLog;
  source: MatchRecordV1;
  /** Position before this replay action. Omit to validate the recording and list decisions only. */
  index?: number;
  options?: ReviewOptions;
}

export interface ReviewDecision {
  index: number;
  turn: number;
  kind: TurnPrompt['kind'];
  played: string;
  choices: number;
}

/** Whole percentages. The reported simulations include censored trials. */
export interface Estimate {
  percent: number | null;
  low: number;
  high: number;
  simulations: number;
  censored: number;
  /** Raw trial wins, only for numeric simulation estimates. Not a player career stat. */
  wins?: number;
}

export interface Alternative {
  label: string;
  estimate: Estimate;
  /** Alternative minus recorded play, in percentage points, with paired bounds. */
  delta: number | null;
  low: number;
  high: number;
  status: 'supported' | 'uncertain' | 'sensitive' | 'insufficient' | 'worse';
}

export interface ReviewPosition {
  index: number;
  before: Estimate;
  terminal: boolean;
}

export interface ReviewDetail {
  index: number;
  after: Estimate;
  alternatives: Alternative[];
  /** Index of the strongest supported alternative in this comparison, if any. */
  best: number | null;
  /** Simultaneous (across the match) bound on the best tested improvement, in points. */
  lossRange?: { low: number; high: number };
  award?: 'blunder' | 'brilliant';
}

export interface ReviewSummary {
  accuracy: number | null;
  low: number;
  high: number;
  evaluated: number;
  total: number;
}

export type ReviewQualification = 'conditional' | 'illustrative' | 'withhold';

/** The entire transport surface. No replay, action, participant or card IDs. */
export interface ReviewResult {
  version: 1;
  status: 'ready' | 'unavailable' | 'unsupported';
  decisions: ReviewDecision[];
  /** On every ready result. Treat absent or unknown as withhold. */
  qualification?: ReviewQualification;
  position?: ReviewPosition;
  detail?: ReviewDetail;
  /** Added by the local session for the decisions it has evaluated so far. */
  summary?: ReviewSummary;
}
