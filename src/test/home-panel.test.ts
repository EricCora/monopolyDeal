import { beforeEach, describe, expect, it } from 'vitest';
import { createGame, type GameState } from '../engine';
import { loadMatchHistory, saveMatchHistory } from '../persistence/storage';
import { buildMatchRecord, defaultDailyChallenge, type MatchRecordV1 } from '../stats';
import { recapText, selectHomePanel, tableSummary } from '../stats/homePanel';

const NOW = new Date(2026, 11, 3, 12).getTime();
const YESTERDAY = new Date(2026, 11, 2, 12).getTime();
const daily = defaultDailyChallenge('2026-12-03');

function game(): GameState {
  return createGame({
    seed: 1,
    players: [
      { id: 'p1', name: 'You', controller: 'human' },
      { id: 'p2', name: 'House Bot', controller: 'bot', botDifficulty: 'easy' },
    ],
  });
}

function finished(winnerId = 'p1'): GameState {
  const state = game();
  state.players[0].properties.brown = [{ cardId: 'brown_1#1', assignedColor: 'brown' }, { cardId: 'brown_1#2', assignedColor: 'brown' }];
  state.winnerId = winnerId;
  state.turnCount = 11;
  return state;
}

function record(endedAt: number, extra: Partial<MatchRecordV1> = {}): MatchRecordV1 {
  return { ...buildMatchRecord(finished(), { mode: 'practice', surface: 'local' }), endedAt, ...extra };
}

const pick = (input: Partial<Parameters<typeof selectHomePanel>[0]>) => selectHomePanel({
  activeGame: null, history: [], daily, dailyEnabled: true, now: NOW, ...input,
});

describe('what the home panel shows', () => {
  beforeEach(() => localStorage.clear());

  it('shows the table whenever a game is in progress', () => {
    expect(pick({ activeGame: game(), history: [record(NOW)] })?.kind).toBe('table');
  });

  it("deals today's hand to a new install, and to someone who hasn't finished a game today", () => {
    expect(pick({})?.kind).toBe('deal');
    expect(pick({ history: [record(YESTERDAY)] })?.kind).toBe('deal');
  });

  it('shows the last game once any game has finished today', () => {
    expect(pick({ history: [record(NOW), record(YESTERDAY)] })?.kind).toBe('recap');
  });

  it('keeps the deal when only the daily attempt count says it was tried', () => {
    expect(pick({ daily: { ...daily, attempts: 1 } })?.kind).toBe('deal');
  });

  it('never offers the deal with the daily challenge off', () => {
    expect(pick({ dailyEnabled: false })).toBeNull();
    expect(pick({ dailyEnabled: false, history: [record(YESTERDAY)] })?.kind).toBe('recap');
  });

  it("deals the first seat's hand from the daily seed, the same as iOS", () => {
    const panel = pick({});
    expect(panel?.kind === 'deal' ? panel.hand : []).toEqual(
      ['railroad_1#4', 'debt_collector#1', 'wild_light_blue_railroad#1', 'money_1#5', 'sly_deal#1'],
    );
  });

  it('summarizes the table from public information only', () => {
    const state = finished();
    state.winnerId = undefined;
    state.players[1].bank = ['money_5#1'];
    const table = tableSummary(state);
    expect(table.headline).toBe('Your turn');
    expect(table.seats[0]).toMatchObject({ name: 'You', handCount: 5, bank: 0, colors: ['brown'], completeSets: 1, isTurn: true });
    expect(table.seats[1]).toMatchObject({ name: 'House Bot', bank: 5, colors: [], completeSets: 0, isTurn: false });
    expect(table.setsToWin).toBe(3);
    expect(JSON.stringify(table)).not.toContain(state.players[1].hand[0]);
  });

  it('words the recap', () => {
    expect(recapText(record(NOW), NOW)).toEqual({
      headline: 'You win!', beat: 'Beat House Bot', meta: 'Classic · 11 turns', when: 'Today', sets: ['brown'],
    });
    const lost = record(YESTERDAY, { winnerName: 'Ava', players: ['You', 'Ava', 'Sam'], turnCount: 1 });
    expect(recapText(lost, NOW)).toMatchObject({ headline: 'Ava wins!', beat: 'Beat you and Sam', meta: 'Classic · 1 turn', when: 'Yesterday' });
  });

  it('words a record from before variant and sets were saved', () => {
    const old = record(new Date(2026, 10, 20, 12).getTime());
    delete old.variant;
    delete old.winningSets;
    expect(recapText(old, NOW)).toMatchObject({ meta: '11 turns', when: 'Nov 20', sets: [] });
  });
});

describe('match history keeps what the recap shows', () => {
  beforeEach(() => localStorage.clear());

  it('records the variant and the winner\'s complete sets, and both survive a reload', () => {
    const saved = buildMatchRecord(finished(), { mode: 'practice', surface: 'local' });
    expect(saved.variant).toBe('classic');
    expect(saved.winningSets).toEqual(['brown']);
    saveMatchHistory([saved]);
    expect(loadMatchHistory()[0]).toMatchObject({ variant: 'classic', winningSets: ['brown'] });
  });

  it('drops colors it does not know, and reads records without the new fields', () => {
    const saved = buildMatchRecord(finished(), { mode: 'practice', surface: 'local' });
    saveMatchHistory([{ ...saved, winningSets: ['brown', 'plaid'] as MatchRecordV1['winningSets'] }, { ...saved, id: 'old', variant: undefined, winningSets: undefined }]);
    const [first, old] = loadMatchHistory();
    expect(first.winningSets).toEqual(['brown']);
    expect(old.variant).toBeUndefined();
    expect(old.winningSets).toBeUndefined();
  });
});
