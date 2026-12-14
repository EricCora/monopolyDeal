import { applyAction, shuffle, type Action, type GameEvent, type GameState } from '../engine';
import { stream } from './random';

/**
 * The reducer uses the public event count for discard recycling. Keep it exact,
 * without cloning an ever-growing log into every continuation. The only history
 * the heuristic reads is this turn's Wild count. Never carry any event text.
 */
const neutral: GameEvent = { type: '', message: '', timestamp: 0 };
const moved: GameEvent = { type: 'wild_move', message: '', timestamp: 0 };

export function advance(state: GameState, action: Action, eventCount: number, forecastWorld?: number, refill = 0) {
  const mayRecycle = forecastWorld === undefined && state.drawPile.length < 7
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
  const fromRefill = drawn - state.drawPile.length;
  if (forecastWorld !== undefined && fromRefill > 0) {
    // Real replays use the reducer's deterministic seed. A player at review
    // time cannot anticipate it. The only pure draw effects append to the
    // acting player's hand; both the previous pile and existing cards stay
    // fixed. Re-permute just the new refill, including a just-spent Pass Go.
    // Canonical order removes the seed entirely. Pair kth refills across lines.
    const recipient = result.state.players.find(player => player.id === action.playerId);
    if (!recipient || fromRefill > recipient.hand.length) return;
    const pool = [...result.state.drawPile, ...recipient.hand.slice(-fromRefill)].sort();
    const sampled = shuffle(pool, stream(forecastWorld ^ 0x4c35fa17, refill));
    result.state.drawPile = sampled.slice(0, -fromRefill);
    recipient.hand = [...recipient.hand.slice(0, -fromRefill), ...sampled.slice(-fromRefill).reverse()];
  }
  result.state.history = Array<GameEvent>(wilds).fill(moved);
  result.state.updatedAt = 0;
  return { state: result.state, eventCount: eventCount + result.events.length, drawn };
}
