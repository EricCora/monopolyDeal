import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createGame, getLegalActions, getNextPrompt } from '../engine';
import { PromptPanel } from '../ui/table/PromptPanel';
import { bankByValueDescending } from '../ui/table/paymentOrder';

describe('payment sheet Bank order', () => {
  it('orders Bank cards from most to least valuable, keeping equal cards in Bank order', () => {
    expect(bankByValueDescending(['money_2#1', 'money_3#1', 'money_1#1', 'money_10#1', 'pass_go#1', 'money_4#1', 'money_1#2'], 'classic'))
      .toEqual(['money_10#1', 'money_4#1', 'money_3#1', 'money_2#1', 'money_1#1', 'pass_go#1', 'money_1#2']);
  });

  it('shows the Bank in the pay sheet most valuable first', () => {
    const game = createGame({ seed: 1, players: [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'Bo' }] });
    const viewer = game.players[1];
    viewer.bank = ['money_2#1', 'money_3#1', 'money_1#1', 'money_10#1', 'money_4#1'];
    game.pending = {
      kind: 'payment',
      payload: { sourcePlayerId: 'p1', targetPlayerId: 'p2', amount: 2, reason: "It's My Birthday", actionCardId: 'its_my_birthday#1' },
    };
    const prompt = getNextPrompt(game);
    render(
      <PromptPanel
        game={game}
        prompt={prompt}
        viewer={viewer}
        legalActions={getLegalActions(game, 'p2')}
        contextualActions={[]}
        disabled={false}
        pendingPayment={game.pending.payload}
        selectedPaymentCards={[]}
        selectedPaymentTotal={0}
        totalPayableValue={20}
        paymentCanSubmit={false}
        selectedSelectionCardId={null}
        actionDetailText={() => null}
        onRunAction={vi.fn()}
        onPropertySelectionClick={vi.fn()}
        onPaymentCardToggle={vi.fn()}
        onAutoSelectPayment={vi.fn()}
        onClearPayment={vi.fn()}
        onSubmitSelectedPayment={vi.fn()}
        onOpenChoices={vi.fn()}
      />,
    );
    const bank = screen.getByRole('group', { name: 'Bank cards' });
    expect(within(bank).getAllByRole('button').map((button) => button.getAttribute('aria-label')))
      .toEqual(['Pay with $10', 'Pay with $4', 'Pay with $3', 'Pay with $2', 'Pay with $1']);
  });
});
