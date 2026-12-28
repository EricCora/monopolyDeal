import { ChristmasScene } from '../christmas/ChristmasScene';
import { getCardDisplayName } from '../../cards/catalog';
import { colorLabel } from '../../engine/core';
import type { HomePanelModel, HomeSeat, HomeTable } from '../../stats/homePanel';
import { CardView } from '../components/CardView';
import { Icon } from '../components/icons';

/** The felt panel at the top of home. Mirrors `HomePanelView` in the iOS app. */
export function HomePanel({ panel, onPlayDaily, onOpenStats, singleDailyEntry = false, triedToday = false }: {
  panel: HomePanelModel;
  onPlayDaily: () => void;
  onOpenStats: () => void;
  singleDailyEntry?: boolean;
  triedToday?: boolean;
}) {
  if (panel.kind === 'table') return <LiveTable table={panel.table} />;

  if (panel.kind === 'deal') {
    const names = panel.hand.map((id) => getCardDisplayName(id)).join(', ');
    return (
      <section className="home-felt is-deal" aria-label="Today's deal">
        <ChristmasScene surface="deal" />
        <Eyebrow title="Today's deal" detail={dayText(panel.day)} />
        <p className="home-felt-title">Your opening hand</p>
        <div className="home-dealt" role="img" aria-label={names}>
          {panel.hand.map((id, index) => {
            const from = index - (panel.hand.length - 1) / 2;
            return (
              <span key={id} style={{ ['--from' as string]: from, ['--delay' as string]: `${index * 110}ms` }}>
                <CardView cardId={id} width={80} decorative />
              </span>
            );
          })}
        </div>
        <div className="home-felt-foot">
          <span>{triedToday ? 'Tried today · win' : 'Win'} within {panel.targetTurns} turns</span>
          <button type="button" onClick={onPlayDaily} aria-label={singleDailyEntry ? `Play this hand: Daily Challenge. ${triedToday ? 'Tried today. ' : ''}Win within ${panel.targetTurns} turns.` : undefined}>Play this hand <Icon name="chevron" /></button>
        </div>
      </section>
    );
  }

  const { recap } = panel;
  return (
    <section className="home-felt is-recap" aria-label="Last game">
      <Eyebrow title="Last game" detail={recap.meta} />
      <div className="home-winner">
        <span className="home-cup" aria-hidden="true"><Icon name="trophy" /></span>
        <span>
          <strong>{recap.headline}</strong>
          <small>{recap.beat}</small>
        </span>
      </div>
      {recap.sets.length > 0 ? (
        <ul className="home-sets" aria-label="Winning sets">
          {recap.sets.map((color) => (
            <li key={color}><i style={{ background: swatch(color) }} aria-hidden="true" />{colorLabel(color)}</li>
          ))}
        </ul>
      ) : null}
      <div className="home-felt-foot">
        <span>{recap.when}</span>
        <button type="button" onClick={onOpenStats}>See stats <Icon name="chevron" /></button>
      </div>
    </section>
  );
}

function LiveTable({ table }: { table: HomeTable }) {
  return (
    <section className={`home-felt ${table.seats.length > 3 ? 'is-tight' : ''}`} aria-label="Your table">
      <Eyebrow title="Your table" detail={table.headline} />
      <ul className="home-seats">
        {table.seats.map((seat) => (
          <li key={seat.id} className={seat.isTurn ? 'is-turn' : ''} aria-label={seatText(seat, table.setsToWin)} aria-current={seat.isTurn ? 'true' : undefined}>
            <span className="home-seat-who">
              <strong>{seat.name}</strong>
              <small>{handText(seat.handCount)} · ${seat.bank} bank</small>
            </span>
            <span className="home-piles" aria-hidden="true">
              {seat.colors.map((color) => <i key={color} style={{ background: swatch(color) }} />)}
            </span>
            <span className="home-stars" aria-hidden="true">
              {Array.from({ length: table.setsToWin }, (_, index) => <Icon key={index} name={index < seat.completeSets ? 'star' : 'starOutline'} />)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Eyebrow({ title, detail }: { title: string; detail: string }) {
  return (
    <header className="home-eyebrow">
      <h2>{title}</h2>
      <span>{detail}</span>
    </header>
  );
}

const swatch = (color: string) => `var(--card-color-${color.replace('_', '-')})`;
const handText = (count: number) => `${count} ${count === 1 ? 'card' : 'cards'}`;

function seatText(seat: HomeSeat, setsToWin: number): string {
  const colors = seat.colors.length > 0 ? `, properties in ${seat.colors.map(colorLabel).join(', ')}` : '';
  return `${seat.name}: ${handText(seat.handCount)}, $${seat.bank} bank${colors}, ${seat.completeSets} of ${setsToWin} sets`;
}

/** "2026-12-03" as "Thu, Dec 3". */
function dayText(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}
