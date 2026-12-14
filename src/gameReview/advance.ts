import { applyAction, type Action, type GameEvent, type GameState } from '../engine';

/**
 * The reducer uses the public event count for discard recycling. Keep it exact,
 * without cloning an ever-growing log into every continuation. The only history
 * the heuristic reads is this turn's Wild count. Never carry any event text.
 */
const neutral: GameEvent = { type: '', message: '', timestamp: 0 };
const moved: GameEvent = { type: 'wild_move', message: '', timestamp: 0 };

export function advance(state: GameState, action: Action, eventCount: number) {
  const mayRecycle = state.drawPile.length < 7
    && (action.type === 'draw_cards' || action.type === 'play_action' || action.type === 'resolve_debt_card');
  const input = mayRecycle ? { ...state, history: Array<GameEvent>(eventCount).fill(neutral) } : state;
  const result = applyAction(input, action);
  if (result.error) return;
  let wilds = state.history.length;
  let drawn = 0;
  for (const event of result.events) {
    if (event.type === 'wild_move') wilds++;
    if (event.type === 'draw' || event.type === 'turn_passed' || event.type === 'go_again') wilds = 0;
    if (event.details?.kind === 'draw') drawn += event.details.count;
  }
  result.state.history = Array<GameEvent>(wilds).fill(moved);
  result.state.updatedAt = 0;
  return { state: result.state, eventCount: eventCount + result.events.length, drawn };
}
