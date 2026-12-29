import { progress } from '../../stats/progress';
import { useMemo, useState, type ReactNode } from 'react';
import { Icon } from './icons';
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState,
} from '@tanstack/react-table';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  buildStatsDashboardModel,
  type GrowthMetricsV1,
  type LifetimeRowView,
  type LifetimeStatsV1,
  type MatchRecordV1,
  type MatchRowView,
  type StatsFilters,
} from '../../stats';
import {
  getMatchModeDefinition,
  getMultiplayerSessionPresetDefinition,
  MATCH_MODE_DEFINITIONS,
  type MatchMode,
} from '../experience';

interface StatsDashboardProps {
  history: MatchRecordV1[];
  lifetime: LifetimeStatsV1;
  growthMetrics: GrowthMetricsV1;
  /** Shown after the charts, before the tables. */
  extras?: ReactNode;
  /** Games with a saved replay, which can be opened from the history. */
  replayIds?: Set<string>;
  onOpenMatch?: (id: string) => void;
  onBack: () => void;
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.floor(seconds % 60);
  if (minutes < 60) return `${minutes}m ${remainingSeconds}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

function formatPercent(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}

function shortDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function StatsDashboard({ history, lifetime, growthMetrics, extras, replayIds, onOpenMatch, onBack }: StatsDashboardProps) {
  const [lifetimeSorting, setLifetimeSorting] = useState<SortingState>([{ id: 'wins', desc: true }]);
  const [matchSorting, setMatchSorting] = useState<SortingState>([{ id: 'endedAt', desc: true }]);
  const [filters, setFilters] = useState<StatsFilters>({});
  const dashboard = useMemo(
    () => buildStatsDashboardModel(history, lifetime, filters, growthMetrics),
    [filters, growthMetrics, history, lifetime],
  );
  const filterPlayers = useMemo(() => {
    const names = new Set<string>();
    history.forEach((match) => {
      match.players.forEach((name) => names.add(name));
      if (match.winnerName) names.add(match.winnerName);
    });
    Object.keys(lifetime.players).forEach((name) => names.add(name));
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [history, lifetime.players]);
  const filterModes = useMemo(
    () => Object.keys(MATCH_MODE_DEFINITIONS),
    [],
  );

  const lifetimeColumnHelper = createColumnHelper<LifetimeRowView>();
  const matchColumnHelper = createColumnHelper<MatchRowView>();

  const lifetimeColumns = useMemo(
    () => [
      lifetimeColumnHelper.accessor('name', { header: 'Player' }),
      lifetimeColumnHelper.accessor('wins', { header: 'Wins' }),
      lifetimeColumnHelper.accessor('gamesPlayed', { header: 'Games' }),
      lifetimeColumnHelper.accessor('winRate', {
        header: 'Win Rate',
        cell: (info) => formatPercent(info.getValue()),
      }),
      lifetimeColumnHelper.accessor('avgTurns', {
        header: 'Avg Turns',
        cell: (info) => info.getValue().toFixed(1),
      }),
      lifetimeColumnHelper.accessor('avgDurationSec', {
        header: 'Avg Duration',
        cell: (info) => formatDuration(info.getValue()),
      }),
      lifetimeColumnHelper.accessor('totalActions', { header: 'Total Actions' }),
    ],
    [lifetimeColumnHelper],
  );

  const matchColumns = useMemo(
    () => [
      matchColumnHelper.accessor('endedAt', {
        header: 'Ended At',
        cell: (info) => new Date(info.getValue()).toLocaleString(),
      }),
      matchColumnHelper.accessor('winnerName', { header: 'Winner' }),
      matchColumnHelper.accessor('mode', {
        header: 'Mode',
        cell: (info) => getMatchModeDefinition(info.getValue()).badge,
      }),
      matchColumnHelper.accessor('surface', {
        header: 'Surface',
        cell: (info) => info.getValue() === 'multiplayer' ? 'Multiplayer' : 'Local',
      }),
      matchColumnHelper.accessor('presetId', {
        header: 'Preset',
        cell: (info) => {
          const presetId = info.getValue();
          return presetId ? getMultiplayerSessionPresetDefinition(presetId).label : 'N/A';
        },
      }),
      matchColumnHelper.accessor('playersCount', { header: 'Players' }),
      matchColumnHelper.accessor('turnCount', { header: 'Turns' }),
      matchColumnHelper.accessor('durationSec', {
        header: 'Duration',
        cell: (info) => formatDuration(info.getValue()),
      }),
      matchColumnHelper.accessor('totalEvents', { header: 'Total Events' }),
      matchColumnHelper.display({
        id: 'open',
        header: 'Replay',
        cell: ({ row }) => (replayIds?.has(row.original.id) && onOpenMatch ? (
          <button type="button" className="glass-button" onClick={() => onOpenMatch(row.original.id)}>Open</button>
        ) : '—'),
      }),
    ],
    [matchColumnHelper, onOpenMatch, replayIds],
  );

  const lifetimeTable = useReactTable({
    data: dashboard.lifetimeRows,
    columns: lifetimeColumns,
    state: { sorting: lifetimeSorting },
    onSortingChange: setLifetimeSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const matchTable = useReactTable({
    data: dashboard.matchRows,
    columns: matchColumns,
    state: { sorting: matchSorting },
    onSortingChange: setMatchSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const results = useMemo(() => progress(history), [history]);
  const hasAnyData = dashboard.matchRows.length > 0
    || dashboard.lifetimeRows.length > 0
    || dashboard.growthEvents.some((item) => item.count > 0);

  return (
    <section className="panel card-enter stats-panel">
      <header className="menu-nav">
        <button type="button" className="icon-button" onClick={onBack} aria-label="Back"><Icon name="back" /></button>
        <h2>Stats & History</h2>
      </header>
      {results.games > 0 && <section className="stats-progress" aria-label="Results on this device">
        <strong>{results.wins} wins in {results.games} games · {formatPercent(results.wins / results.games)}</strong>
        <span>Win streak {results.streak} · Best {results.best}</span>
        <small>Saved results on this device. Pass and play counts all local players.</small>
        {results.favorite && <span>Most frequent winning color · {results.favorite.replace('_', ' ')}</span>}
        {[...results.opponents].map(([level, record]) => <span key={level}>Against {level === 'hard' ? 'Hard' : 'Easy'} · {record.wins} of {record.games} won</span>)}
        <strong>Daily goals · {results.dailyStreak} days in a row</strong>
        <div className="goal-week">{results.week.map(({date, met}) => (
          <span key={date.getTime()} aria-label={date.toLocaleDateString() + (met ? ' goal met' : ' no goal recorded')}>
            {date.toLocaleDateString(undefined, {weekday: 'short'})}<b>{met ? '✓' : date.getDate()}</b>
          </span>
        ))}</div>
      </section>}

      <details><summary>Filter matches</summary>
      <section className="stats-filters" aria-label="Stats filters">
        <label>
          Player
          <select
            value={filters.playerName ?? ''}
            onChange={(event) => setFilters((prev) => ({ ...prev, playerName: event.target.value || undefined }))}
          >
            <option value="">All players</option>
            {filterPlayers.map((name) => (
              <option key={`player-${name}`} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Winner
          <select
            value={filters.winnerName ?? ''}
            onChange={(event) => setFilters((prev) => ({ ...prev, winnerName: event.target.value || undefined }))}
          >
            <option value="">All winners</option>
            {filterPlayers.map((name) => (
              <option key={`winner-${name}`} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Mode
          <select
            value={filters.mode ?? ''}
            onChange={(event) => setFilters((prev) => ({ ...prev, mode: (event.target.value || undefined) as MatchMode | undefined }))}
          >
            <option value="">All modes</option>
            {filterModes.map((mode) => (
              <option key={`mode-${mode}`} value={mode}>
                {getMatchModeDefinition(mode as keyof typeof MATCH_MODE_DEFINITIONS).badge}
              </option>
            ))}
          </select>
        </label>
        <label>
          Surface
          <select
            value={filters.surface ?? ''}
            onChange={(event) => setFilters((prev) => ({ ...prev, surface: (event.target.value || undefined) as StatsFilters['surface'] }))}
          >
            <option value="">All surfaces</option>
            <option value="local">Local</option>
            <option value="multiplayer">Multiplayer</option>
          </select>
        </label>
        <label>
          From
          <input
            type="date"
            value={filters.fromDay ?? ''}
            onChange={(event) => setFilters((prev) => ({ ...prev, fromDay: event.target.value || undefined }))}
          />
        </label>
        <label>
          To
          <input
            type="date"
            value={filters.toDay ?? ''}
            onChange={(event) => setFilters((prev) => ({ ...prev, toDay: event.target.value || undefined }))}
          />
        </label>
        <button type="button" onClick={() => setFilters({})}>
          Clear Filters
        </button>
      </section>

      </details>
      <section className="stats-table-card">
        <h3>Match History</h3>
        <div className="stats-table-wrap history-scroll">
          <table>
            <thead>
              {matchTable.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id}>
                  {headerGroup.headers.map((header) => {
                    const sorted = header.column.getIsSorted();
                    return (
                      <th
                        key={header.id}
                        aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none'}
                      >
                        <button type="button" onClick={header.column.getToggleSortingHandler()}>
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {sorted === 'asc' ? ' ▲' : sorted === 'desc' ? ' ▼' : ''}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody>
              {matchTable.getRowModel().rows.map((row) => (
                <tr key={row.id}>
                  {row.getVisibleCells().map((cell) => {
                    const value = cell.column.id === 'endedAt' ? shortDate(Number(cell.getValue())) : null;
                    return (
                      <td key={cell.id} data-label={value ?? undefined}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    );
                  })}
                </tr>
              ))}
              {matchTable.getRowModel().rows.length === 0 && (
                <tr>
                  <td colSpan={matchColumns.length} className="stats-empty">
                    No data yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      {extras}
      <section className="stats-kpis" aria-label="Stats key performance indicators">
        <article className="stats-kpi">
          <h3>Total Matches</h3>
          <p>{dashboard.kpis.totalMatches}</p>
        </article>
        <article className="stats-kpi">
          <h3>Average Turns</h3>
          <p>{dashboard.kpis.avgTurns.toFixed(1)}</p>
        </article>
        <article className="stats-kpi">
          <h3>Average Duration</h3>
          <p>{formatDuration(dashboard.kpis.avgDurationSec)}</p>
        </article>
        <article className="stats-kpi">
          <h3>Top Winner</h3>
          <p>
            {dashboard.kpis.topWinnerName} ({dashboard.kpis.topWinnerWins})
          </p>
        </article>
        <article className="stats-kpi">
          <h3>Top Action</h3>
          <p>
            {dashboard.kpis.topActionType} ({dashboard.kpis.topActionCount})
          </p>
        </article>
      </section>

      {!hasAnyData && <p className="stats-empty">No data yet. Complete a match to unlock analytics.</p>}

      <section className="stats-chart-grid" aria-label="Stats charts">
        <article className="stats-chart-card">
          <h3>Wins by Player</h3>
          <p className="stats-chart-summary">
            {dashboard.winsByPlayer.length > 0
              ? `${dashboard.winsByPlayer[0]?.player ?? 'N/A'} currently leads in total wins.`
              : 'No data yet.'}
          </p>
          {dashboard.winsByPlayer.length > 0 ? (
            <div className="stats-chart-wrap">
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={dashboard.winsByPlayer}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="player" />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="wins" fill="#2d7a5e" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="stats-empty">No data yet.</p>
          )}
        </article>
        <article className="stats-chart-card">
          <h3>Turns Trend by Match</h3>
          <p className="stats-chart-summary">Each point is one completed match, ordered oldest to newest.</p>
          {dashboard.matchTrends.length > 0 ? (
            <div className="stats-chart-wrap">
              <ResponsiveContainer width="100%" height={240}>
                <LineChart data={dashboard.matchTrends}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="label" />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Line type="monotone" dataKey="turns" stroke="#174f7a" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="stats-empty">No data yet.</p>
          )}
        </article>
        <article className="stats-chart-card">
          <h3>Duration Trend by Match</h3>
          <p className="stats-chart-summary">Lower trend lines indicate shorter rounds over time.</p>
          {dashboard.matchTrends.length > 0 ? (
            <div className="stats-chart-wrap">
              <ResponsiveContainer width="100%" height={240}>
                <LineChart data={dashboard.matchTrends}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="label" />
                  <YAxis />
                  <Tooltip formatter={(value) => formatDuration(Number(value))} />
                  <Line type="monotone" dataKey="durationSec" stroke="#8a6118" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="stats-empty">No data yet.</p>
          )}
        </article>
        <article className="stats-chart-card">
          <h3>Action Distribution</h3>
          <p className="stats-chart-summary">Most frequent event types across all recorded matches.</p>
          {dashboard.actionDistribution.length > 0 ? (
            <div className="stats-chart-wrap">
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={dashboard.actionDistribution}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="actionType" />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#5a8b3d" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="stats-empty">No data yet.</p>
          )}
        </article>
        <article className="stats-chart-card">
          <h3>Matches by Day</h3>
          <p className="stats-chart-summary">Match volume broken out by completion date.</p>
          {dashboard.matchesByDay.length > 0 ? (
            <div className="stats-chart-wrap">
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={dashboard.matchesByDay}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="day" />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#7b4f86" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="stats-empty">No data yet.</p>
          )}
        </article>
        <article className="stats-chart-card">
          <h3>Turn Count Distribution</h3>
          <p className="stats-chart-summary">Distribution of match lengths by turn buckets.</p>
          {dashboard.turnBuckets.some((entry) => entry.count > 0) ? (
            <div className="stats-chart-wrap">
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={dashboard.turnBuckets}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="bucket" />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="count" fill="#9d6f2a" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="stats-empty">No data yet.</p>
          )}
        </article>

      </section>



      <section className="stats-table-card">
        <h3>Lifetime Players</h3>
        <div className="stats-table-wrap">
          <table>
            <thead>
              {lifetimeTable.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id}>
                  {headerGroup.headers.map((header) => {
                    const sorted = header.column.getIsSorted();
                    return (
                      <th
                        key={header.id}
                        aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none'}
                      >
                        <button type="button" onClick={header.column.getToggleSortingHandler()}>
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {sorted === 'asc' ? ' ▲' : sorted === 'desc' ? ' ▼' : ''}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody>
              {lifetimeTable.getRowModel().rows.map((row) => (
                <tr key={row.id}>
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>
                  ))}
                </tr>
              ))}
              {lifetimeTable.getRowModel().rows.length === 0 && (
                <tr>
                  <td colSpan={lifetimeColumns.length} className="stats-empty">
                    No data yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <details>
        <summary>Local diagnostics</summary>
      <section className="stats-kpis" aria-label="Growth telemetry summary">
        <article className="stats-kpi">
          <h3>Games Started</h3>
          <p>{dashboard.growthKpis.gameStarts}</p>
        </article>
        <article className="stats-kpi">
          <h3>Completion Rate</h3>
          <p>{formatPercent(dashboard.growthKpis.completionRate)}</p>
        </article>
        <article className="stats-kpi">
          <h3>Share Conversion</h3>
          <p>{formatPercent(dashboard.growthKpis.shareConversionRate)}</p>
        </article>
        <article className="stats-kpi">
          <h3>Rematches</h3>
          <p>{dashboard.growthKpis.rematches}</p>
        </article>
        <article className="stats-kpi">
          <h3>Coach Hints</h3>
          <p>{dashboard.growthKpis.coachHintsViewed}</p>
        </article>
      </section>

        <article className="stats-chart-card">
          <h3>Growth Telemetry Events</h3>
          <p className="stats-chart-summary">Local feature engagement counters collected from gameplay interactions.</p>
          {dashboard.growthEvents.some((item) => item.count > 0) ? (
            <div className="stats-chart-wrap">
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={dashboard.growthEvents}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="event" interval={0} angle={-25} textAnchor="end" height={70} />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#245f86" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="stats-empty">No telemetry events yet.</p>
          )}
        </article>
      </details>

    </section>
  );
}
