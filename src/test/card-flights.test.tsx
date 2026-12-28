import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGame } from '../engine';
import { CardFlights } from '../ui/components/CardFlights';
import { ClubOpponent, ClubSeat } from '../ui/table/ClubSeat';

type Call = { element: HTMLElement; frames: Keyframe[]; options: KeyframeAnimationOptions; cancelled: boolean };
let calls: Call[] = [];

beforeEach(() => {
  calls = [];
  // Each test element carries its own position.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const source = this.closest<HTMLElement>('[data-x]');
    const x = Number(source?.dataset.x ?? 0), width = Number(source?.dataset.w ?? 40);
    return { x, y: 0, left: x, top: 0, width, height: width * 1.4, right: x + width, bottom: width * 1.4, toJSON: () => ({}) } as DOMRect;
  });
  HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions) {
    const call: Call = { element: this, frames, options, cancelled: false };
    calls.push(call);
    const animation = { onfinish: null as null | (() => void), oncancel: null as null | (() => void), cancel() { call.cancelled = true; this.oncancel?.(); } };
    return animation as unknown as Animation;
  } as never;
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (HTMLElement.prototype as { animate?: unknown }).animate;
});

const face = (id: string, x: number) => <div key={id} data-flip-id={id} data-x={x}><div className="card-view">{id}</div></div>;
const mark = (id: string, x: number) => <i key={id} data-flip-id={id} data-x={x} />;

function board(step: number, mine: React.ReactNode, theirs: React.ReactNode, props: { crossFade?: boolean } = {}) {
  return (
    <CardFlights flightKey={step} enabled duration={300} {...props}>
      <div data-flip-origin="me">{mine}</div>
      <div data-flip-origin="them">{theirs}</div>
    </CardFlights>
  );
}

describe('card travel', () => {
  it('flies a card from the hand to a destination that draws no card of its own', () => {
    const view = render(board(1, face('c1', 300), null));
    view.rerender(board(2, mark('c1', 20), null));
    expect(calls).toHaveLength(1);
    expect(calls[0].options.duration).toBe(300);
    expect(String(calls[0].frames[0].transform)).toContain('translate(280px');
    expect(calls[0].element.textContent).toBe('c1');
  });

  it('staggers cards that change owner by 80 ms', () => {
    const view = render(board(1, null, <>{mark('a', 400)}{mark('b', 400)}{mark('c', 400)}</>));
    view.rerender(board(2, <>{face('a', 20)}{face('b', 20)}{face('c', 20)}</>, null));
    expect(calls.map((call) => call.options.delay ?? 0).sort((l, r) => Number(l) - Number(r))).toEqual([0, 80, 160]);
  });

  it('only cross-fades in place for 150 ms under reduced motion', () => {
    const view = render(board(1, face('c1', 300), null, { crossFade: true }));
    view.rerender(board(2, face('c1', 20), null, { crossFade: true }));
    expect(calls).toHaveLength(1);
    expect(calls[0].options.duration).toBe(150);
    expect(calls[0].frames.every((frame) => frame.transform === undefined)).toBe(true);
  });

  it('never leaves a second copy when the card moves again mid-flight', () => {
    const view = render(board(1, face('c1', 300), null));
    view.rerender(board(2, face('c1', 20), null));
    view.rerender(board(3, face('c1', 300), null));
    expect(calls[0].cancelled).toBe(true);
    expect(view.container.querySelectorAll('.card-flight-layer .card-view')).toHaveLength(1);
    expect(view.container.querySelector<HTMLElement>('[data-flip-id="c1"]')!.style.visibility).toBe('hidden');
  });

  it('gives the table bank and rival seats somewhere to land', () => {
    const [player] = createGame({ seed: 13, players: [{ id: 'a', name: 'Jordan' }, { id: 'b', name: 'Eric' }] }).players;
    player.bank = ['money_5#b'];
    player.properties.brown = [{ cardId: 'brown_1#1', assignedColor: 'brown' }];
    const seat = render(<ClubSeat player={player} me goal={3} onBank={vi.fn()} onOpen={vi.fn()} onLane={vi.fn()} laneClass={() => ''} />);
    expect(seat.container.querySelector('.club-bank [data-flip-id="money_5#b"]')).not.toBeNull();
    const rival = render(<ClubOpponent player={player} goal={3} active selected={false} onOpen={vi.fn()} />);
    expect(rival.container.querySelector('[data-flip-origin="a"] [data-flip-id="money_5#b"]')).not.toBeNull();
    expect(rival.container.querySelector('[data-flip-id="brown_1#1"]')).not.toBeNull();
  });
});
