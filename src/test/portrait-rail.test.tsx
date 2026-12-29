import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { HandFan } from '../ui/components/HandFan';

it('gives seven portrait cards separate hit areas and never plays during horizontal scrolling', () => {
  const cards = Array.from({ length: 7 }, (_, i) => 'money_1#' + i);
  const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 375, 150));
  try {
    const play = vi.fn();
    render(<HandFan cards={cards} playableCardIds={new Set(cards)} selectedCardId={null}
      interactive onCardClick={play} onInspectCard={() => undefined} />);
    const hand = screen.getByLabelText('Player hand');
    const width = parseFloat(hand.style.getPropertyValue('--hand-card-w'));
    const positions = Array.from(hand.querySelectorAll<HTMLElement>('.hand-fan-card'),
      el => Number(el.style.transform.match(/translateX\(([-.\d]+)px/)?.[1]));
    expect(positions).toHaveLength(7);
    for (let i = 1; i < positions.length; i++) expect(positions[i] - positions[i-1]).toBeGreaterThanOrEqual(width);
    const touch = { pointerId: 1, pointerType: 'touch', button: 0, clientY: 60 };
    fireEvent.pointerDown(hand, { ...touch, clientX: 280 });
    fireEvent.pointerMove(hand, { ...touch, clientX: 110 });
    fireEvent.pointerUp(hand, { ...touch, clientX: 110 });
    expect(play).not.toHaveBeenCalled();
  } finally { rect.mockRestore(); }
});

it('brings newly drawn cards into view, but leaves the opening hand at its start', () => {
  const cards = Array.from({ length: 5 }, (_, i) => 'money_1#' + i);
  const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 375, 150));
  const scrollTo = vi.fn();
  const original = HTMLElement.prototype.scrollTo;
  HTMLElement.prototype.scrollTo = scrollTo as typeof original;
  try {
    const hand = (held: string[]) => <HandFan cards={held} playableCardIds={new Set(held)} selectedCardId={null}
      interactive onCardClick={() => undefined} onInspectCard={() => undefined} />;
    const { rerender } = render(hand(cards));
    expect(scrollTo).not.toHaveBeenCalled();
    rerender(hand([...cards, 'money_2#0', 'money_2#1']));
    expect(scrollTo).toHaveBeenCalledTimes(1);
    rerender(hand(cards));
    expect(scrollTo).toHaveBeenCalledTimes(1);
  } finally { rect.mockRestore(); HTMLElement.prototype.scrollTo = original; }
});
