import { getCardCatalog, type GameVariant, type PropertyColor } from '../../cards/catalog';
import { countCompleteSets, gameVariant, PROPERTY_COLORS, propertySets, ruleset } from '../../engine/core';
import type { GameState } from '../../engine/types';

export const FINAL_PLAY_PATH = '/final-play';
export interface FinalPlay {
  version: 1;
  variant: GameVariant;
  winner: string;
  rival: string;
  color: PropertyColor;
  cards: string[];
  counters: number;
  winningSets: number;
  match?: number;
}

export function getFinalPlay(game: GameState, online = false): FinalPlay | null {
  const transfer = game.history.at(-1)?.details;
  if (game.turn.phase !== 'finished' || transfer?.kind !== 'property_steal'
    || transfer.mode !== 'deal_breaker' || transfer.sourcePlayerId !== game.winnerId) return null;

  const winner = game.players.find(({ id }) => id === transfer.sourcePlayerId);
  const rival = game.players.find(({ id }) => id === transfer.targetPlayerId);
  if (!winner || !rival) return null;
  const variant = gameVariant(game);
  const winningSets = countCompleteSets(winner, variant);
  if (winningSets < ruleset(game).winCompleteSets) return null;
  const color = PROPERTY_COLORS.find((candidate) => propertySets(winner, candidate, variant)
    .some(({ entries }) => transfer.cardIds.every((id) => entries.some(({ cardId }) => cardId === id))));
  if (!color || transfer.cardIds.length === 0) return null;

  // A Deal Breaker can only log counter responses between the attempt and transfer.
  let index = game.history.length - 2;
  const resolved = game.history[index]?.type === 'counter'
    && game.history[index]?.message === 'Action resolved after counter chain.';
  if (resolved) index -= 1;
  let counters = 0;
  while (game.history[index]?.type === 'counter') {
    const responder = counters % 2 === 0 ? winner : rival;
    if (game.history[index].message !== `${responder.name} played Just Say No.`) return null;
    counters += 1;
    index -= 1;
  }
  const attempt = game.history[index];
  if (counters % 2 !== 0 || (counters > 0 && !resolved) || attempt?.type !== 'action'
    || attempt.message !== `${winner.name} played Deal Breaker on ${rival.name}.`) return null;

  return {
    version: 1, variant, winner: winner.name, rival: rival.name, color, counters, winningSets,
    cards: transfer.cardIds.map((id) => id.split('#')[0]),
    ...(online ? { match: game.createdAt } : {}),
  };
}

export function finalPlayUrl(replay: FinalPlay, origin: string): string {
  return `${origin}${FINAL_PLAY_PATH}#${encodeURIComponent(JSON.stringify(replay))}`;
}

export function parseFinalPlay(hash: string): FinalPlay | null {
  if (!hash.startsWith('#') || hash.length > 8192) return null;
  try {
    const candidate: unknown = JSON.parse(decodeURIComponent(hash.slice(1)));
    if (!candidate || typeof candidate !== 'object') return null;
    const { version, variant, winner, rival, color, cards, counters, winningSets, match } = candidate as FinalPlay;
    if (version !== 1 || (variant !== 'classic' && variant !== 'no_mercy')
      || typeof winner !== 'string' || typeof rival !== 'string'
      || winner.length > 120 || rival.length > 120 || !PROPERTY_COLORS.includes(color)
      || !Number.isInteger(counters) || counters < 0 || counters > 8 || counters % 2 !== 0
      || !Number.isInteger(winningSets) || winningSets < 1 || winningSets > PROPERTY_COLORS.length
      || !Array.isArray(cards) || cards.length < 1 || cards.length > 24) return null;
    const catalog = getCardCatalog(variant);
    if (!cards.every((id) => typeof id === 'string' && catalog.byId.has(id))) return null;
    if (match !== undefined && (!Number.isSafeInteger(match) || match < 1)) return null;
    return {
      version, variant, winner, rival, color, cards, counters, winningSets,
      ...(match === undefined ? {} : { match }),
    };
  } catch {
    return null;
  }
}
