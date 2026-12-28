/** The local turn clock. Stopped time never counts, so both ends move when it starts again. */
export interface LocalClock {
  gameCreatedAt: number;
  playerId: string;
  startedAt: number;
  deadlineMs: number | null;
  /** When the clock stopped: the match is paused, or the cards are still being dealt. */
  pausedAt: number | null;
  runs: boolean;
}

/** What was on the clock when the match was paused, kept so closing the app doesn't refill it. */
export interface StoredClock {
  gameCreatedAt: number;
  usedMs: number;
  remainingMs: number | null;
}

const KEY = 'monopolyDeal.pausedClock.v1';

export function loadPausedClock(gameCreatedAt: number): StoredClock | null {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? 'null') as StoredClock | null;
    return stored?.gameCreatedAt === gameCreatedAt ? stored : null;
  } catch {
    return null;
  }
}

export function savePausedClock(stored: StoredClock | null) {
  try {
    if (stored) localStorage.setItem(KEY, JSON.stringify(stored));
    else localStorage.removeItem(KEY);
  } catch {
    // Without storage, closing the app gives the turn its full time again.
  }
}

export function nextClock(current: LocalClock | null, input: {
  gameCreatedAt: number; playerId: string; runs: boolean; stopped: boolean; limitMs: number; now: number;
  usedMs?: number; remainingMs?: number | null;
}): LocalClock {
  const { gameCreatedAt, playerId, runs, stopped, now } = input;
  let clock = current;
  if (!clock || clock.gameCreatedAt !== gameCreatedAt || clock.playerId !== playerId || clock.runs !== runs) {
    clock = {
      gameCreatedAt,
      playerId,
      runs,
      startedAt: now - (input.usedMs ?? 0),
      deadlineMs: runs ? now + (input.remainingMs ?? input.limitMs) : null,
      pausedAt: null,
    };
  }
  if (stopped) return clock.pausedAt == null ? { ...clock, pausedAt: now } : clock;
  if (clock.pausedAt == null) return clock;
  const stoppedFor = now - clock.pausedAt;
  return {
    ...clock,
    startedAt: clock.startedAt + stoppedFor,
    deadlineMs: clock.deadlineMs == null ? null : clock.deadlineMs + stoppedFor,
    pausedAt: null,
  };
}
