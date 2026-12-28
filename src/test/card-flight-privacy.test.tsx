import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyAction, createGame, getLegalActions, getNextPrompt, isGameOver, type GameState } from '../engine';
import { GameTableScreen } from '../ui/screens/GameTableScreen';

// A card only travels to an element that names it, so no card in a rival's hand may
// have one, whatever put it there: a draw, a reshuffle, Pass Go, a debt or a swap.
beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    matches: media.includes('orientation: landscape'), media, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  }));
});
afterEach(() => vi.unstubAllGlobals());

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

function random(seed: number) {
  let current = seed;
  return () => (current = (current * 1664525 + 1013904223) % 4294967296) / 4294967296;
}

describe('card travel never reveals a hand', () => {
  it.each(['classic', 'no_mercy'] as const)('%s', (variant) => {
    const wanted = variant === 'classic' ? ['pass_go', 'reshuffle'] : ['pass_go', 'reshuffle', 'tough_luck', 'unfair_trade', 'repay_debt', 'resolve_debt_card'];
    const seen = new Set<string>();
    let rendered = 0;
    for (let seed = 1; seed < 400 && wanted.some((name) => !seen.has(name)); seed++) {
      const pick = random(seed);
      let game = createGame({ seed, variant, players: ['a', 'b', 'c'].map((id) => ({ id, name: id.toUpperCase() })) });
      // Play the engine alone first, and draw the screen only around the interesting moves.
      let view: ReturnType<typeof render> | null = null;
      for (let step = 0; step < 1500 && !isGameOver(game).done; step++) {
        const options = game.players.flatMap((player) => getLegalActions(game, player.id));
        const preferred = options.filter((option) => option.action.type !== 'pass_turn' && option.action.type !== 'move_wild');
        const pool = preferred.length && pick() < 0.9 ? preferred : options;
        const choice = pool[Math.floor(pick() * pool.length)];
        const next = applyAction(game, choice.action).state;
        const cardId = 'cardId' in choice.action ? String(choice.action.cardId) : '';
        const name = next.drawPile.length > game.drawPile.length + 2 ? 'reshuffle'
          : wanted.find((key) => cardId.startsWith(key) || choice.action.type.startsWith(key));
        game = next;
        if (!name || seen.has(name)) continue;
        seen.add(name);
        // Follow the move until it has resolved, from the first player's seat.
        for (let after = 0; after < 8 && !isGameOver(game).done; after++) {
          const prompt = getNextPrompt(game);
          const screen = <GameTableScreen {...makeBaseTableProps(game)} prompt={prompt} revealedPlayerId="a" viewerId="a" />;
          if (view) view.rerender(screen); else view = render(screen);
          rendered++;
          for (const rival of game.players.slice(1)) {
            for (const hidden of rival.hand) {
              expect(view.container.querySelector(`[data-flip-id="${hidden}"]`), `${name}: ${hidden}`).toBeNull();
            }
          }
          const moves = game.players.flatMap((player) => getLegalActions(game, player.id));
          if (!moves.length) break;
          game = applyAction(game, moves[Math.floor(pick() * moves.length)].action).state;
        }
      }
      view?.unmount();
    }
    expect([...seen].sort()).toEqual([...wanted].sort());
    expect(rendered).toBeGreaterThan(wanted.length);
  }, 120_000);
});
