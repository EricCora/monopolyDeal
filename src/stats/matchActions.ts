import type { Action, GameEvent, GameState } from '../engine';

export function sumActionCounts(counts: Record<string, number> | undefined): number {
  return Object.values(counts ?? {}).reduce((sum, count) => sum + count, 0);
}

/** One accepted move per seat. Call only from real app/server action entry points:
 * the rules engine, simulator bots and replay stay independent of progression. */
export function recordMatchAction(
  state: GameState, action: Action, events: GameEvent[], automated = false,
): void {
  const player = state.players.find((p) => p.id === action.playerId);
  if (!player) return;
  const byPlayer = state.statsActions ??= {};
  const counts = byPlayer[player.id] ??= { manual: {}, automated: {} };
  const moves = automated || player.controller === 'bot' ? counts.automated : counts.manual;
  moves[action.type] = (moves[action.type] ?? 0) + 1;
  if (action.type === 'pay_request') {
    const count = new Set(action.cards).size;
    for (const event of events) {
      if (event.type !== 'pay') continue;
      event.paymentAssetCount = count;
      event.paymentCardIds = [...new Set(action.cards)];
    }
  }
  if (automated && player.controller !== 'bot') {
    for (const event of events) event.automatedForPlayerId = player.id;
  }
}
