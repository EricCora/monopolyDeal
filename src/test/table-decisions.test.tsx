import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createGame } from '../engine/game';
import type { GameState, LegalAction, TurnPrompt } from '../engine/types';
import { PrivateHandoff } from '../ui/table/PrivateHandoff';
import { PromptPanel } from '../ui/table/PromptPanel';

function game(variant: 'classic' | 'no_mercy' = 'classic') {
  return createGame({ seed: 13, variant, players: [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'Bo' }] });
}

function panel(state: GameState, kind: TurnPrompt['kind'], legalActions: LegalAction[] = []) {
  return {
    game: state, viewer: state.players[1], prompt: { kind, playerId: 'p2', text: '' }, legalActions,
    contextualActions: [], disabled: false, pendingPayment: state.pending?.kind === 'payment' ? state.pending.payload : null,
    selectedPaymentCards: [], selectedPaymentTotal: 0, totalPayableValue: 0, paymentCanSubmit: true,
    selectedSelectionCardId: null, actionDetailText: vi.fn(() => null), onRunAction: vi.fn(),
    onPropertySelectionClick: vi.fn(), onPaymentCardToggle: vi.fn(), onAutoSelectPayment: vi.fn(),
    onClearPayment: vi.fn(), onSubmitSelectedPayment: vi.fn(), onOpenChoices: vi.fn(),
  };
}

describe('table decisions', () => {
  it('puts the exact attack title beside each legal counter response', () => {
    const state = game('no_mercy');
    const source = { sourcePlayerId: 'p1', targetPlayerId: 'p2', actionCardId: 'tough_luck#a' };
    state.pending = { kind: 'counter', payload: {
      ...source, chain: [], awaitingPlayerId: 'p2',
      effect: { kind: 'no_mercy', payload: { ...source, effect: 'tough_luck' } },
    } };
    const actions: LegalAction[] = [
      { action: { type: 'counter_response', playerId: 'p2', useJustSayNo: true, cardId: 'just_say_no#b' }, label: 'Just Say No' },
      { action: { type: 'counter_response', playerId: 'p2', useJustSayNo: false }, label: 'Accept' },
    ];
    const props = panel(state, 'response', actions);
    render(<PromptPanel {...props} />);
    expect(screen.getByRole('heading', { name: 'Tough Luck' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(props.onRunAction).toHaveBeenCalledWith(actions[1].action, actions[1]);
    expect(screen.getByRole('button', { name: 'Just Say No' })).toBeEnabled();
  });

  it('lists required zero-value assets and shows an error without dismissing Pay', () => {
    const state = game();
    state.players[1].bank = [];
    state.players[1].properties.brown = ['wild_all#a', 'wild_all#b'].map((cardId) => ({ cardId, assignedColor: 'brown' }));
    state.pending = { kind: 'payment', payload: {
      sourcePlayerId: 'p1', targetPlayerId: 'p2', amount: 1, reason: 'Rent (brown)', actionCardId: 'rent_color#a',
    } };
    const props = panel(state, 'payment');
    const { container } = render(<PromptPanel {...props} selectedPaymentCards={['wild_all#a', 'wild_all#b']} paymentError="The room changed. Try again." />);
    const required = screen.getAllByRole('button', { name: /Pay with Wild Any.*required/i });
    expect(required).toHaveLength(2);
    required.forEach((card) => {
      expect(card).toBeDisabled();
      expect(card).toHaveAttribute('aria-pressed', 'true');
    });
    expect(screen.getByText(/2 \$0 cards still go/)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('The room changed. Try again.');
    const submit = screen.getByRole('button', { name: 'Pay 2 cards' });
    expect(submit.closest('.payment-footer')).toBeTruthy();
    expect(container.querySelector('.payment-asset-scroll')).not.toContainElement(submit);
    fireEvent.click(submit);
    expect(props.onSubmitSelectedPayment).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Pay Nothing' })).not.toBeInTheDocument();
  });

  it('focuses Reveal, wraps Tab, and restores the previously active control', () => {
    const { rerender } = render(<div><button type="button">Game menu</button></div>);
    const menu = screen.getByRole('button', { name: 'Game menu' });
    menu.focus();
    rerender(<div><button type="button">Game menu</button><PrivateHandoff><button type="button">Show My Hand</button></PrivateHandoff></div>);
    const reveal = screen.getByRole('button', { name: 'Show My Hand' });
    expect(reveal).toHaveFocus();
    expect(menu).toHaveAttribute('inert');
    expect(fireEvent.keyDown(reveal, { key: 'Tab', shiftKey: true })).toBe(false);
    expect(reveal).toHaveFocus();
    rerender(<div><button type="button">Game menu</button></div>);
    expect(menu).not.toHaveAttribute('inert');
    expect(menu).toHaveFocus();
  });
});
