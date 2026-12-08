import { describe, expect, it } from 'vitest';
import type { GameEvent, LegalAction, PendingRent } from '../engine/types';
import { pendingRentContext, rentResultText, rentSeatActions } from '../ui/table/rentFlow';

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
