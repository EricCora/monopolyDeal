import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PropertyColor } from '../cards/catalog';
import { applyAction, createGame, getLegalActions } from '../engine/game';
import type { GameState, LegalAction } from '../engine/types';
import { PromptPanel } from '../ui/table/PromptPanel';
import { colorProgress, completingCards, forcedDealTap, progressCaption, setsCompleted, setsWarning } from '../ui/table/rivalSets';

// The same cases as DealKit's RivalSetsTests.
type Table = Partial<Record<PropertyColor, string[]>>;

function table(rival: Table, mine: Table, variant: 'classic' | 'no_mercy' = 'classic'): GameState {
  const game = createGame({ seed: 13, variant, players: [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'Bo' }] });
  game.turn = { phase: 'action', playsUsed: 0, doubleRentMultiplier: 1, endingTurn: false };
  game.currentPlayerIndex = 0;
  [rival, mine].forEach((lanes, seat) => {
    for (const [color, ids] of Object.entries(lanes) as [PropertyColor, string[]][]) {
      game.players[seat].properties[color] = ids.map((cardId) => ({ cardId, assignedColor: color }));
    }
  });
  return game;
}

/** Ann (the rival) charges Bo, who has to choose cards. */
function owing(rival: Table, mine: Table, variant: 'classic' | 'no_mercy' = 'classic'): GameState {
  const game = table(rival, mine, variant);
  game.players[1].bank = ['money_1#1'];
  game.pending = { kind: 'payment', payload: { sourcePlayerId: 'p1', targetPlayerId: 'p2', amount: 5, reason: 'Debt Collector', actionCardId: 'debt_collector#1' } };
  return game;
}

const marks = (game: GameState, payable: string[], selected: string[] = []) => [...completingCards(game, payable, selected)].sort();

describe('what a payment would hand the rival', () => {
  it('marks the card that completes their set, and never a Bank card', () => {
    const game = owing({ railroad: ['railroad_1#1', 'railroad_1#2', 'railroad_1#3'] }, { railroad: ['railroad_1#4'] });
    expect(marks(game, ['money_1#1', 'railroad_1#4'])).toEqual(['railroad_1#4']);
    expect(setsCompleted(game, ['money_1#1'])).toEqual([]);
    expect(setsWarning(setsCompleted(game, ['railroad_1#4']))).toBe('This completes their Railroad set');
  });

  it('counts two cards that complete a set together', () => {
    const game = owing({}, { brown: ['brown_1#1', 'brown_1#2'] });
    const payable = ['brown_1#1', 'brown_1#2'];
    expect(marks(game, payable)).toEqual([]);
    expect(marks(game, payable, ['brown_1#1'])).toEqual(['brown_1#2']);
    expect(marks(game, payable, payable)).toEqual(payable);
    expect(setsCompleted(game, payable)).toEqual(['brown']);
  });

  it('uses the color a Wild will arrive as', () => {
    const rival: Table = { brown: ['brown_1#1'] };
    expect(marks(owing(rival, { brown: ['wild_brown_light_blue#1'] }), ['wild_brown_light_blue#1'])).toEqual(['wild_brown_light_blue#1']);
    expect(marks(owing(rival, { light_blue: ['wild_brown_light_blue#1'] }), ['wild_brown_light_blue#1'])).toEqual([]);
  });

  it('never lets any-color Wilds complete a set on their own', () => {
    const wilds = ['wild_all#1', 'wild_all#2'];
    expect(setsCompleted(owing({}, { utility: wilds }), wilds)).toEqual([]);
    expect(marks(owing({ utility: ['utility_1#1'] }, { utility: wilds }), wilds)).toEqual(wilds);
  });

  it('sends a building to their Bank, not their set', () => {
    const game = owing({ brown: ['brown_1#1'] }, { red: ['red_1#1', 'red_1#2', 'red_1#3', 'house#1'] });
    expect(marks(game, ['house#1'])).toEqual([]);
  });

  it('notices a second set of a color they already have', () => {
    const game = owing({ brown: ['brown_1#1', 'brown_1#2', 'wild_all#1'] }, { brown: ['wild_brown_light_blue#1'] });
    expect(marks(game, ['wild_brown_light_blue#1'])).toEqual(['wild_brown_light_blue#1']);
  });

  it.each(['classic', 'no_mercy'] as const)('still works on an online %s table, where hands are hidden', (variant) => {
    const game = owing({ brown: ['brown_1#1'] }, { brown: ['brown_1#2'] }, variant);
    game.players.forEach((player) => { player.hand = player.hand.map(() => '__hidden__'); });
    game.drawPile = game.drawPile.map(() => '__hidden__');
    expect(marks(game, ['brown_1#2'])).toEqual(['brown_1#2']);
  });

  it('works under No Mercy, debt and all', () => {
    const game = owing({ brown: ['brown_1#1'] }, { brown: ['brown_1#2'] }, 'no_mercy');
    expect(marks(game, ['money_1#1', 'brown_1#2'])).toEqual(['brown_1#2']);
  });
});

