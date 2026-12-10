import { describe, expect, it } from 'vitest';
import { paymentSelection } from '../ui/paymentSelection';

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
