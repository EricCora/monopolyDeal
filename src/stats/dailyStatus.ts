import { todayDay } from './retention';
import type { DailyChallengeV1 } from './types';

/** The table's daily line. The goal is gone once the turn count passes the target. */
export function dailyGoalLine(targetTurns: number, turnCount: number): string {
  return turnCount > targetTurns ? 'Daily goal missed' : `Daily goal: win by turn ${targetTurns}`;
}

/** Finished at least one of today's daily games without reaching the goal. A saved day other than today says nothing. */
export function triedToday(
  daily: Pick<DailyChallengeV1, 'completed' | 'attempts'> & { day?: string },
  today = todayDay(),
): boolean {
  return (daily.day === undefined || daily.day === today) && !daily.completed && daily.attempts > 0;
}
