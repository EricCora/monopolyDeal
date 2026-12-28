import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { applyAction, createGame, getLegalActions, getNextPrompt, type GameState } from '../engine';
import { GameTableScreen } from '../ui/screens/GameTableScreen';

afterEach(() => { cleanup(); vi.useRealTimers(); });

function makeBaseTableProps(game: GameState) {
  const prompt = getNextPrompt(game);
  const legalActions = getLegalActions(game, prompt.playerId);
  return {
    game,
    prompt,
    isPaused: false,
    legalActions,
    contextualActions: legalActions,
    revealedPlayerId: prompt.playerId,
    playableCardIds: new Set<string>(),
    selectedCardId: null,
    selectedPaymentCards: [],
    selectedPaymentTotal: 0,
    totalPayableValue: 0,
    paymentCanSubmit: false,
    pendingPayment: null,
    chooser: null,
    shouldShowShield: false,
    turnStatusText: '',
    isMandatoryPrompt: false,
    mainPhaseExhausted: false,
    discardOverLimitCount: 0,
    showRulesHints: true,
    coachHint: null,
    turnSnapshotsCount: 0,
    showDebugActions: false,
    actionDetailText: () => null,
    onPauseToggle: vi.fn(),
    onOpenRules: vi.fn(),
    onToggleDebugActions: vi.fn(),
    onRunAction: vi.fn(),
    onCardClick: vi.fn(),
    onPropertySelectionClick: vi.fn(),
    onPaymentCardToggle: vi.fn(),
    onAutoSelectPayment: vi.fn(),
    onClearPayment: vi.fn(),
    onSubmitSelectedPayment: vi.fn(),
    onUndoLastPlay: vi.fn(),
    onResetTurnPlays: vi.fn(),
    onCloseChooser: vi.fn(),
    onRevealTurn: vi.fn(),
    onNavigateHome: vi.fn(),
  };
}

/** A bot's Sly Deal that the viewer can only accept. */
function attacked() {
  const game = createGame({ seed: 7, players: [
    { id: 'p1', name: 'You', controller: 'human' },
    { id: 'p2', name: 'House Bot', controller: 'bot', botDifficulty: 'easy' },
  ] });
  game.turn = { phase: 'action', playsUsed: 0, doubleRentMultiplier: 1, endingTurn: false };
  game.currentPlayerIndex = 1;
  game.players[1].hand = ['sly_deal#1'];
  game.players[0].hand = [];
  game.players[0].properties.red = [{ cardId: 'red_1#1', assignedColor: 'red' }];
  return applyAction(game, { type: 'play_action', playerId: 'p2', cardId: 'sly_deal#1', targetPlayerId: 'p1' }).state;
}

it.each([[true, 0], [false, 1]])('with teaching %s, accepts by itself %i times', (teaching, times) => {
  vi.useFakeTimers();
  const game = attacked();
  const onRunAction = vi.fn();
  render(<GameTableScreen
    {...makeBaseTableProps(game)} prompt={getNextPrompt(game)} revealedPlayerId="p1"
    legalActions={getLegalActions(game, 'p1')} onRunAction={onRunAction} teaching={teaching}
  />);
  act(() => { vi.advanceTimersByTime(1000); });
  expect(onRunAction).toHaveBeenCalledTimes(times);
  expect(screen.queryAllByRole('button', { name: /accept/i }).length > 0).toBe(teaching);
});
