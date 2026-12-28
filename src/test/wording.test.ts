import { describe, expect, it } from 'vitest';
import { applyAction, createGame } from '../engine';
import type { GameEvent } from '../engine';
import { recordMatchAction } from '../stats/matchActions';
import { buildPostGameSummary } from '../stats/postGame';
import { loadLifetimeStats } from '../persistence/storage';
import { buildLogTurns, latestLine } from '../ui/table/gameLog';
import { cardCount, personalize, sayAs, youName } from '../ui/table/wording';

// The same cases as DealKit's WordingTests.
const events = (pairs: [string, string][]): GameEvent[] => pairs.map(([type, message], index) => ({ type, message, timestamp: index + 1 }));

describe('wording', () => {
  it('counts one card in the singular', () => {
    expect([cardCount(0), cardCount(1), cardCount(2)]).toEqual(['0 cards', '1 card', '2 cards']);
    expect(sayAs('Ann drew 1 cards.', null)).toBe('Ann drew 1 card.');
    expect(sayAs('Ann drew 11 cards.', null)).toBe('Ann drew 11 cards.');
  });

  it('never says an action resolved after a counter chain', () => {
    expect(sayAs('Action resolved after counter chain.', null)).toBe('Just Say No was overruled. The action went through.');
  });

  it('speaks to the only human who never picked a name', () => {
    const you = 'Player 1';
    expect(sayAs('Player 1 played Sly Deal on Bo.', you)).toBe('You played Sly Deal on Bo.');
    expect(sayAs('Bo paid Player 1 $5 (Debt Collector).', you)).toBe('Bo paid you $5 (Debt Collector).');
    expect(sayAs("Bo stole Player 1's light_blue set.", you)).toBe('Bo stole your light blue set.');
    expect(sayAs('Player 1 gets another turn.', you)).toBe('You get another turn.');
    expect(sayAs('The deck ran out. Player 1 wins on complete sets and table value.', you)).toBe('The deck ran out. You win on complete sets and table value.');
    expect(sayAs('Player 10 played Sly Deal on Bo.', you)).toBe('Player 10 played Sly Deal on Bo.');
    expect(sayAs('Bo paid You $5 (Rent).', 'You')).toBe('Bo paid you $5 (Rent).');
    expect(sayAs('Bo played Sly Deal on You.', 'You')).toBe('Bo played Sly Deal on you.');
  });

  it('keeps names that were chosen, and names in games with more than one person', () => {
    const bot = { name: 'House Bot', controller: 'bot' as const };
    expect(youName([{ name: 'Player 1' }, bot])).toBe('Player 1');
    expect(youName([{ name: 'You', controller: 'human' }, bot])).toBe('You');
    expect(youName([{ name: 'Sam' }, bot])).toBeNull();
    expect(youName([{ name: 'Player 1' }, { name: 'Player 2' }])).toBeNull();
  });

  it('names the property cards used to pay', () => {
    const [pay] = events([['pay', 'House Bot paid You $5 (Debt Collector).']]);
    const paid = { ...pay, paymentCardIds: ['brown_1#1', 'money_4#1'] };
    expect(buildLogTurns([paid], ['You', 'House Bot'], false, { you: 'You' })[0].entries[0].message)
      .toBe('House Bot paid you $5 (Debt Collector): Brown property + $4.');
    // Saves from before the card list read as they did.
    expect(buildLogTurns([pay], ['You', 'House Bot'], false, { you: 'You' })[0].entries[0].message)
      .toBe('House Bot paid you $5 (Debt Collector).');
  });

  it('records which cards paid', () => {
    const game = createGame({ seed: 13, players: [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'Bo' }] });
    game.players[1].bank = ['money_4#1'];
    game.players[1].properties.brown = [{ cardId: 'brown_1#1', assignedColor: 'brown' }];
    game.pending = { kind: 'payment', payload: { sourcePlayerId: 'p1', targetPlayerId: 'p2', amount: 5, reason: 'Debt Collector', actionCardId: 'debt_collector#1' } };
    const action = { type: 'pay_request' as const, playerId: 'p2', cards: ['brown_1#1', 'money_4#1'] };
    const result = applyAction(game, action);
    recordMatchAction(result.state, action, result.events);
    expect(result.state.history.at(-1)?.paymentCardIds).toEqual(['brown_1#1', 'money_4#1']);
  });

  it('headlines the log turn with You, and shows the last line worth showing', () => {
    const history = events([
      ['action', 'Player 1 played Debt Collector on Bo.'],
      ['counter', 'Action resolved after counter chain.'],
    ]);
    expect(buildLogTurns(history, ['Player 1', 'Bo'], false, { you: 'Player 1' })[0].playerName).toBe('You');
    expect(latestLine(history, ['Player 1', 'Bo'], { you: 'Player 1' })).toBe('You played Debt Collector on Bo.');
  });

  it('leaves routine bank moves and resolved counters out of the recap', () => {
    const game = createGame({ seed: 13, players: [{ id: 'p1', name: 'Player 1' }, { id: 'p2', name: 'Bo', controller: 'bot' }] });
    game.winnerId = 'p1';
    game.history = events([
      ['deal_breaker', 'Player 1 played Deal Breaker on Bo.'],
      ['bank', 'Bo banked $1.'],
      ['property', 'Player 1 placed Red in red.'],
      ['counter', 'Action resolved after counter chain.'],
    ]);
    game.history.splice(2, 0, ...events([['bank', 'Player 1 banked $2.'], ['counter', 'Action resolved after counter chain.']]));
    const summary = buildPostGameSummary(game, loadLifetimeStats());
    expect(summary.winningMove).toBe('Player 1 placed Red in red.');
    expect(summary.momentumShift).toBe('Player 1 flipped control by stealing a complete set.');
    const shown = personalize(summary, game.players);
    expect(shown.winnerName).toBe('You');
    expect(shown.momentumShift).toBe('You flipped control by stealing a complete set.');
    expect(shown.winningMove).toBe('You placed Red in red.');
    expect(shown.players.map((player) => player.name)).toContain('You');
    expect(shown.recentEvents.map((event) => event.message).join(' ')).not.toContain('counter chain');
  });
});
