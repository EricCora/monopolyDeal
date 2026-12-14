import { getCardDefinition } from '../cards/catalog';
import { rankHeuristicActions } from '../ai/heuristic';
import {
  countCompleteSets, getPlayer, getSuggestedPaymentCards, ruleset,
  type Action, type GameState, type LegalAction,
} from '../engine';
import { legalChoices, requiredPayment } from './choices';

export type Policy = 'standard' | 'pressure';

/**
 * Use the existing board-aware heuristic as the Easy baseline. Hard is a
 * tactical proxy, never the game's perfect-information Monte Carlo player.
 * The second model puts extra weight on set development and leader denial.
 */
export function rankVisible(view: GameState, actor: string, choices: LegalAction[], policy: Policy) {
  const ranked = rankHeuristicActions(view, actor, choices);
  const hard = getPlayer(view, actor)?.botDifficulty === 'hard';
  if (policy === 'standard' && !hard) return ranked;
  const goal = ruleset(view).winCompleteSets;
  const threats = new Set(view.players.filter(p => p.id !== actor
    && countCompleteSets(p, view.variant) >= goal - 1).map(p => p.id));
  const weight = policy === 'pressure' ? 1 : 0.6;
  for (const entry of ranked) {
    const action = entry.action;
    if (action.type === 'play_action') {
      if (action.targetPlayerId && threats.has(action.targetPlayerId)) entry.score += 100 * weight;
      const kind = getCardDefinition(action.cardId, view.variant).actionKind;
      if (kind === 'pass_go' && !view.turn.playsUsed && view.drawPile.length >= 2) entry.score += 105 * weight;
    }
    if (action.type === 'play_property') {
      const kind = getCardDefinition(action.cardId, view.variant).kind;
      if (kind === 'wild' || kind === 'property') entry.score += 70 * weight;
    }
    if (action.type === 'counter_response' && action.useJustSayNo && view.pending?.kind === 'counter'
      && threats.has(view.pending.payload.sourcePlayerId)) entry.score += 100 * weight;
  }
  return ranked.sort((left, right) => right.score - left.score);
}

/** No access to the deal or to recorded actions. Noise is shared for matching actor prompts. */
export function chooseVisible(view: GameState, actor: string, policy: Policy, noise: number): Action | undefined {
  if (view.pending?.kind === 'payment' && view.pending.payload.targetPlayerId === actor) {
    const forced = requiredPayment(view);
    if (forced) return forced.action;
    const cards = getSuggestedPaymentCards(view, actor, view.pending.payload.amount);
    return { type: 'pay_request', playerId: actor, cards };
  }
  const legal = legalChoices(view, actor);
  if (legal.length < 2) return legal[0]?.action;
  const ranked = rankVisible(view, actor, legal, policy);
  if (policy === 'pressure' && noise < 0.2 && ranked[0].score - ranked[1].score <= 35
    && ranked[1].action.type !== 'move_wild') return ranked[1].action;
  return ranked[0].action;
}
