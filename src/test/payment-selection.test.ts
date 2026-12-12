import { describe, expect, it } from 'vitest';
import { applyAction, createGame, getSuggestedPaymentCards, type GameState } from '../engine';
import { autoSelectPayment, paymentSelection } from '../ui/paymentSelection';

describe('payment selection', () => {
  it('requires both Classic Wilds in a $0 asset shortfall', () => {
    const cards = ['wild_all#1', 'wild_all#2'];
    expect(paymentSelection(cards, [], 1, 'classic')).toEqual({
      cards, selectedTotal: 0, totalPayableValue: 0, canSubmit: true,
    });
  });
  it('can submit empty only when there are no payable assets', () => {
    expect(paymentSelection([], [], 1, 'classic')).toEqual({
      cards: [], selectedTotal: 0, totalPayableValue: 0, canSubmit: true,
    });
  });
  it('requires every asset in a mixed shortfall and keeps affordable choices flexible', () => {
    expect(paymentSelection(['money_1#1', 'wild_all#1'], [], 3, 'classic').cards)
      .toEqual(['money_1#1', 'wild_all#1']);
    expect(paymentSelection(['money_1#1', 'wild_all#1'], [], 1, 'classic').canSubmit).toBe(false);
    expect(paymentSelection(['money_1#1', 'wild_all#1'], ['money_1#1'], 1, 'classic').canSubmit).toBe(true);
  });
});

describe('Auto-Select on a human payment sheet', () => {
  function payment(amount = 2): GameState {
    const state = createGame({ seed: 37, players: [{ id: 'p1', name: 'Host' }, { id: 'p2', name: 'Guest' }] });
    state.pending = { kind: 'payment', payload: {
      sourcePlayerId: 'p1', targetPlayerId: 'p2', amount, reason: 'Rent', actionCardId: 'rent_color#1',
    } };
    const payer = state.players[1];
    payer.bank = ['money_1#1'];
    payer.properties.orange = [{ cardId: 'orange_1#1', assignedColor: 'orange' }];
    payer.properties.light_blue = [{ cardId: 'wild_light_blue_railroad#1', assignedColor: 'light_blue' }];
    return state;
  }

  it('pays $2 with Orange alone, keeping the $1 and $4 Wild, without changing manual or bot choices', () => {
    const state = payment();
    const before = structuredClone(state);
    const manual = ['money_1#1', 'orange_1#1'];
    expect(getSuggestedPaymentCards(state, 'p2', 2)).toEqual(manual);
    const cards = autoSelectPayment(state);
    expect(cards).toEqual(['orange_1#1']);
    expect(state).toEqual(before);
    for (const selection of [cards, manual]) {
      expect(applyAction(state, { type: 'pay_request', playerId: 'p2', cards: selection }).error).toBeUndefined();
    }
    expect(paymentSelection([...manual, 'wild_light_blue_railroad#1'], manual, 2, 'classic').cards).toEqual(manual);
  });

  it('finds an exact alternative in another loose group, but never raids a complete set or spends a new Wild', () => {
    const state = payment(3);
    const payer = state.players[1];
    payer.bank = ['money_2#1'];
    payer.properties.red = [{ cardId: 'red_1#1', assignedColor: 'red' }];
    expect(autoSelectPayment(state)).toEqual(['red_1#1']);
    payer.properties.red.push({ cardId: 'red_1#2', assignedColor: 'red' }, { cardId: 'red_1#3', assignedColor: 'red' });
    payer.properties.brown = [{ cardId: 'wild_brown_light_blue#1', assignedColor: 'brown' }];
    // The exact Wild + bank is the engine's baseline here, not a new sacrifice.
    expect(autoSelectPayment(state).sort()).toEqual(['money_2#1', 'wild_brown_light_blue#1']);
    payer.properties.brown = [];
    expect(autoSelectPayment(state)).toEqual(['money_2#1', 'orange_1#1']);
    payer.bank = ['money_5#1'];
    expect(autoSelectPayment(state)).toEqual(['money_5#1']);
  });

  it('trims only the surplus cash, and won’t spend a new Wild just to hit an exact total', () => {
    const state = payment(5);
    const payer = state.players[1];
    payer.bank = ['money_2#1', 'money_1#1'];
    payer.properties.orange = [];
    payer.properties.red = [{ cardId: 'red_1#1', assignedColor: 'red' }];
    expect(autoSelectPayment(state)).toEqual(['money_2#1', 'red_1#1']);

    const withWild = payment(4);
    withWild.players[1].bank = ['money_3#1'];
    expect(autoSelectPayment(withWild)).toEqual(['money_3#1', 'orange_1#1']);
  });

  it('does not drop zero-value Classic Wilds in a shortfall, or add forbidden No Mercy assets', () => {
    const state = payment(12);
    state.players[1].properties.pink = [{ cardId: 'wild_all#1', assignedColor: 'pink' }];
    expect(autoSelectPayment(state).sort()).toEqual(['money_1#1', 'orange_1#1', 'wild_all#1', 'wild_light_blue_railroad#1']);
    state.variant = 'no_mercy';
    expect(autoSelectPayment(state).sort()).toEqual(['money_1#1', 'orange_1#1', 'wild_light_blue_railroad#1']);
  });
});
