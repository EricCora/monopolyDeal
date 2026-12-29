/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { applyAction, createGame, getLegalActions } from '../engine/game';
import { HandFan } from '../ui/components/HandFan';
import { PlayChooser } from '../ui/components/PlayChooser';
import { ClubOpponent, ClubSeat } from '../ui/table/ClubSeat';
import * as promptCopy from '../ui/table/promptCopy';

const gameSwitchCss = readFileSync(resolve(process.cwd(), 'src/ui/gameSwitch.css'), 'utf8');
const tableCss = readFileSync(resolve(process.cwd(), 'src/ui/theme/table.css'), 'utf8');
const cardsCss = readFileSync(resolve(process.cwd(), 'src/ui/theme/components/cards.css'), 'utf8');

describe('mobile gameplay regressions', () => {
  it('keeps the game-switch notice clear of the opponent seats band', () => {
    const switchRule = gameSwitchCss.match(/\.switch-bar\s*\{[^}]*\}/)?.[0] ?? '';
    expect(switchRule).not.toMatch(/top:\s*max\([^,]+,\s*48px\)/);
  });

  it('meets 44px touch targets and highlights selected hand cards and wild badges', () => {
    expect(tableCss).toMatch(/\.table-details-head \.icon-button\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;[^}]*min-height:\s*44px;/);
    expect(tableCss).toMatch(/\.coach-close\s*\{[^}]*min-height:\s*44px;/);
    expect(tableCss).toMatch(/\.hand-fan-card\.is-selected \.hand-fan-card-inner\s*\{[^}]*0 0 0 \d+px var\(--gold\)/);
    expect(cardsCss).toMatch(/\.card-wild-assigned\s*\{[^}]*rgba\(16,\s*34,\s*59/);
  });

  it('keeps concrete action preview text visible even when the Big play badge is hidden', () => {
    render(
      <PlayChooser
        cardId="debt_collector#1"
        cardLabel="Debt Collector"
        confirmRisky
        options={[
          {
            id: 'broke',
            label: 'Play Debt Collector on House Bot',
            requiresConfirmation: true,
            riskLevel: 'medium',
            hideRiskBadge: true,
            previewText: 'They have nothing to pay with ($0).',
            effect: 'Force one player to pay $5.',
          },
        ]}
        onChoose={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(screen.queryByText('Big play')).not.toBeInTheDocument();
    expect(screen.getByText('They have nothing to pay with ($0).')).toBeInTheDocument();
  });

  it('explains Debt Collector outcomes accurately and suppresses Big play at $0', () => {
    const game = createGame({ seed: 21, players: [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'Bo' }] });
    game.turn = { phase: 'action', playsUsed: 0, doubleRentMultiplier: 1, endingTurn: false };
    game.currentPlayerIndex = 0;
    game.players[0].hand = ['debt_collector#1'];
    game.players[1].bank = [];

    const legal = getLegalActions(game, 'p1').find((item) => item.action.type === 'play_action' && item.action.cardId === 'debt_collector#1')!;
    const previewFn = (promptCopy as Record<string, unknown>).actionPreview as
      | ((g: typeof game, l: typeof legal) => { previewText: string; hideRiskBadge: boolean } | null)
      | undefined;

    expect(previewFn).toBeTypeOf('function');
    const broke = previewFn!(game, legal);
    expect(broke).toMatchObject({ hideRiskBadge: true });
    expect(broke?.previewText).toMatch(/\$0|nothing/i);

    game.players[1].bank = ['money_2#1'];
    const partial = previewFn!(game, legal);
    expect(partial?.hideRiskBadge).toBe(false);
    expect(partial?.previewText).toMatch(/\$2/);
    expect(partial?.previewText).toMatch(/\$5/);

    const nm = createGame({ seed: 21, variant: 'no_mercy', players: [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'Bo' }] });
    nm.turn = { phase: 'action', playsUsed: 0, doubleRentMultiplier: 1, endingTurn: false };
    nm.currentPlayerIndex = 0;
    nm.players[0].hand = ['debt_collector#1'];
    nm.players[1].bank = [];
    const nmLegal = getLegalActions(nm, 'p1').find((item) => item.action.type === 'play_action' && item.action.cardId === 'debt_collector#1')!;
    const nmDebt = previewFn!(nm, nmLegal);
    expect(nmDebt?.previewText).toMatch(/debt/i);
    expect(nmDebt?.previewText).toMatch(/\$5/);
  });

  it('writes concrete public handoff text instead of a bare turn number', () => {
    const handoffFn = (promptCopy as Record<string, unknown>).handoffDetail as
      | ((g: ReturnType<typeof createGame>, p: { kind: string; playerId: string; text: string }) => string)
      | undefined;

    expect(handoffFn).toBeTypeOf('function');
    const game = createGame({ seed: 22, players: [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'Bo' }] });
    game.turn = { phase: 'action', playsUsed: 1, doubleRentMultiplier: 1, endingTurn: false };
    game.turnCount = 3;
    expect(handoffFn!(game, { kind: 'main', playerId: 'p1', text: '' })).toMatch(/2 plays left/i);

    game.players[0].hand = ['debt_collector#1'];
    const afterPlay = applyAction(game, { type: 'play_action', playerId: 'p1', cardId: 'debt_collector#1', targetPlayerId: 'p2' }).state;
    expect(handoffFn!(afterPlay, { kind: 'response', playerId: 'p2', text: '' })).toMatch(/Debt Collector/i);

    const accepted = applyAction(afterPlay, { type: 'counter_response', playerId: 'p2', useJustSayNo: false }).state;
    expect(handoffFn!(accepted, { kind: 'payment', playerId: 'p2', text: '' })).toMatch(/\$5/);
  });

  it('labels incomplete wild-only sets as needing a matching property on Club seats and shows 1-away threat', () => {
    const [player] = createGame({ seed: 23, players: [{ id: 'p1', name: 'Jordan' }, { id: 'p2', name: 'Bo' }] }).players;
    player.properties.brown = [
      { cardId: 'wild_all#1', assignedColor: 'brown' },
      { cardId: 'wild_all#2', assignedColor: 'brown' },
    ];
    player.properties.dark_blue = [
      { cardId: 'dark_blue_1#1', assignedColor: 'dark_blue' },
      { cardId: 'dark_blue_1#2', assignedColor: 'dark_blue' },
    ];
    player.properties.utility = [
      { cardId: 'utility_1#1', assignedColor: 'utility' },
      { cardId: 'utility_1#2', assignedColor: 'utility' },
    ];

    const { unmount } = render(
      <ClubSeat player={player} me goal={3} onOpen={vi.fn()} onBank={vi.fn()} onLane={vi.fn()} laneClass={() => ''} />,
    );
    expect(screen.getByRole('button', { name: /Brown.*needs a match|\+1/i })).toBeInTheDocument();
    unmount();

    render(<ClubOpponent player={player} goal={3} active={false} selected={false} onOpen={vi.fn()} />);
    expect(screen.getByTitle('Brown · +1')).toBeInTheDocument();
    expect(screen.getByText('1 away')).toBeInTheDocument();
  });

  it('allows inspecting a hand card on portrait web without playing it', () => {
    const onCardClick = vi.fn();
    const onInspectCard = vi.fn();
    const cards = ['money_1#a', 'money_5#b'];
    const { container } = render(
      <HandFan
        cards={cards}
        playableCardIds={new Set(cards)}
        selectedCardId={null}
        onCardClick={onCardClick}
        onInspectCard={onInspectCard}
        interactive
      />,
    );
    const cardButton = container.querySelector('.hand-fan-card button')!;
    fireEvent.contextMenu(cardButton);
    expect(onInspectCard).toHaveBeenCalledWith('money_1#a');
    expect(onCardClick).not.toHaveBeenCalled();

    fireEvent.keyDown(cardButton, { key: 'i' });
    expect(onInspectCard).toHaveBeenCalledTimes(2);
    expect(onCardClick).not.toHaveBeenCalled();
  });
});
