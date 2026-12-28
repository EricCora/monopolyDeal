import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HandFan } from '../ui/components/HandFan';
import { noticeBottom } from '../ui/table/noticePlacement';

function tapBlocked(reducedMotion: boolean) {
  const onBlockedCard = vi.fn();
  render(<HandFan cards={['money_1#a']} playableCardIds={new Set()} selectedCardId={null} onCardClick={vi.fn()} onBlockedCard={onBlockedCard} interactive reducedMotion={reducedMotion} />);
  const hand = screen.getByLabelText(/player hand/i);
  const touch = { pointerId: 1, pointerType: 'touch', clientX: 200, clientY: 100, button: 0 };
  act(() => { fireEvent.pointerDown(hand, touch); });
  act(() => { fireEvent.pointerUp(hand, touch); });
  expect(onBlockedCard).toHaveBeenCalledWith('money_1#a');
  return hand.querySelector('.hand-fan-card-inner')!;
}

describe('a card that cannot be played', () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({
      x: 0, y: 0, top: 0, left: 0, right: 400, bottom: 160, width: 400, height: 160, toJSON: () => ({}),
    }) as DOMRect);
  });
  afterEach(() => vi.restoreAllMocks());

  it('shakes', () => {
    expect(tapBlocked(false).classList.contains('is-shaking')).toBe(true);
  });

  it('is outlined instead of shaken under reduced effects', () => {
    const card = tapBlocked(true);
    expect(card.classList.contains('is-shaking')).toBe(false);
    expect(card.classList.contains('is-blocked')).toBe(true);
  });

  it('puts its message just above the hand', () => {
    expect(noticeBottom({ top: 246 }, 390)).toBe(150);
    expect(noticeBottom(null, 390)).toBeUndefined();
  });
});
