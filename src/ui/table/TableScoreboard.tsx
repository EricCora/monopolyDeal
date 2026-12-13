import { ChristmasScore } from '../christmas/ChristmasScene';
import type { GameVariant } from '../../cards/catalog';
import type { PlayerState } from '../../engine/types';
import { Icon } from '../components/icons';
import { cssColor } from './boardModel';
import { tableScoreboard } from './tableScoreboardModel';
import './tableScoreboard.css';

export function TableScoreboard({ player, variant, goal, finished, showLanes = true }: {
  player: PlayerState;
  variant: GameVariant;
  goal: number;
  finished: boolean;
  showLanes?: boolean;
}) {
  const score = tableScoreboard(player, variant, goal, finished);
  const spoken = [
    `${score.complete} of ${score.goal} sets complete`,
    `Bank ${score.bank} dollars`,
    ...(score.nearWin ? ['One set from winning'] : []),
    ...(showLanes ? score.lanes.map((lane) => `${lane.label}, ${lane.complete ? 'complete' : lane.needsMatch ? 'needs a matching property' : `${lane.count} of ${lane.required} properties`}`) : []),
  ].join('. ');
  return (
    <span className="table-scoreboard" data-scoreboard={player.id} data-near-win={score.nearWin || undefined}>
      <span className="sr-only">{spoken}</span>
      <span className="table-scoreboard-totals" aria-hidden="true">
        <span className="table-scoreboard-sets" title={`${score.complete} of ${score.goal} sets`}>
          {!showLanes && <ChristmasScore count={score.complete} goal={score.goal} size={Math.min(14, 42 / score.goal)} />}
          <Icon name={score.complete > 0 ? 'star' : 'starOutline'} /> {score.complete}/{score.goal}
        </span>
        <span className="table-scoreboard-bank" title={`Bank $${score.bank}`}>Bank <b>${score.bank}</b></span>
        {score.nearWin ? <span className="table-scoreboard-threat">1 away</span> : null}
      </span>
      {showLanes && score.lanes.length > 0 ? (
        <span className="table-scoreboard-lanes" aria-hidden="true">
          {score.lanes.slice(0, 2).map((lane) => (
            <span key={lane.id} data-complete={lane.complete || undefined} title={`${lane.label}: ${lane.needsMatch ? "needs a matching property" : `${lane.count}/${lane.required}`}`}>
              <i style={{ backgroundColor: cssColor(lane.color) }} />
              {lane.shortLabel} {lane.needsMatch ? '+1' : `${lane.count}/${lane.required}${lane.complete ? ' ✓' : ''}`}
            </span>
          ))}
          {score.lanes.length > 2 ? <span>+{score.lanes.length - 2}</span> : null}
        </span>
      ) : null}
    </span>
  );
}
