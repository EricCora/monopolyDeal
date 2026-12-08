import { formatPropertyColor, getCardDefinition, getSetSize, type GameVariant, type PropertyColor } from '../../cards/catalog';
import { countCompleteSets } from '../../engine/core';
import type { PlayerState } from '../../engine/types';
import { bankTotal, boardLanes } from './boardModel';

const shortLabels: Record<PropertyColor, string> = {
  brown: 'Br', light_blue: 'LB', pink: 'Pk', orange: 'Or', red: 'Rd',
  yellow: 'Ye', green: 'Gr', dark_blue: 'DB', railroad: 'RR', utility: 'Ut',
};

/** Nothing held in a hand belongs on the public table scoreboard. */
export function tableScoreboard(player: PlayerState, variant: GameVariant, goal: number, finished: boolean) {
  const complete = countCompleteSets(player, variant);
  const lanes = boardLanes(player, variant).map((lane) => {
    const count = lane.entries.filter(({ cardId }) => {
      const kind = getCardDefinition(cardId, variant).kind;
      return kind === 'property' || kind === 'wild';
    }).length;
    return {
      id: lane.id,
      color: lane.color,
      label: formatPropertyColor(lane.color),
      shortLabel: shortLabels[lane.color],
      count,
      required: getSetSize(lane.color),
      complete: lane.isComplete,
      needsMatch: !lane.isComplete && count >= getSetSize(lane.color),
    };
  });
  const established = new Set(lanes.filter((lane) => lane.complete).map((lane) => lane.color));
  // A nearly finished *new color* is more significant than a second pile of a color already counted.
  lanes.sort((a, b) =>
    Number(established.has(a.color)) - Number(established.has(b.color))
    || (a.complete ? 0 : Math.max(1, a.required - a.count)) - (b.complete ? 0 : Math.max(1, b.required - b.count)),
  );
  return { complete, goal, bank: bankTotal(player, variant), lanes, nearWin: !finished && complete === goal - 1 };
}
