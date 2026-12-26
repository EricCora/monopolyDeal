import type { Action } from './types';

/** The move an action stands for, so a submitted action can be matched against the legal ones. */
export function normalizeActionForComparison(action: Action): Action {
  // A god mode pick names cards for the engine to check; it isn't part of which move this is.
  if ((action.type === 'draw_cards' || action.type === 'play_action') && action.pick !== undefined) {
    const { pick: _pick, ...rest } = action;
    void _pick;
    return rest;
  }
  if (action.type !== 'pay_request') return action;
  return {
    ...action,
    cards: [...action.cards].sort((left, right) => left.localeCompare(right)),
  };
}
