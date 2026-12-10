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
  // Use one visible chip per completed color before showing duplicates or progress.
  const completed = new Set<PropertyColor>();
  const firstFinished = new Set<string>();
  for (const lane of lanes) {
    if (lane.complete && !completed.has(lane.color)) {
      completed.add(lane.color);
      firstFinished.add(lane.id);
    }
  }
  const priority = (lane: typeof lanes[number]) => firstFinished.has(lane.id) ? 0 : lane.complete ? 1 : completed.has(lane.color) ? 3 : 2;
  lanes.sort((a, b) => priority(a) - priority(b) || (a.required - a.count) - (b.required - b.count));
  return { complete, goal, bank: bankTotal(player, variant), lanes, nearWin: !finished && complete === goal - 1 };
}
