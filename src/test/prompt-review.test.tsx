import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyAction, createGame, getLegalActions, getNextPrompt, type GameEvent, type GameState } from '../engine';
import { buildPostGameSummary } from '../stats';
import { PostGameScreen } from '../ui/screens/PostGameScreen';
import { GameTableScreen } from '../ui/screens/GameTableScreen';
import { useAutoAccept } from '../ui/table/autoAccept';

afterEach(() => {
  vi.useRealTimers();
});

const RESOLVED = 'Action resolved after counter chain.';
const noop = () => undefined;

function duel(humanName = 'You'): GameState {
  return createGame({
    seed: 13,
    players: [
      { id: 'p1', name: humanName, controller: 'human' },
      { id: 'p2', name: 'House Bot', controller: 'bot', botDifficulty: 'easy' },
    ],
  });
}

const event = (type: string, message: string, timestamp = Date.now()): GameEvent => ({ type, message, timestamp } as GameEvent);

function results(game: GameState, extra: Partial<Parameters<typeof PostGameScreen>[0]> = {}) {
  return render(<PostGameScreen
    game={game} postGameSummary={buildPostGameSummary(game, { version: 1, players: {} })} celebrationEnabled={false}
    reduceCelebrationEffects prefersReducedMotion isSharing={false} shareStatus={null} replayEvents={[]}
    showReplayTimeline={false} showAchievements={false} recentAchievementUnlockLabels={[]}
    titleRef={{ current: null }} formatDuration={(seconds) => `${seconds}s`}
    onToggleReduceEffects={noop} onStartRematch={noop} onShareImage={noop} onOpenSetup={noop} onOpenStats={noop} onGoHome={noop}
    {...extra}
  />);
}

describe('the results screen', () => {
  it('leaves a response nobody blocked out of the replay timeline', () => {
    const game = { ...duel(), winnerId: 'p1' };
    const replayEvents = [event('action', 'House Bot played Sly Deal.'), event('counter', RESOLVED)];
    results(game, { replayEvents, showReplayTimeline: true });
    expect(screen.queryByText(/overruled/)).toBeNull();
    expect(screen.getByText(/Event 1 \/ 1/)).toBeInTheDocument();
  });

  it('says You take the series', () => {
    const game = { ...duel(), winnerId: 'p1' };
    const { container } = results(game, { series: { bestOf: 3, wins: { p1: 2 }, gameNumber: 2, winnerId: 'p1' } });
    expect(container.querySelector('.postgame-series')).toHaveTextContent('You take the series: House Bot 0, You 2');
  });
});

function table(game: GameState, extra: Partial<Parameters<typeof GameTableScreen>[0]> = {}) {
  const prompt = getNextPrompt(game);
  const legalActions = getLegalActions(game, prompt.playerId);
  return render(<GameTableScreen
    game={game} prompt={prompt} isPaused={false} legalActions={legalActions} contextualActions={legalActions}
    revealedPlayerId={prompt.playerId} playableCardIds={new Set<string>()} selectedCardId={null}
    selectedPaymentCards={[]} selectedPaymentTotal={0} totalPayableValue={0} paymentCanSubmit={false}
    pendingPayment={null} chooser={null} shouldShowShield={false} turnStatusText="" isMandatoryPrompt={false}
    mainPhaseExhausted={false} discardOverLimitCount={0} showRulesHints coachHint={null} turnSnapshotsCount={0}
    showDebugActions={false} actionDetailText={() => null} onPauseToggle={noop} onOpenRules={noop}
    onToggleDebugActions={noop} onRunAction={noop} onCardClick={noop} onPropertySelectionClick={noop}
    onPaymentCardToggle={noop} onAutoSelectPayment={noop} onClearPayment={noop} onSubmitSelectedPayment={noop}
    onUndoLastPlay={noop} onResetTurnPlays={noop} onCloseChooser={noop} onRevealTurn={noop} onNavigateHome={noop}
    {...extra}
  />);
}

describe('the table', () => {
  it('takes the Last Action type and text from the same event', () => {
    const game = duel();
    game.history.push(event('bank', 'House Bot banked $2.'), event('counter', RESOLVED));
    table(game);
    const panel = screen.getByRole('region', { name: 'Last action' });
    expect(panel).toHaveTextContent('House Bot banked $2.');
    expect(panel).toHaveTextContent('Bank |');
  });

  it('never calls another player You to a spectator', () => {
    const game = duel('Player 1');
    game.history.push(event('bank', 'Player 1 banked $2.'));
    table(game, { isSpectator: true });
    expect(screen.getByRole('region', { name: 'Last action' })).toHaveTextContent('Player 1 banked $2.');
  });
});

/** A Sly Deal on the viewer: waiting, accepted (the bot still picking), then picked. */
function steal() {
  const game = duel();
  game.turn = { phase: 'action', playsUsed: 0, doubleRentMultiplier: 1, endingTurn: false };
  game.currentPlayerIndex = 1;
  game.players[1].hand = ['sly_deal#1'];
  game.players[0].hand = [];
  game.players[0].properties.red = [{ cardId: 'red_1#1', assignedColor: 'red' }];
  const asked = applyAction(game, { type: 'play_action', playerId: 'p2', cardId: 'sly_deal#1', targetPlayerId: 'p1' }).state;
  const picking = applyAction(asked, getLegalActions(asked, 'p1')[0].action).state;
  const taken = applyAction(picking, getLegalActions(picking, 'p2')[0].action).state;
  return { asked, picking, taken };
}

function hook(first: GameState) {
  const onRun = vi.fn();
  const view = renderHook(({ game }: { game: GameState }) => useAutoAccept({
    game, viewerId: 'p1', legalActions: getLegalActions(game, 'p1'), enabled: true, onRun,
  }), { initialProps: { game: first } });
  const show = (game: GameState) => view.rerender({ game });
  const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
  return { onRun, show, wait, result: view.result };
}

describe('the skipped Accept notice', () => {
  it('does not come back for a loss after it has gone', () => {
    vi.useFakeTimers();
    const { asked, picking, taken } = steal();
    const { show, wait, result } = hook(asked);
    wait(900);
    show(picking);
    wait(4000);
    expect(result.current.notice).toBeNull();
    show(taken);
    expect(result.current.notice).toBeNull();
  });

  it('answers again when the same point is reached a second time', () => {
    vi.useFakeTimers();
    const { asked, picking } = steal();
    const { onRun, show, wait } = hook(asked);
    wait(900);
    expect(onRun).toHaveBeenCalledTimes(1);
    show(picking);
    show(asked);
    wait(900);
    expect(onRun).toHaveBeenCalledTimes(2);
  });
});
