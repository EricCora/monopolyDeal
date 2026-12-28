/** CSS `bottom` that sits a message just above the hand, or undefined without a hand. */
export function noticeBottom(hand: { top: number } | null | undefined, viewportHeight: number): number | undefined {
  return hand ? Math.round(viewportHeight - hand.top) + 6 : undefined;
}