describe('your own progress under a card you could take', () => {
  const mine: Table = { red: ['red_1#1', 'red_1#2'], brown: ['brown_1#1'] };

  it('counts your set in that color', () => {
    const viewer = table({}, mine).players[1];
    expect(colorProgress(viewer, 'red', 'classic')).toEqual({ have: 2, need: 3 });
    expect(progressCaption(viewer, 'classic', 'red_1#3', ['red'])).toBe('You have 2 of 3');
    expect(progressCaption(viewer, 'classic', 'green_1#1', ['green'])).toBe('You have 0 of 3');
  });

  it('names the color for a Wild and picks the closest set', () => {
    const viewer = table({}, mine).players[1];
    expect(progressCaption(viewer, 'classic', 'wild_red_yellow#1', ['red', 'yellow'])).toBe('Red: 2 of 3');
  });

  it('leaves out the card you are giving away', () => {
    const viewer = table({}, mine).players[1];
    expect(progressCaption(viewer, 'classic', 'red_1#3', ['red'], 'red_1#2')).toBe('You have 1 of 3');
  });
});

describe('a Forced Deal picked in either order', () => {
  function forced(): LegalAction[] {
    const game = table({ pink: ['pink_1#1'], red: ['red_1#1'] }, { utility: ['utility_1#1'], brown: ['brown_1#1'] });
    game.players[0].hand = ['forced_deal#1'];
    let state = applyAction(game, { type: 'play_action', playerId: 'p1', cardId: 'forced_deal#1', targetPlayerId: 'p2' }).state;
    state = applyAction(state, { type: 'counter_response', playerId: 'p2', useJustSayNo: false }).state;
    return getLegalActions(state, 'p1');
  }
  const give = { side: 'give' as const, cardId: 'pink_1#1', color: 'pink' as const };
  const take = { side: 'take' as const, cardId: 'brown_1#1', color: 'brown' as const };

  it('performs on the second pick whichever side came first', () => {
    const picks = forced();
    for (const [first, second] of [[give, take], [take, give]]) {
      const one = forcedDealTap(null, first, picks);
      expect(one).toEqual({ selection: first, matches: [] });
      const two = forcedDealTap(one.selection, second, picks);
      expect(two.matches.length).toBeGreaterThan(0);
      expect(two.matches[0].action).toMatchObject({ giveCardId: 'pink_1#1', takeCardId: 'brown_1#1' });
    }
  });

  it('switches or clears the first pick', () => {
    const picks = forced();
    const other = { side: 'give' as const, cardId: 'red_1#1', color: 'red' as const };
    expect(forcedDealTap(give, other, picks).selection).toEqual(other);
    expect(forcedDealTap(give, give, picks).selection).toBeNull();
  });
});

function panel(game: GameState, viewerIndex: number, legalActions: LegalAction[], selected: string[] = []) {
  return {
    game, viewer: game.players[viewerIndex], legalActions, contextualActions: [], disabled: false,
    prompt: { kind: 'selection' as const, playerId: game.players[viewerIndex].id, text: '' },
    pendingPayment: game.pending?.kind === 'payment' ? game.pending.payload : null,
    selectedPaymentCards: selected, selectedPaymentTotal: 0, totalPayableValue: 10, paymentCanSubmit: true,
    selectedSelectionCardId: null, actionDetailText: () => null, onRunAction: vi.fn(), onPropertySelectionClick: vi.fn(),
    onPaymentCardToggle: vi.fn(), onAutoSelectPayment: vi.fn(), onClearPayment: vi.fn(), onSubmitSelectedPayment: vi.fn(), onOpenChoices: vi.fn(),
  };
}

describe('the panels show it', () => {
  it('keeps their sets on the payment sheet and warns about a completing card', () => {
    const game = owing({ railroad: ['railroad_1#1', 'railroad_1#2', 'railroad_1#3'] }, { railroad: ['railroad_1#4'] });
    const { rerender } = render(<PromptPanel {...panel(game, 1, [])} />);
    expect(screen.getByRole('group', { name: 'Their sets' })).toBeInTheDocument();
    expect(screen.getByLabelText('Railroad, 3 of 4')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pay with Railroad, would complete their Railroad set' })).toBeInTheDocument();
    expect(screen.queryByText('This completes their Railroad set')).not.toBeInTheDocument();
    rerender(<PromptPanel {...panel(game, 1, [], ['railroad_1#4'])} />);
    expect(screen.getByText('This completes their Railroad set')).toBeInTheDocument();
  });

  it('announces only the set each completing card adds', () => {
    const game = owing({ brown: ['brown_1#1'], utility: ['utility_1#1'] }, { brown: ['brown_1#2'], utility: ['utility_1#2'] });
    game.players[1].bank = ['money_5#1'];
    render(<PromptPanel {...panel(game, 1, [], ['brown_1#2', 'utility_1#2'])} />);
    expect(screen.getByRole('button', { name: 'Pay with Brown, would complete their Brown set' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pay with Utility, would complete their Utility set' })).toBeInTheDocument();
    expect(screen.getByText('This completes their Brown and Utility sets')).toBeInTheDocument();
  });

  it('shows both Forced Deal rows before any pick, with your progress', () => {
    const game = table({ brown: ['brown_1#1'] }, { brown: ['brown_1#2'], utility: ['utility_1#1'] });
    game.players[0].hand = ['forced_deal#1'];
    let state = applyAction(game, { type: 'play_action', playerId: 'p1', cardId: 'forced_deal#1', targetPlayerId: 'p2' }).state;
    state = applyAction(state, { type: 'counter_response', playerId: 'p2', useJustSayNo: false }).state;
    render(<PromptPanel {...panel(state, 0, getLegalActions(state, 'p1'))} />);
    expect(screen.getByText('You take')).toBeInTheDocument();
    expect(screen.getByText('You give')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Take Brown, You have 1 of 2' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Give Brown' })).toBeEnabled();
  });
});
