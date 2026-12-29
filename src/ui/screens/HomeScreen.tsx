import { useEffect, useState, type ReactNode } from 'react';
import type { GameVariant } from '../../cards/catalog';
import type { BotDifficulty } from '../../engine/types';
import { triedToday } from '../../stats/dailyStatus';
import type { HomePanelModel } from '../../stats/homePanel';
import { Icon, type IconName } from '../components/icons';
import { DEFAULT_TABLE_STYLE, getMatchModeDefinition, HOME_PRIMARY_MATCH_MODES, TABLE_STYLE_OPTIONS, type TableStylePreset } from '../experience';
import { releaseExperience } from '../releaseExperience';
import { HomePanel } from './HomePanel';

interface HomeScreenProps {
  /** The first-game offer, when this player should see it. */
  offer?: ReactNode;
  tableStyle?: TableStylePreset;
  error: string | null;
  showDailyChallenge: boolean;
  dailyChallenge: {
    day?: string;
    targetTurns: number;
    completed: boolean;
    attempts: number;
    bestTurnCount: number | null;
    bestWinTurnCount?: number;
  };
  showAchievements: boolean;
  achievementSummary: {
    unlocked: number;
    total: number;
  };
  showMultiplayer: boolean;
  /** The game autosave would resume, when there is one. */
  activeGame?: { players: string[]; turn: number; variant?: GameVariant } | null;
  /** What the felt panel at the top shows. */
  panel?: HomePanelModel | null;
  roomResume?: { code: string; mode: string; deadlineMs: number; onResume: () => void };
  reducedEffects?: boolean;
  onNewGame: () => void;
  onStartPracticeGame: (variant?: GameVariant, difficulty?: BotDifficulty) => void;
  onStartDailyChallenge: () => void;
  onOpenSchool?: () => void;
  onResumeGame: () => void;
  onOpenSavedGames: () => void;
  onOpenStats: () => void;
  onOpenSettings: () => void;
  onOpenMultiplayer: () => void;
  onOpenRules?: () => void;
}

const PRACTICE_OPTIONS: Array<{ label: string; variant: GameVariant; difficulty: BotDifficulty }> = [
  { label: 'Classic, Easy', variant: 'classic', difficulty: 'easy' },
  { label: 'Classic, Hard', variant: 'classic', difficulty: 'hard' },
  { label: 'No Mercy, Easy', variant: 'no_mercy', difficulty: 'easy' },
  { label: 'No Mercy, Hard', variant: 'no_mercy', difficulty: 'hard' },
];

function ModeRow({ icon, title, detail, badge }: { icon: IconName; title: string; detail: string; badge?: string }) {
  return (
    <>
      <span className="home-row-icon" aria-hidden="true"><Icon name={icon} /></span>
      <span className="home-copy">
        <strong>{title}</strong>
        <small>{detail}</small>
      </span>
      {badge ? <span className="home-today">{badge}</span> : null}
      <Icon name="chevron" />
    </>
  );
}

