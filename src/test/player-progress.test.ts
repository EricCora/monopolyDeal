import { expect, it } from 'vitest';
import { createGame } from '../engine';
import { applyMatchToAchievementState, buildMatchRecord, defaultAchievementState } from '../stats';
import { progress } from '../stats/progress';
import { finalPlayLeadIn } from '../features/finalPlay/leadIn';

const game = createGame({seed: 19, players: [
  { id: 'a', name: 'You' }, { id: 'b', name: 'Bot', controller: 'bot', botDifficulty: 'hard' },
] });
const win = buildMatchRecord({ ...game, winnerId: 'a' }, {mode: 'practice', surface: 'local'});

it('computes device streaks chronologically without assigning old winners to the viewer', () => {
  const history = [true, true, false, true, undefined].map((viewerWon, endedAt) => ({...win, viewerWon, endedAt})).reverse();
  const results = progress(history);
  expect(results).toMatchObject({ games: 4, wins: 3, streak: 1, best: 2 });
  expect(results.opponents.get('hard')).toEqual({games: 4, wins: 3});
  expect(applyMatchToAchievementState(defaultAchievementState(), history[0]).unlockedAt.hard_win).toBeUndefined();
  expect(applyMatchToAchievementState(defaultAchievementState(), win).unlockedAt.hard_win).toBe(win.endedAt);
});

it('counts each daily goal once, based on the deal day and no later than its target', () => {
  const today = new Date(2026, 11, 28, 10);
  const history = [26, 27, 27, 28].map(day => ({ ...win, mode: 'daily_challenge' as const,
    startedAt: new Date(2026, 11, day).getTime(), turnCount: day === 28 ? 16 : 10 }));
  const result = progress(history, today);
  expect(result.dailyStreak).toBe(2);
  expect(result.week.filter(item => item.met)).toHaveLength(2);
  expect(applyMatchToAchievementState(defaultAchievementState(), history[0]).unlockedAt.daily_sprint).toBe(win.endedAt);
});

it('shows the swap that set up the steal without including previous turns', () => {
  const history = ['turn_passed','draw','forced_deal','action','deal_breaker'].map(type => ({type, message: type, timestamp: 1}));
  expect(finalPlayLeadIn({...game, history})).toEqual(['forced_deal']);
});
