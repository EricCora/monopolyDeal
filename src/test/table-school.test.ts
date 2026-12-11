import { describe, expect, it } from 'vitest';
import { getLegalActions, getNextPrompt, getSetCompletionCount, type Action } from '../engine';
import { openSchoolPuzzle, playSchoolChoice, schoolPlayer, type SchoolPuzzle } from '../school/schoolPuzzle';
import cases from '../../apps/ios/DealKit/Tests/DealKitTests/Fixtures/TableSchool/outcomes.json';

describe('Table School shared parity fixture', () => {
  for (const fixture of cases) {
    it(`resolves and resets ${fixture.puzzle}`, () => {
      const puzzle = fixture.puzzle as SchoolPuzzle;
      const initial = openSchoolPuzzle(puzzle);
      const opening = structuredClone(initial);
      expect(getNextPrompt(initial)).toMatchObject({ kind: fixture.prompt, playerId: schoolPlayer });
      const pending = initial.pending;
      const rent = pending?.kind === 'payment' ? pending.payload : pending?.kind === 'counter'
        && pending.payload.effect.kind === 'payment' ? pending.payload.effect.payload : null;
      expect(rent).toMatchObject({ amount: fixture.amount, targetPlayerId: schoolPlayer });
      for (const choice of fixture.choices) {
        const action = choice.action as Action;
        expect(getLegalActions(initial, schoolPlayer).map((item) => item.action)).toContainEqual(action);
        const result = playSchoolChoice(puzzle, initial, action);
        if (!result || !('game' in result)) throw new Error('Expected a resolved choice');
        const [rival, you] = result.game.players;
        expect(you.bank).toEqual(choice.bank);
        expect(you.properties.brown.map((card) => card.cardId)).toEqual(choice.brownCards);
        expect(rival.bank).toEqual(choice.rivalBank);
        expect(rival.properties.brown.map((card) => card.cardId)).toEqual(choice.rivalBrownCards);
        expect(getSetCompletionCount(you)).toBe(choice.sets);
        expect(result.game.discardPile).toEqual(choice.discard);
        expect(result.game.pending).toBeNull();
        expect(result.why).toContain(choice.why);
        expect(initial).toEqual(opening);
        expect(openSchoolPuzzle(puzzle)).toEqual(opening);
      }
    });
  }

  it('rejects an underpayment without moving any cards', () => {
    const game = openSchoolPuzzle('rent');
    expect(playSchoolChoice('rent', game, { type: 'pay_request', playerId: schoolPlayer, cards: [] })).toHaveProperty('error');
    expect(game).toEqual(openSchoolPuzzle('rent'));
  });
});
