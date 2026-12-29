import { shownEvents } from '../table/gameLog';
import { personalize, sayAs, youName } from '../table/wording';
import { ChristmasScene } from '../christmas/ChristmasScene';
import { useMemo, useState, type RefObject } from 'react';
import { formatPropertyColor } from '../../cards/catalog';
import { boardLanes, cssColor } from '../table/boardModel';
import type { GameState } from '../../engine';
import type { PostGameSummary } from '../../stats';
import type { ShareStatus } from '../types';
import { Confetti } from '../components/Effects';
import { Icon, type IconName } from '../components/icons';
import { ReviewButton } from '../review/GameReview';

interface PostGameScreenProps {
  postGameSummary: PostGameSummary;
  game: GameState | null;
  celebrationEnabled: boolean;
  reduceCelebrationEffects: boolean;
  prefersReducedMotion: boolean;
  isSharing: boolean;
  shareStatus: ShareStatus;
  replayEvents: Array<{ timestamp: number; type: string; message: string }>;
  showReplayTimeline: boolean;
  showAchievements: boolean;
  recentAchievementUnlockLabels: string[];
  titleRef: RefObject<HTMLHeadingElement | null>;
  formatDuration: (seconds: number) => string;
  onToggleReduceEffects: (enabled: boolean) => void;
  onStartRematch: () => void;
  dailyOutcome?: { reachedGoal: boolean; targetTurns: number; attempts?: number; bestWinTurnCount?: number; isToday: boolean };
  series?: { bestOf: number; wins: Record<string, number>; gameNumber: number; winnerId?: string } | null;
  newUnlocks?: string[];
  finalPlayActions?: import('react').ReactNode;
  onWatchReplay?: () => void;
  onReviewMatch?: () => void;
  onShareImage: () => void;
  onOpenSetup: () => void;
  onOpenStats: () => void;
  onGoHome: () => void;
}

const readable = (text: string) => text.replace(/_/g, ' ');

