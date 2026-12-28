import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../engine';
import { buildLogTurns } from '../ui/table/gameLog';

// Shared with DealKit's GameLogClarityTests, so both platforms show the same lines.
const fixture = JSON.parse(readFileSync(resolve('apps/ios/DealKit/Tests/DealKitTests/Fixtures/game-log-cases.json'), 'utf8')) as { cases: { name: string; playerNames: string[]; events: [string, string][]; visible: [string, string][] }[] };

function events(pairs: [string, string][]): GameEvent[] {
  return pairs.map(([type, message], index) => ({ type, message, timestamp: index + 1 }));
}

describe('the game log shows what happened', () => {
  for (const testCase of fixture.cases) {
    it(testCase.name, () => {
      const turns = buildLogTurns(events(testCase.events), testCase.playerNames);
      // Oldest first, to compare with the fixture.
      const shown = [...turns].reverse().flatMap((turn) => [...turn.entries].reverse());
      expect(shown.map((entry) => [testCase.events[Number(entry.id)][0], entry.message])).toEqual(testCase.visible);
    });
  }

  it('keeps the Just Say No icon on a chain where one was played, and each entry keeps its event index', () => {
    const [rentTurn] = fixture.cases;
    const shown = buildLogTurns(events(rentTurn.events), rentTurn.playerNames)[0].entries;
    expect(shown.find((entry) => entry.message.startsWith('Ann placed'))?.id).toBe('2');
    const chain = fixture.cases[1];
    const resolved = buildLogTurns(events(chain.events), chain.playerNames)[0].entries
      .find((entry) => entry.message === 'Just Say No was overruled. The action went through.');
    expect(resolved?.icon).toBe('just_say_no');
  });

  it('reports a zero-dollar transfer when assets moved, and keeps the bot attribution', () => {
    const [pay] = events([['pay', 'Bob paid Ann $0 (Rent).']]);
    const event = { ...pay, paymentAssetCount: 2, automatedForPlayerId: 'p2' };
    const entry = buildLogTurns([event], ['Ann', 'Bob'])[0].entries[0];
    expect(entry.message).toBe('Bob handed over 2 cards worth $0 to Ann (Rent).');
    expect(entry.automatedForPlayerId).toBe('p2');
  });

  it('opens no turn for lines it hides', () => {
    const turns = buildLogTurns(events([
      ['turn_passed', 'Ann ended the turn.'],
      ['counter', 'Action resolved after counter chain.'],
    ]), ['Ann']);
    expect(turns.map((turn) => turn.number)).toEqual([1]);
  });
});
