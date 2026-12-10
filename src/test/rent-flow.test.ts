import { describe, expect, it } from 'vitest';
import { applyAction, createGame, type Action } from '../engine';
import type { GameEvent, LegalAction, PendingRent } from '../engine/types';
import { pendingRentContext, rentContextLabel, rentResultText, rentSeatActions } from '../ui/table/rentFlow';

const rent: PendingRent = { sourcePlayerId: 'landlord', actionCardId: 'rent_color#1', color: 'dark_blue', amount: 11 };
const legal = (targetPlayerId: string): LegalAction => ({
  label: 'Charge rent',
  action: { type: 'play_action', playerId: rent.sourcePlayerId, cardId: rent.actionCardId, targetPlayerId, color: rent.color },
});
const event = (type: string, message: string): GameEvent => ({ timestamp: 1, type, message });

describe('rent presentation', () => {
  it('maps only current legal actions to visible payer seats, otherwise retaining the choice panel', () => {
    const anna = legal('anna');
    const jules = legal('jules');
    expect([...rentSeatActions(rent, [anna, jules], ['anna', 'jules'])!.entries()]).toEqual([['anna', anna], ['jules', jules]]);
    expect(rentSeatActions(rent, [anna, jules], ['anna'])).toBeNull();
    expect(rentSeatActions(rent, [anna, anna], ['anna', 'jules'])).toBeNull();
    expect(rentSeatActions(rent, [legal(rent.sourcePlayerId)], [rent.sourcePlayerId])).toBeNull();
    expect(rentSeatActions(rent, [], ['anna'])).toBeNull();
  });

  it('uses the same amount and color while a payment counter is pending', () => {
    const payment = { ...rent, reason: 'Rent (dark_blue)', targetPlayerId: 'anna' };
    const context = { color: 'dark_blue', amount: 11, sourcePlayerId: 'landlord' };
    expect(pendingRentContext({ kind: 'payment', payload: payment })).toEqual(context);
    expect(pendingRentContext({ kind: 'counter', payload: {
      ...payment, chain: [], awaitingPlayerId: 'anna', effect: { kind: 'payment', payload: payment },
    } })).toEqual(context);
    expect(pendingRentContext({ kind: 'payment', payload: { ...payment, reason: 'Debt Collector' } })).toBeNull();
  });

  it.each([0, 1, 2])('shows the committed amount from %s Double Rent cards through targeting, response, and payment', (count) => {
    let game = createGame({ seed: 1, players: [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'Bo' }] });
    game.turn.phase = 'action';
    game.players[0].hand = ['double_rent#a', 'double_rent#b', 'rent_color#a'];
    game.players[0].properties.railroad = [{ cardId: 'railroad_1#a', assignedColor: 'railroad' }];
    game.players[1].bank = ['money_1#a'];
    game.players[1].hand = ['just_say_no#a'];
    const act = (action: Action) => {
      const result = applyAction(game, action);
      expect(result.error).toBeUndefined();
      game = result.state;
    };
    for (const cardId of ['double_rent#a', 'double_rent#b'].slice(0, count)) act({ type: 'play_action', playerId: 'p1', cardId });
    const rent = { type: 'play_action' as const, playerId: 'p1', cardId: 'rent_color#a', color: 'railroad' as const };
    act(rent);
    expect(game.turn.doubleRentMultiplier).toBe(1);
    const expected = count ? `$1 ×${2 ** count} = $${2 ** count} (Double Rent)` : '$1';
    expect(rentContextLabel(pendingRentContext(game.pending)!)).toBe(`Railroad rent · ${expected}`);
    act({ ...rent, targetPlayerId: 'p2' });
    expect(rentContextLabel(pendingRentContext(game.pending)!)).toBe(`Railroad rent · ${expected}`);
    act({ type: 'counter_response', playerId: 'p2', useJustSayNo: false });
    expect(rentContextLabel(pendingRentContext(game.pending)!)).toBe(`Railroad rent · ${expected}`);
    act({ type: 'pay_request', playerId: 'p2', cards: ['money_1#a'] });
    expect(rentResultText(game.history)).toBe(`Bo paid Ann $1 in Railroad rent.${count ? ` Charge: ${expected}.` : ''}`);
  });

  it('reports the authoritative paid value, including zero, never the request', () => {
    expect(rentResultText([event('pay', 'Anna paid Landlord $4 (Rent (dark_blue)).')])).toBe('Anna paid Landlord $4 in Dark Blue rent.');
    expect(rentResultText([event('pay', 'Anna paid Landlord $0 (Rent (dark_blue)).')])).toBe('No value was collected for Dark Blue rent.');
    expect(rentResultText([event('rent_target', 'Landlord charged Anna $11 rent.')])).toBeNull();
    expect(rentResultText([event('pay', 'Anna paid Landlord $5 (Debt Collector).')])).toBeNull();
  });

  it('ties a Just Say No outcome to the current rent, not a prior move', () => {
    const cancel = event('counter', 'Action canceled by Just Say No chain.');
    const rentStarted = event('action', 'Landlord played Double Rent for Green at $4.');
    expect(rentResultText([rentStarted, event('counter', 'Anna played Just Say No.'), cancel])).toBe('Rent blocked by Just Say No.');
    expect(rentResultText([rentStarted, event('action', 'Landlord played Debt Collector on Anna.'), cancel])).toBeNull();
  });
});
