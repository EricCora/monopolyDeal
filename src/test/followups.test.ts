import { beforeEach, describe, expect, it } from 'vitest';
import { createGame, type GameState } from '../engine';
import { loadMatchHistory, saveMatchHistory } from '../persistence/storage';
import { applyMatchToDailyChallenge, buildMatchRecord, ensureTodayDailyChallenge } from '../stats';

function finished(winnerId: string): GameState {
  const state = createGame({
    seed: 1,
    players: [
      { id: 'p1', name: 'Ann', controller: 'human' },
      { id: 'p2', name: 'Bot', controller: 'bot', botDifficulty: 'easy' },
    ],
  });
  state.winnerId = winnerId;
  state.turnCount = 5;
  return state;
}

describe('the daily challenge counts only the daily game', () => {
  it('ignores a practice game, as iOS does', () => {
    const daily = ensureTodayDailyChallenge(null);
    const practice = buildMatchRecord(finished('p1'), { mode: 'practice', surface: 'local' });
    expect(applyMatchToDailyChallenge(daily, practice)).toEqual(daily);
  });

  it("doesn't credit an older saved Daily to today's challenge", () => {
    const daily = ensureTodayDailyChallenge(null);
    const previous = finished('p1');
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    previous.createdAt = yesterday.getTime();
    const record = buildMatchRecord(previous, { mode: 'daily_challenge', surface: 'local' });
    expect(applyMatchToDailyChallenge(daily, record)).toEqual(daily);
  });

  it('counts the daily game', () => {
    const daily = ensureTodayDailyChallenge(null);
    const record = buildMatchRecord(finished('p1'), { mode: 'daily_challenge', surface: 'local' });
    const next = applyMatchToDailyChallenge(daily, record);
    expect(next.attempts).toBe(daily.attempts + 1);
    expect(next.completed).toBe(true);
  });
});

describe('match history keeps who won across a reload', () => {
  beforeEach(() => localStorage.clear());

  it('keeps a bot win as a loss for you', () => {
    const lost = buildMatchRecord(finished('p2'), { mode: 'practice', surface: 'local' });
    expect(lost.viewerWon).toBe(false);
    saveMatchHistory([lost]);
    expect(loadMatchHistory()[0].viewerWon).toBe(false);
  });

  it('keeps your win', () => {
    saveMatchHistory([buildMatchRecord(finished('p1'), { mode: 'practice', surface: 'local' })]);
    expect(loadMatchHistory()[0].viewerWon).toBe(true);
  });

  it('reads records saved before it was tracked', () => {
    const old = buildMatchRecord(finished('p1'), { mode: 'practice', surface: 'local' });
    delete old.viewerWon;
    saveMatchHistory([old]);
    expect(loadMatchHistory()[0].viewerWon).toBeUndefined();
  });
});
