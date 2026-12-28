/** What the turn still needs. Mirrors `TurnCopy` in DealStats. */
export interface TurnNeeds {
  playsLeft: number;
  /** Cards that have to go before the turn can end. */
  toDiscard: number;
  /** End Turn was already pressed, so the last discard ends the turn. */
  endingTurn: boolean;
}

/** The action column's headline, or null when the usual one still applies. */
export function dockHeadline({ playsLeft, toDiscard, endingTurn }: TurnNeeds): string | null {
  if (toDiscard > 0) return endingTurn ? `Discard ${toDiscard} more` : `Discard ${toDiscard}`;
  return playsLeft <= 0 ? 'No plays left' : null;
}

export function headerDiscardText({ toDiscard, endingTurn }: Omit<TurnNeeds, 'playsLeft'>, compact: boolean): string {
  if (compact) return endingTurn ? `Discard ${toDiscard} to end turn` : `Discard ${toDiscard}, then End Turn`;
  const cards = `Discard ${toDiscard} card${toDiscard === 1 ? '' : 's'}`;
  return endingTurn ? `${cards} to end your turn.` : `${cards}, then end your turn.`;
}