export function HomeScreen({
  tableStyle = DEFAULT_TABLE_STYLE,
  error,
  showDailyChallenge,
  dailyChallenge,
  showAchievements,
  achievementSummary,
  showMultiplayer,
  activeGame,
  panel = null,
  offer,
  roomResume,
  reducedEffects = false,
  onNewGame,
  onStartPracticeGame,
  onStartDailyChallenge,
  onOpenSchool,
  onResumeGame,
  onOpenSavedGames,
  onOpenStats,
  onOpenSettings,
  onOpenMultiplayer,
  onOpenRules,
}: HomeScreenProps) {
  const tableLabel = TABLE_STYLE_OPTIONS.find(style => style.value === tableStyle)?.label;
  const [practiceOpen, setPracticeOpen] = useState(false);
  const [expiredRoomDeadline, setExpiredRoomDeadline] = useState<number>();
  const roomDeadline = roomResume?.deadlineMs;
  useEffect(() => {
    if (roomDeadline === undefined) return;
    let timer: number;
    // Long turn rooms can outlast a single browser timer.
    const armExpiry = () => {
      const remaining = roomDeadline - Date.now();
      if (remaining <= 0) setExpiredRoomDeadline(roomDeadline);
      else timer = window.setTimeout(armExpiry, Math.min(remaining, 2_147_000_000));
    };
    timer = window.setTimeout(armExpiry, Math.min(Math.max(0, roomDeadline - Date.now()), 2_147_000_000));
    return () => window.clearTimeout(timer);
  }, [roomDeadline]);
  const { homeHierarchy, friendsHub } = releaseExperience;
  const modes = HOME_PRIMARY_MATCH_MODES.filter((mode) => showMultiplayer || mode !== 'live_online').map((mode) => getMatchModeDefinition(mode));
  const completedDailyDetail = dailyChallenge.bestWinTurnCount == null
    ? 'Goal completed today'
    : `Beaten in ${dailyChallenge.bestWinTurnCount} turns`;
  const tried = triedToday(dailyChallenge);
  const dailyDetail = dailyChallenge.completed
    ? `${completedDailyDetail}.`
    : `${tried ? 'Tried today. Win' : "Today's deal: win"} within ${dailyChallenge.targetTurns} turns.${dailyChallenge.bestWinTurnCount == null ? '' : ` Best win: ${dailyChallenge.bestWinTurnCount} turns.`}`;

  const newGameLabel = 'Pass and Play: share this device';

  const panelView = panel ? (
    <HomePanel panel={panel} onPlayDaily={onStartDailyChallenge} onOpenStats={onOpenStats} singleDailyEntry={homeHierarchy} triedToday={tried} />
  ) : null;
  const primaryPlay = activeGame ? (
    <button type="button" className="home-primary is-resume" onClick={onResumeGame} aria-label={homeHierarchy ? 'Continue game: Resume saved game' : 'Resume Saved Game: Continue Game'}>
      <span className="home-resume-icon" aria-hidden="true"><Icon name="playFill" /></span>
      <span className="home-copy">
        <strong>{homeHierarchy ? 'Continue game' : 'Resume game'}</strong>
        <small>{activeGame.variant === 'no_mercy' ? 'No Mercy' : 'Classic'} · {activeGame.players.length} players · Turn {activeGame.turn}</small>
      </span>
      <Icon name="chevron" />
    </button>
  ) : (
    <button type="button" className="home-primary" onClick={onNewGame} aria-label={newGameLabel}>
      <Icon name="spade" /> Pass and Play
    </button>
  );

  return (
    <section className={`home-screen card-enter ${reducedEffects ? 'is-still' : ''} ${homeHierarchy ? 'has-play-hierarchy' : ''}`}>
      <div className="home-hero">
        <header className="circuit-brand">
          <div className="home-wordmark" aria-hidden="true">
            <span>MONOPOLY</span>
            <strong>DEAL</strong>
          </div>
          <button type="button" onClick={onOpenSettings} aria-label={`Table appearance: ${tableLabel}`}>
            <Icon name="cards" />{tableLabel}
          </button>
        </header>
        <h1 className="sr-only" aria-label="Monopoly Deal Local">Monopoly Deal</h1>
        {offer}
        {homeHierarchy ? primaryPlay : null}
        {roomResume && roomDeadline !== expiredRoomDeadline ? (
          <button type="button" className="home-row home-back-to-room" onClick={roomResume.onResume}>
            <ModeRow icon="globe" title="Back to Room" detail={`${roomResume.mode} · ${roomResume.code}`} />
          </button>
        ) : null}
        {panelView}
      </div>

      {!homeHierarchy ? (
        <>
          <div className="sr-only">
            <p>Premium Tabletop Match Night</p>
            <p>Choose your format</p>
            <div aria-label="Quick match facts">
              <p>2-5 seats around one device</p>
              <p>3 card plays each turn</p>
              <p>Resume: jump back into active tables</p>
            </div>
            <ul aria-label="Featured play modes">
              {modes.map((mode) => <li key={mode.badge}>{mode.badge}: {mode.homeDescription}</li>)}
            </ul>
          </div>
          {primaryPlay}
          {activeGame ? (
            <button type="button" className="home-secondary" onClick={onNewGame} aria-label={newGameLabel}>
              <Icon name="cards" /> Pass and Play
            </button>
          ) : (
            <button type="button" className="sr-only" onClick={onResumeGame}>Resume Saved Game</button>
          )}
        </>
      ) : null}

      <div className="home-list">
        {homeHierarchy && activeGame ? (
          <button type="button" className="home-row" onClick={onNewGame} aria-label={newGameLabel}>
            <ModeRow icon="cards" title="Pass and Play" detail="One device, 2–5 players" />
          </button>
        ) : null}
        <button type="button" className="home-row" onClick={() => setPracticeOpen(true)} aria-label="Practice vs Bots" aria-haspopup="dialog" aria-expanded={practiceOpen}>
          <ModeRow icon="bot" title="Practice" detail="Play against a bot" />
        </button>
        {onOpenSchool ? (
          <button type="button" className="home-row" onClick={onOpenSchool}>
            <ModeRow icon="book" title="Table School" detail="Practice a decision" />
          </button>
        ) : null}
        {showMultiplayer ? (
          <button type="button" className="home-row" onClick={onOpenMultiplayer} aria-label={friendsHub ? 'Play with friends' : 'Play Multiplayer: Open Live Room'}>
            <ModeRow icon="globe" title={friendsHub ? 'Play with friends' : 'Online'} detail={friendsHub ? 'Join or host a game' : 'Play with friends'} />
          </button>
        ) : null}
        {showDailyChallenge && !(homeHierarchy && panel?.kind === 'deal') ? (
          <div aria-label="Daily challenge summary" role="group">
            <button type="button" className="home-row" onClick={onStartDailyChallenge} aria-label={`Start Daily Challenge. ${dailyDetail}`}>
              <ModeRow
                icon={dailyChallenge.completed ? 'check' : 'calendar'}
                title="Daily Challenge"
                detail={dailyChallenge.completed ? completedDailyDetail : `${tried ? 'Tried today · win' : 'Win'} within ${dailyChallenge.targetTurns} turns`}
                badge={dailyChallenge.completed || tried ? undefined : 'Today'}
              />
            </button>
          </div>
        ) : null}
      </div>

      <nav className="home-utility" aria-label="More">
        <button type="button" onClick={onOpenSavedGames} aria-label="Saved Games"><Icon name="archive" /><span>Saved</span></button>
        <button type="button" onClick={onOpenStats} aria-label="Stats & History"><Icon name="chart" /><span>Stats</span></button>
        <button type="button" onClick={onOpenRules} aria-label="Rules"><Icon name="book" /><span>Rules</span></button>
        <button type="button" onClick={onOpenSettings} aria-label="Settings"><Icon name="gear" /><span>Settings</span></button>
      </nav>

      {showAchievements ? (
        <p className="home-achievements" aria-label="Achievements summary">
          <Icon name="seal" /> {achievementSummary.unlocked} of {achievementSummary.total} achievements
        </p>
      ) : null}

      {error ? <p className="error">{error}</p> : null}

      {practiceOpen ? (
        <div className="sheet-overlay is-centered" role="presentation" onClick={() => setPracticeOpen(false)}>
          <div className="action-sheet" role="dialog" aria-modal="true" aria-label="Practice against a bot" onClick={(event) => event.stopPropagation()}>
            <p className="action-sheet-title">Practice Against a Bot</p>
            {PRACTICE_OPTIONS.map((option) => (
              <button key={option.label} type="button" onClick={() => onStartPracticeGame(option.variant, option.difficulty)}>
                {option.label}
              </button>
            ))}
            <button type="button" className="is-cancel" onClick={() => setPracticeOpen(false)}>Cancel</button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
