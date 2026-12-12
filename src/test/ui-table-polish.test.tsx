import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createGame, getLegalActions, getNextPrompt, type GameState } from '../engine';
import { PlayChooser } from '../ui/components/PlayChooser';
import { GameTableScreen } from '../ui/screens/GameTableScreen';
import { PromptPanel } from '../ui/table/PromptPanel';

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

describe('UI polish items 4, 6, and 7', () => {
  it('shows remaining/overpay/exact payment status, Bank vs Properties grouping, complete-set warning, and Clear button', () => {
    const game = createGame({ seed: 1, players: [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'Bo' }] });
    const viewer = game.players[1];
    viewer.bank = ['money_2#1'];
    viewer.properties.brown = [
      { cardId: 'brown_1#1', assignedColor: 'brown' },
      { cardId: 'brown_1#2', assignedColor: 'brown' },
    ];
    game.pending = {
      kind: 'payment',
      payload: {
        sourcePlayerId: 'p1',
        targetPlayerId: 'p2',
        amount: 3,
        reason: 'Rent (red)',
        actionCardId: 'rent_red_yellow#1',
      },
    };

    const prompt = getNextPrompt(game);
    const legalActions = getLegalActions(game, 'p2');
    const onClearPayment = vi.fn();

    const { rerender } = render(
      <PromptPanel
        game={game}
        prompt={prompt}
        viewer={viewer}
        legalActions={legalActions}
        contextualActions={[]}
        disabled={false}
        pendingPayment={game.pending.payload}
        selectedPaymentCards={['money_2#1']}
        selectedPaymentTotal={2}
        totalPayableValue={4}
        paymentCanSubmit={false}
        selectedSelectionCardId={null}
        actionDetailText={() => null}
        onRunAction={vi.fn()}
        onPropertySelectionClick={vi.fn()}
        onPaymentCardToggle={vi.fn()}
        onAutoSelectPayment={vi.fn()}
        onClearPayment={onClearPayment}
        onSubmitSelectedPayment={vi.fn()}
        onOpenChoices={vi.fn()}
      />,
    );

    expect(screen.getByText('$1 left')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Bank cards' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Property cards' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /breaks complete set/i })).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Clear selected payment' }));
    expect(onClearPayment).toHaveBeenCalledTimes(1);

    rerender(
      <PromptPanel
        game={game}
        prompt={prompt}
        viewer={viewer}
        legalActions={legalActions}
        contextualActions={[]}
        disabled={false}
        pendingPayment={game.pending.payload}
        selectedPaymentCards={['money_2#1', 'brown_1#1', 'brown_1#2']}
        selectedPaymentTotal={4}
        totalPayableValue={4}
        paymentCanSubmit
        selectedSelectionCardId={null}
        actionDetailText={() => null}
        onRunAction={vi.fn()}
        onPropertySelectionClick={vi.fn()}
        onPaymentCardToggle={vi.fn()}
        onAutoSelectPayment={vi.fn()}
        onClearPayment={onClearPayment}
        onSubmitSelectedPayment={vi.fn()}
        onOpenChoices={vi.fn()}
      />,
    );

    expect(screen.getByText('+$1 over (no change)')).toBeInTheDocument();
  });

  it('supports numeric 1-9 shortcuts and inline risk tags in PlayChooser', () => {
    const onChoose = vi.fn();
    render(
      <PlayChooser
        cardId="deal_breaker#1"
        cardLabel="Deal Breaker"
        confirmRisky
        options={[
          { id: 'bank', label: 'Bank as $5' },
          {
            id: 'steal',
            label: 'Use on Bo',
            requiresConfirmation: true,
            riskLevel: 'high',
            previewText: 'This can steal an entire complete set.',
          },
        ]}
        onChoose={onChoose}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText('High impact')).toBeInTheDocument();
    expect(screen.getByText('This can steal an entire complete set.')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: '2' });
    expect(onChoose).toHaveBeenCalledWith('steal');
  });

  it('shows the card effect alongside the bank choice without changing keyboard order', () => {
    const game = createGame({ seed: 3, players: [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'Bo' }] });
    const onRunAction = vi.fn();
    const cardId = 'pass_go#3';
    const play = { type: 'play_action' as const, playerId: 'p1', cardId };
    render(
      <GameTableScreen
        {...makeBaseTableProps(game)}
        onRunAction={onRunAction}
        chooser={{
          cardId,
          cardLabel: 'Pass Go',
          variants: [
            { id: 'bank', label: 'Bank as $1', action: { type: 'play_to_bank', playerId: 'p1', cardId } },
            { id: 'play', label: 'Play Pass Go', action: play },
          ],
        }}
      />,
    );
    expect(screen.getByRole('button', { name: /Bank as \$1/ })).not.toHaveTextContent('Draw 2 extra cards.');
    expect(screen.getByRole('button', { name: /Play Pass Go/ })).toHaveTextContent('Draw 2 extra cards.');
    fireEvent.keyDown(document, { key: '2' });
    expect(onRunAction).toHaveBeenCalledWith(play, expect.anything(), { skipConfirmation: true });
  });

  it('passes skipConfirmation when choosing from PlayChooser in GameTableScreen', () => {
    const game = createGame({ seed: 2, players: [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'Bo' }] });
    const base = makeBaseTableProps(game);
    const onRunAction = vi.fn();
    const action = { type: 'play_action' as const, playerId: 'p1', cardId: 'sly_deal#1', targetPlayerId: 'p2' };

    render(
      <GameTableScreen
        {...base}
        confirmRiskyActions
        onRunAction={onRunAction}
        chooser={{
          cardId: 'sly_deal#1',
          cardLabel: 'Sly Deal',
          variants: [
            {
              id: 'use-bo',
              label: 'Use on Bo',
              action,
              requiresConfirmation: true,
              riskLevel: 'medium',
              previewText: 'This steals a property from Bo.',
            },
          ],
        }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Use on Bo/i }));
    expect(onRunAction).toHaveBeenCalledWith(action, expect.anything(), { skipConfirmation: true });
  });

  it('manages multiplayer host checkpoints via an in-app Sheet without window.prompt or window.confirm', () => {
    const game = createGame({ seed: 3, players: [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'Bo' }] });
    const base = makeBaseTableProps(game);
    const onSaveCheckpoint = vi.fn();
    const onLoadCheckpoint = vi.fn();
    const onDeleteCheckpoint = vi.fn();
    const promptSpy = vi.fn();
    const confirmSpy = vi.fn();
    vi.stubGlobal('prompt', promptSpy);
    vi.stubGlobal('confirm', confirmSpy);

    render(
      <GameTableScreen
        {...base}
        mode="multiplayer"
        multiplayerSeatPlayerId="p1"
        isMultiplayerHost
        checkpointSlots={[{ id: 'cp-1', name: 'Midgame', savedAt: Date.now() - 5_000 }]}
        onSaveCheckpoint={onSaveCheckpoint}
        onLoadCheckpoint={onLoadCheckpoint}
        onDeleteCheckpoint={onDeleteCheckpoint}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Game menu' }));
    fireEvent.click(screen.getByRole('button', { name: /Checkpoints \(1\)/i }));

    const dialog = screen.getByRole('dialog', { name: 'Checkpoints' });
    const input = within(dialog).getByLabelText('Checkpoint name');
    fireEvent.change(input, { target: { value: 'Before Rent' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save Checkpoint' }));
    expect(onSaveCheckpoint).toHaveBeenCalledWith('Before Rent');

    fireEvent.click(screen.getByRole('button', { name: 'Game menu' }));
    fireEvent.click(screen.getByRole('button', { name: /Checkpoints \(1\)/i }));
    const reopened = screen.getByRole('dialog', { name: 'Checkpoints' });
    fireEvent.click(within(reopened).getByRole('button', { name: 'Delete' }));
    fireEvent.click(within(reopened).getByRole('button', { name: 'Confirm Delete' }));
    expect(onDeleteCheckpoint).toHaveBeenCalledWith('cp-1');

    fireEvent.click(within(reopened).getByRole('button', { name: 'Load' }));
    expect(onLoadCheckpoint).toHaveBeenCalledWith('cp-1');
    expect(promptSpy).not.toHaveBeenCalled();
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it('shows opponent bank pills, off-turn last event while bot thinks, and toggles Game Log with L', () => {
    const game = createGame({
      seed: 4,
      players: [
        { id: 'p1', name: 'Ann', controller: 'human' },
        { id: 'p2', name: 'Bot', controller: 'bot' },
      ],
    });
    game.currentPlayerIndex = 1;
    game.turn.phase = 'action';
    game.history.push({ type: 'draw', message: 'Bot drew 2 cards.', timestamp: Date.now() });
    const base = makeBaseTableProps(game);

    render(<GameTableScreen {...base} revealedPlayerId="p1" />);

    const opponent = screen.getByRole('button', { name: /Show Bot's whole board/i });
    expect(within(opponent.closest('.opponent-summary') as HTMLElement).getByText('$0')).toBeVisible();
    const statusButton = screen.getByRole('button', { name: /Bot is thinking/i });
    expect(within(statusButton).getByText('Bot drew 2 cards.')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'l' });
    expect(document.querySelector('.table-details.is-open')).toBeInTheDocument();
  });
});
