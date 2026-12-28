import { render } from '@testing-library/react';
import type { ComponentType, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGame, type GameState, type PlayerState } from '../engine';
import { CardFlights } from '../ui/components/CardFlights';
import { cardPlaces } from '../ui/table/cardPlaces';
import { ClubOpponent, ClubSeat } from '../ui/table/ClubSeat';

/** A deed, bank or chip is much wider than a card; its marker covers all of it. */
const CONTAINER = 260;
let calls: { element: HTMLElement; frames: Keyframe[] }[] = [];

beforeEach(() => {
  calls = [];
  // Positions follow document order, so anything inserted shifts what comes after it.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const all = Array.from(document.querySelectorAll('[data-flip-id], [data-flip-origin]'));
    const x = Math.max(0, all.indexOf(this)) * 50;
    const width = this.classList.contains('flip-mark') ? CONTAINER : 80;
    return { x, y: 0, left: x, top: 0, width, height: 112, right: x + width, bottom: 112, toJSON: () => ({}) } as DOMRect;
  });
  HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[]) {
    calls.push({ element: this, frames });
    return { onfinish: null, oncancel: null, cancel() {} } as unknown as Animation;
  } as never;
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (HTMLElement.prototype as { animate?: unknown }).animate;
});

const Flights = CardFlights as unknown as ComponentType<{ flightKey: number; enabled: boolean; places: Record<string, string>; children: ReactNode }>;
const noop = () => {};

function seat(player: PlayerState, me: boolean) {
  return <ClubSeat player={player} me={me} goal={3} onBank={noop} onOpen={noop} onLane={noop} laneClass={() => ''} />;
}

/** The club board as the table lays it out: rival chips, then an inspected rival or you. */
function Board({ game, step, focused }: { game: GameState; step: number; focused?: number }) {
  const [me, ...rivals] = game.players;
  return (
    <Flights flightKey={step} enabled places={cardPlaces(game)}>
      {rivals.map((player) => <ClubOpponent key={player.id} player={player} goal={3} active={false} selected={false} onOpen={noop} />)}
      {focused === undefined ? seat(me, true) : seat(game.players[focused], false)}
    </Flights>
  );
}

function table(): GameState {
  const game = createGame({ seed: 13, players: ['a', 'b', 'c'].map((id) => ({ id, name: id.toUpperCase() })) });
  game.players[0].bank = ['money_5#1', 'money_1#1'];
  game.players[1].bank = ['money_2#1'];
  (['brown', 'green', 'red', 'orange', 'pink'] as const).forEach((color) => {
    game.players[0].properties[color] = [{ cardId: `${color}_1#1`, assignedColor: color }];
  });
  return game;
}

const change = (game: GameState, edit: (next: GameState) => void) => {
  const next = structuredClone(game);
  edit(next);
  return next;
};

const scales = () => calls.map(({ element, frames }) => ({
  width: Number.parseFloat(element.style.getPropertyValue('--card-w')),
  from: Number(/scale\(([\d.]+)\)/.exec(String(frames[0].transform))?.[1]),
}));

describe('card travel on the real club seats', () => {
  it('pays a rival with a card-sized copy, not one as wide as their chip', () => {
    const game = table();
    const view = render(<Board game={game} step={1} />);
    view.rerender(<Board game={change(game, (next) => {
      next.players[1].bank.push(next.players[0].bank.shift()!);
    })} step={2} />);
    expect(calls).toHaveLength(1);
    expect(scales()[0].width).toBeLessThanOrEqual(44);
    expect(scales()[0].width * scales()[0].from).toBeLessThanOrEqual(44);
  });

  it('moves only the new card when a sixth color re-flows your sets', () => {
    const game = table();
    const view = render(<Board game={game} step={1} />);
    view.rerender(<Board game={change(game, (next) => {
      next.players[0].properties.yellow = [{ cardId: 'yellow_1#1', assignedColor: 'yellow' }];
    })} step={2} />);
    expect(calls).toHaveLength(1);
  });

  it('sends nothing flying when an inspected rival closes on the next move', () => {
    const game = table();
    const view = render(<Board game={game} step={1} focused={1} />);
    view.rerender(<Board game={change(game, (next) => { next.turn.playsUsed += 1; })} step={2} />);
    expect(calls).toHaveLength(0);
  });

  it('still flies a card that changes set on the same seat', () => {
    const game = table();
    const view = render(<Board game={game} step={1} />);
    view.rerender(<Board game={change(game, (next) => {
      next.players[0].properties.utility = next.players[0].properties.brown;
      delete (next.players[0].properties as Record<string, unknown>).brown;
      next.players[0].properties.brown = [];
    })} step={2} />);
    expect(calls).toHaveLength(1);
  });
});
