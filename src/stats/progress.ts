import { defaultDailyChallenge, todayDay } from './retention';
import type { MatchRecordV1 } from './types';

/** Only recorded outcomes on this device count. A hot-seat win belongs to the table. */
export function progress(history: MatchRecordV1[], now = new Date()) {
  const games = history.filter(m => m.viewerWon !== undefined).sort((a, b) => a.endedAt - b.endedAt);
  let wins = 0, streak = 0, best = 0;
  const colors = new Map<string, number>();
  const daily = new Set<string>();
  const opponents = new Map<string, { wins: number; games: number }>();
  for (const game of games) {
    const opponent = game.practiceDifficulty;
    if (opponent) {
      const result = opponents.get(opponent) ?? { wins: 0, games: 0 };
      result.games++;
      if (game.viewerWon) result.wins++;
      opponents.set(opponent, result);
    }
    if (!game.viewerWon) { streak = 0; continue; }
    wins++;
    best = Math.max(best, ++streak);
    for (const color of new Set(game.winningSets)) colors.set(color, (colors.get(color) ?? 0) + 1);
    const day = todayDay(game.startedAt);
    if (game.mode === 'daily_challenge' && game.turnCount <= defaultDailyChallenge(day).targetTurns) daily.add(day);
  }
  const week = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + index - 6);
    return { date, met: daily.has(todayDay(date.getTime())) };
  });
  const cursor = new Date(now);
  if (!week[6].met) cursor.setDate(cursor.getDate() - 1);
  let dailyStreak = 0;
  while (daily.has(todayDay(cursor.getTime()))) {
    dailyStreak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return { wins, games: games.length, streak, best, week, dailyStreak, opponents,
    favorite: [...colors].sort(([a, x], [b, y]) => y - x || a.localeCompare(b))[0]?.[0] };
}
