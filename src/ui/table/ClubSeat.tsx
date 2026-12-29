import { cardCount } from './wording';
import { ChristmasScore } from '../christmas/ChristmasScene';
import { useEffect, useRef, type CSSProperties } from 'react';
import { tableScoreboard } from './tableScoreboardModel';
import { getCardDefinition, formatPropertyColor, getSetSize } from '../../cards/catalog';
import { getRentAmount, getSetCompletionCount, type PlayerState } from '../../engine';
import { CardView } from '../components/CardView';
import { boardLanes, bankTotal, cssColor, type BoardLane } from './boardModel';

/** Where a card sits when the table only shows its total or its set. It keeps the
 * card's face so a flight can start or land there. */
function FlipMark({ cardId }: { cardId: string }) {
  return <span className="flip-mark" aria-hidden="true" data-flip-id={cardId}><CardView cardId={cardId} width={44} decorative /></span>;
}

interface Props {
  player: PlayerState;
  me: boolean;
  goal: number;
  status?: string;
  onOpen: () => void;
  onBank: () => void;
  onLane: (lane: BoardLane) => void;
  laneClass: (color: BoardLane['color']) => string;
}

/** The face of each deed is its actual, standalone earning power, not the
 * highest rent from another lane of the same color. Tap to see its full stack. */
export function ClubSeat({ player, me, goal, status, onOpen, onBank, onLane, laneClass }: Props) {
  const complete = getSetCompletionCount(player, 'classic');
  const lanes = boardLanes(player, 'classic');
  lanes.sort((a, b) => Number(b.isComplete) - Number(a.isComplete));
  const rail = useRef<HTMLDivElement>(null);
  // iOS hides the scroll bar until a gesture starts. Expose the direction(s)
  // in which the rail has more cards, without shrinking individual targets.
  useEffect(() => {
    const node = rail.current;
    if (!node) return;
    const update = () => {
      node.toggleAttribute('data-before', node.scrollLeft > 2);
      node.toggleAttribute('data-after', node.scrollWidth - node.clientWidth - node.scrollLeft > 2);
    };
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(node);
    node.addEventListener('scroll', update, { passive: true });
    update();
    return () => {
      node.removeEventListener('scroll', update);
      observer?.disconnect();
    };
  }, [lanes.length]);
  // Six or more of your own colors wrap onto a second row, where the screen has room.
  const twoRows = me && lanes.length >= 6;
  return (
    <div className={`club-seat ${me ? 'mine' : ''}${twoRows ? ' two-rows' : ''}`} data-flip-origin={player.id}>
      <button type="button" onClick={onOpen} className="club-identity" aria-label={me ? 'Your bank and cards' : `Show ${player.name}'s whole board`}>
        <i aria-hidden="true">{player.name.slice(0, 1).toUpperCase()}</i>
        <span><strong>{me ? 'You' : player.name}
            {me && <ChristmasScore count={complete} goal={goal} size={Math.min(16, 48 / goal)} />}
          </strong>
          <small><span className="club-count">{complete}/{goal} sets ·</span> <span className="club-count">{player.hand.length} {player.hand.length === 1 ? 'card' : 'cards'}</span></small>
          {status && <small>{status}</small>}
        </span>
      </button>
      <button type="button" className="club-bank" onClick={onBank} aria-label={`${player.name} bank $${bankTotal(player, 'classic')}`}>
        Bank<b>${bankTotal(player, 'classic')}</b>
        {player.bank.map(id => <FlipMark key={id} cardId={id} />)}
      </button>
      <div className="club-deeds" ref={rail} style={twoRows ? { '--deed-columns': Math.ceil(lanes.length / 2) } as CSSProperties : undefined}>
        {lanes.length === 0 && <span className="club-empty">{me ? 'Play a property to start a set' : 'No properties yet'}</span>}
        {lanes.map(lane => {
          const count = lane.entries.filter(entry => ['property', 'wild'].includes(getCardDefinition(entry.cardId).kind)).length;
          const rent = getRentAmount({ ...player, properties: { ...player.properties, [lane.color]: lane.entries } }, lane.color);
          const size = getSetSize(lane.color);
          const label = formatPropertyColor(lane.color);
          const dark = ['light_blue', 'utility', 'orange', 'yellow'].includes(lane.color);
          const needsMatch = !lane.isComplete && count >= size;
          const tail = lane.isComplete ? 'Complete' : needsMatch ? 'needs a match (+1)' : `${count}/${size}`;
          const badge = lane.isComplete ? '✓' : needsMatch ? '+1' : tail;
          return <button key={lane.id} type="button" onClick={() => onLane(lane)}
            className={`club-deed ${laneClass(lane.color)}`}
            style={{ '--suit': cssColor(lane.color), '--type': dark ? '#192d21' : 'white' } as CSSProperties}
            aria-label={`${player.name}, ${label} · ${tail}, rent $${rent}`}>
            <span>{label}</span><b>${rent}<small>{badge}</small></b>
            {lane.entries.map(entry => <FlipMark key={entry.cardId} cardId={entry.cardId} />)}
          </button>;
        })}
      </div>
    </div>
  );
}

/** Collate by completion only on the compact strip. A tap opens the full, scrollable
 * deeds row without ever making the hand, active player, or dock disappear. */
export function ClubOpponent({ player, goal, active, selected, status, onOpen }:
  Pick<Props, 'player' | 'goal' | 'status' | 'onOpen'> & { active: boolean; selected: boolean }) {
  const { complete, bank, lanes, nearWin } = tableScoreboard(player, 'classic', goal, false);
  return <button type="button" className="club-rival" data-flip-origin={player.id} data-near-win={nearWin || undefined} aria-pressed={selected} onClick={onOpen}
    aria-current={active ? 'true' : undefined}
    aria-label={`Inspect ${player.name}, ${complete} of ${goal} sets${nearWin ? ', one set from winning' : ''}, bank $${bank}, ${cardCount(player.hand.length)}${status ? ', ' + status : ''}`}>
    <span><strong>{active ? '▶ ' : ''}{player.name}</strong><b>${bank}</b></span>
    <small>{status ?? `${complete}/${goal} sets · ${cardCount(player.hand.length)}`}{nearWin ? <em className="table-scoreboard-threat"> 1 away</em> : null}</small>
    <span className="club-suits">
      {lanes.length === 0 ? <em>No deeds</em> : null}
      {lanes.slice(0, lanes.length > 7 ? 6 : 7).map(lane => {
        const progress = lane.complete ? '✓' : lane.needsMatch ? '+1' : `${lane.count}/${lane.required}`;
        return <span key={lane.id} data-complete={lane.complete} title={`${lane.label} · ${progress}`}
          style={{ '--suit': cssColor(lane.color) } as CSSProperties}>{progress}</span>;
      })}
      {lanes.length > 7 && <em>+{lanes.length - 6}</em>}
    </span>
    {[...player.bank, ...boardLanes(player, 'classic').flatMap(lane => lane.entries.map(entry => entry.cardId))].map(id => <FlipMark key={id} cardId={id} />)}
  </button>;
}