function RecapRow({ icon, title, children }: { icon: IconName; title: string; children: React.ReactNode }) {
  return (
    <div className="recap-row">
      <span className="recap-icon"><Icon name={icon} /></span>
      <div>
        <p className="recap-title">{title}</p>
        <div className="recap-text">{children}</div>
      </div>
    </div>
  );
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

export function PostGameScreen({
  postGameSummary: seatedSummary,
  game,
  celebrationEnabled,
  reduceCelebrationEffects,
  prefersReducedMotion,
  isSharing,
  shareStatus,
  replayEvents,
  showReplayTimeline,
  showAchievements,
  recentAchievementUnlockLabels,
  titleRef,
  formatDuration,
  onToggleReduceEffects,
  onStartRematch,
  dailyOutcome,
  series = null,
  newUnlocks = [],
  finalPlayActions,
  onWatchReplay,
  onReviewMatch,
  onShareImage,
  onOpenSetup,
  onOpenStats,
  onGoHome,
}: PostGameScreenProps) {
  const you = game ? youName(game.players) : null;
  // The only human who never picked a name is "You" on this screen.
  const postGameSummary = game ? personalize(seatedSummary, game.players) : seatedSummary;
  const endedLabel = new Date(postGameSummary.endedAt).toLocaleString();
  const timelineEvents = useMemo(() => shownEvents(replayEvents, game?.players.map((player) => player.name) ?? [], game?.variant ?? 'classic'), [replayEvents, game]);
  const [timelineIndex, setTimelineIndex] = useState(() => Math.max(0, timelineEvents.length - 1));
  const timelineEvent = timelineEvents[timelineIndex] ?? null;
  const winner = postGameSummary.winnerName;
  const champion = series?.winnerId ? postGameSummary.players.find((row) => row.playerId === series.winnerId)?.name ?? 'Someone' : null;
  const winningPlayer = game?.players.find((player) => player.id === postGameSummary.winnerId);
  const winningSets = winningPlayer ? boardLanes(winningPlayer, game?.variant ?? 'classic').filter((lane) => lane.isComplete) : [];
  const defeat = winningPlayer?.controller === 'bot';
  const closingTurn = shownEvents(replayEvents.slice(replayEvents.map(e => e.type).lastIndexOf('turn_passed') + 1),
    game?.players.map(player => player.name) ?? [], game?.variant)
    .filter(event => !['draw', 'turn_passed', 'rent_target'].includes(event.type)).slice(-6);
  const celebrate = celebrationEnabled && !defeat;

  return (
    <section className={`menu-screen postgame-panel card-enter ${celebrate ? 'has-celebration' : ''} ${defeat ? 'is-defeat' : ''}`} aria-labelledby="postgame-title">
      {celebrate ? <Confetti /> : null}

      <header className="postgame-hero">
        <ChristmasScene surface="results" />
        {defeat ? <span className="postgame-defeat-icon" aria-hidden="true"><Icon name="flag" /></span>
          : <span className="postgame-trophy" aria-hidden="true"><Icon name="trophy" /></span>}
        <h2 id="postgame-title" ref={titleRef} tabIndex={-1}>
          {defeat ? 'Defeat' : winner === 'You' ? 'You win!' : `${winner ?? 'Unknown Player'} Wins!`}
        </h2>
        {winningSets.length > 0 ? (
          <div className="victory-sets" role="img" aria-label={`Winning sets: ${winningSets.map(lane => formatPropertyColor(lane.color)).join(', ')}`}>
            {winningSets.map(lane => <span key={lane.id} style={{ backgroundColor: cssColor(lane.color) }} />)}
          </div>
        ) : null}
        {defeat && winner ? <p className="postgame-meta">{winner} won the match.</p> : null}
        <p className="postgame-meta">{plural(postGameSummary.turnCount, 'turn')} · {formatDuration(postGameSummary.durationSec)}</p>
      </header>

      {dailyOutcome ? (
        <section className="glass-panel postgame-daily-goal" aria-label="Daily Deal outcome">
          <h3>{dailyOutcome.reachedGoal ? 'Daily goal completed' : 'Daily goal missed'}</h3>
          <p>{plural(postGameSummary.turnCount, 'turn')} played · Goal: win by turn {dailyOutcome.targetTurns}</p>
          <p>{defeat ? `${winner} won on turn ${postGameSummary.turnCount}. ` : ''}Both players’ turns count.</p>
          {dailyOutcome.attempts !== undefined ? <p>{plural(dailyOutcome.attempts, 'attempt')} today · Best win: {dailyOutcome.bestWinTurnCount === undefined ? 'none recorded' : plural(dailyOutcome.bestWinTurnCount, 'turn')}</p> : null}
        </section>
      ) : null}

      {series ? (
        <p className="series-score postgame-series">
          {champion
            ? `${champion} ${champion === 'You' ? 'take' : 'takes'} the series: `
            : `Best of ${series.bestOf}, game ${series.gameNumber}: `}
          {postGameSummary.players.map((row) => `${row.name} ${series.wins[row.playerId] ?? 0}`).join(', ')}
        </p>
      ) : null}

      <div className="postgame-actions">
        <button type="button" className="primary-button postgame-primary-action" onClick={onStartRematch} disabled={!game}>{dailyOutcome ? (!dailyOutcome.isToday ? 'Play Today’s Deal' : dailyOutcome.reachedGoal ? 'Play Again' : 'Try Again') : series && !series.winnerId ? 'Next Game' : 'Play Rematch'}</button>
        {finalPlayActions}
        {onReviewMatch && <ReviewButton onOpen={onReviewMatch} />}
        {onWatchReplay ? (
          <button type="button" className="secondary-button" onClick={onWatchReplay}><Icon name="pass_go" /> Watch Replay</button>
        ) : null}
        <div className="postgame-action-row">
          <button type="button" className="secondary-button" onClick={onShareImage} disabled={isSharing} aria-label={isSharing ? 'Preparing...' : 'Share Brag Image'}>
            <Icon name="share" /> {isSharing ? 'Preparing...' : 'Share'}
          </button>
          <button type="button" className="secondary-button" onClick={onGoHome}>Home</button>
        </div>
        <div className="postgame-action-row">
          <button type="button" className="secondary-button" onClick={onOpenSetup}>New Match Setup</button>
          <button type="button" className="secondary-button" onClick={onOpenStats}>View Stats</button>
        </div>
      </div>

      {newUnlocks.length > 0 ? (
        <section className="postgame-achievements" aria-label="New unlocks">
          <ul>
            {newUnlocks.map((label) => <li key={label}><Icon name="sparkles" /> {label} unlocked</li>)}
          </ul>
        </section>
      ) : null}

      {showAchievements && recentAchievementUnlockLabels.length > 0 ? (
        <section className="postgame-achievements" aria-labelledby="achievements-title">
          <h3 id="achievements-title" className="sr-only">New Achievements</h3>
          <ul>
            {recentAchievementUnlockLabels.map((label) => <li key={label}><Icon name="seal" /> {label}</li>)}
          </ul>
        </section>
      ) : null}

      <section className="glass-panel postgame-recap" aria-label="Recap highlights">
        {closingTurn.length > 1 ? (
          <div className="closing-turn">
            <h3>How it ended</h3>
            <ol>{closingTurn.map((event, index) => (
              <li key={index}>{readable(event.message)}</li>
            ))}</ol>
            {closingTurn.some(e => e.type === 'forced_deal') && closingTurn.some(e => e.type === 'deal_breaker') &&
              <p>A swap can complete a rival’s set, making it a target for Deal Breaker.</p>}
          </div>
        ) : <RecapRow icon="flag" title="Winning Move"><p>{readable(postGameSummary.winningMove)}</p></RecapRow>}
        {closingTurn.length < 2 && readable(postGameSummary.momentumShift) !== readable(postGameSummary.winningMove) ? (
          <RecapRow icon="trend" title="Momentum Shift"><p>{readable(postGameSummary.momentumShift)}</p></RecapRow>
        ) : null}
        {postGameSummary.highlightCards.length > 0 ? (
          <RecapRow icon="sparkles" title="Highlight Cards"><p>{postGameSummary.highlightCards.join(', ')}</p></RecapRow>
        ) : null}
      </section>

      <section className="glass-panel postgame-standings" aria-labelledby="standings-title">
        <h3 id="standings-title" className="sr-only">Final Standings</h3>
        <ul className="postgame-standing-list">
          {postGameSummary.players.map((row) => (
            <li key={row.playerId} className={`postgame-standing ${row.isWinner ? 'is-winner' : ''}`}>
              <span className="postgame-rank">{row.rank}</span>
              <span className="postgame-who">
                <strong>{row.name}</strong>
                <small>{plural(row.lifetimeWins, 'win')} in {plural(row.lifetimeGamesPlayed, 'game')}</small>
              </span>
              <span className="postgame-score">
                <strong>{plural(row.completeSets, 'set')}</strong>
                <small>Bank ${row.bankValue}</small>
              </span>
            </li>
          ))}
        </ul>
      </section>

      {shareStatus ? (
        <p className={`postgame-share-status ${shareStatus.tone === 'error' ? 'is-error' : 'is-success'}`}>{shareStatus.message}</p>
      ) : null}

      <section className="glass-panel postgame-more" aria-label="Match stats">
        <details><summary className="section-title">Match Details</summary>
        <div className="postgame-kpis">
          <article><h3>Turns</h3><p>{postGameSummary.turnCount}</p></article>
          <article><h3>Duration</h3><p>{formatDuration(postGameSummary.durationSec)}</p></article>
          <article><h3>Total Events</h3><p>{postGameSummary.totalEvents}</p></article>
        </div>
        <p className="postgame-finished">Finished {endedLabel}</p>
        <p><strong>Final swing:</strong> {readable(postGameSummary.finalSwing)}</p>
        <ul className="postgame-events">
          {postGameSummary.recentEvents.map((event, index) => (
            <li key={`${event.timestamp}-${event.type}-${index}`}>{readable(event.message)}</li>
          ))}
        </ul>
        </details>
      </section>

      {showReplayTimeline ? (
        <section className="glass-panel postgame-more" aria-labelledby="replay-title">
          <h3 id="replay-title" className="section-title">Replay Timeline</h3>
          {timelineEvents.length > 0 && timelineEvent ? (
            <>
              <label>
                Event {timelineIndex + 1} / {timelineEvents.length}
                <input type="range" min={0} max={timelineEvents.length - 1} value={timelineIndex} onChange={(event) => setTimelineIndex(Number(event.target.value))} />
              </label>
              <div className="postgame-action-row">
                <button type="button" className="secondary-button" onClick={() => setTimelineIndex((prev) => Math.max(0, prev - 1))} disabled={timelineIndex <= 0}>Previous</button>
                <button type="button" className="secondary-button" onClick={() => setTimelineIndex((prev) => Math.min(timelineEvents.length - 1, prev + 1))} disabled={timelineIndex >= timelineEvents.length - 1}>Next</button>
              </div>
              <p><strong>{timelineEvent.type}</strong> at {new Date(timelineEvent.timestamp).toLocaleTimeString()}: {sayAs(timelineEvent.message, you)}</p>
            </>
          ) : (
            <p>No replay events available for this match.</p>
          )}
        </section>
      ) : null}

      <section className="postgame-accessibility">
        <label className="postgame-toggle">
          <input type="checkbox" checked={reduceCelebrationEffects} onChange={(event) => onToggleReduceEffects(event.target.checked)} />
          Reduce celebration effects
        </label>
        {prefersReducedMotion ? <small>System reduced-motion preference is enabled.</small> : null}
      </section>
    </section>
  );
}
