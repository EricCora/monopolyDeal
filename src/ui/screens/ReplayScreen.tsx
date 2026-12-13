import { useEffect, useMemo, useState } from 'react';
import { getNextPrompt, type GameState, type TurnPrompt } from '../../engine';
import { replayPositions, retryTurnStart } from '../../replay/positions';
import { Icon } from '../components/icons';
import { practiceDecisions, suggestedDecision, type PracticeDecision } from '../../replay/practice';
import type { MatchRecordV1 } from '../../stats/types';
import { PracticePicker } from './PracticePicker';
import type { GameReplayLog } from '../../persistence/replays';
import { getMatchModeDefinition, type MatchMode } from '../experience';
import { GameTableScreen } from './GameTableScreen';

const SPEEDS = [1, 2, 4];
const STEP_MS = 1100;

interface ReplayScreenProps {
  log: GameReplayLog;
  matchMode?: MatchMode;
  turnBased?: boolean;
  reducedMotion: boolean;
  onClose: () => void;
  onOpenSettings?: (returnFocus: HTMLButtonElement) => void;
  settingsOpen?: boolean;
  resumeIndex?: number;
  source?: MatchRecordV1;
  onRetry?: (game: GameState, index: number, choice?: PracticeDecision) => void;
}

const noop = () => undefined;

/** Plays a finished game back on the real table, following whoever is deciding at each step. */
export function ReplayScreen(props: ReplayScreenProps) {
  const positions = useMemo(() => replayPositions(props.log), [props.log]);
  if (!positions.length) {
    return <main className="menu-page"><h2>Replay unavailable</h2><button className="primary-button" type="button" onClick={props.onClose}>Close replay</button></main>;
  }
  return <WatchReplay {...props} positions={positions} />;
}

function WatchReplay({ log, positions, source, matchMode, turnBased, reducedMotion, onClose, onOpenSettings, settingsOpen = false, resumeIndex, onRetry }: ReplayScreenProps & { positions: GameState[] }) {
  const choices = useMemo(() => (
    onRetry && !turnBased && source?.mode === matchMode ? practiceDecisions(log, positions, source) : []
  ), [log, positions, source, matchMode, turnBased, onRetry]);
  const [picker, setPicker] = useState<PracticeDecision | null>(null);
  const [index, setIndex] = useState(resumeIndex ?? 0);
  const [playing, setPlaying] = useState(resumeIndex == null);
  const [speed, setSpeed] = useState(1);
  const last = positions.length - 1;
  const game = positions[Math.min(index, last)];
  const prompt: TurnPrompt = getNextPrompt(game);
  // Solo replays default to the human. An explicit reveal while watching never carries into a fork.
  const [revealedSeat, setRevealedSeat] = useState<string | null>(() => (
    choices.length ? log.initial.players.find((p) => p.controller === 'human')?.id ?? null : null
  ));

  useEffect(() => {
    if (!playing || settingsOpen || index >= last) return undefined;
    const timer = window.setTimeout(() => setIndex((current) => Math.min(current + 1, last)), STEP_MS / speed);
    return () => window.clearTimeout(timer);
  }, [index, last, playing, settingsOpen, speed]);

  const isPlaying = playing && index < last;
  const retryStart = choices.length && onRetry && !isPlaying ? retryTurnStart(positions, log.actions.length, index) : null;

  const replaySource = matchMode ? getMatchModeDefinition(matchMode)?.tableKicker : undefined;
  const replayLabel = turnBased ? 'Turn-by-turn Replay' : `${replaySource ?? 'Match'} Replay`;

  return (
    <>
    <GameTableScreen
      game={game}
      prompt={prompt}
      flightKey={index}
      replayLabel={replayLabel}
      replayBar={(openLog) => (
        <div className="replay-bar glass-panel" role="group" aria-label="Replay controls">
          <strong className="replay-mode">{replayLabel}</strong>
          <div className="replay-buttons">
            <button type="button" className="icon-button" aria-label="Close replay" onClick={onClose}><Icon name="close" /></button>
            <button type="button" className="icon-button" aria-label="Previous move" disabled={index === 0} onClick={() => { setPlaying(false); setIndex((current) => Math.max(current - 1, 0)); }}><Icon name="back" /></button>
            <button
              type="button"
              className="primary-button replay-play"
              onClick={() => {
                if (index >= last) setIndex(0);
                setPlaying(!isPlaying);
              }}
            >
              <Icon name={isPlaying ? 'pause' : 'pass_go'} /> {isPlaying ? 'Pause' : index >= last ? 'Watch Again' : 'Play'}
            </button>
            <button type="button" className="icon-button" aria-label="Next move" disabled={index >= last} onClick={() => { setPlaying(false); setIndex((current) => Math.min(current + 1, last)); }}><Icon name="chevron" /></button>
            <button type="button" className="icon-button" aria-label="Game log" onClick={openLog}><Icon name="list" /></button>
            {onOpenSettings ? <button type="button" className="icon-button" aria-label="Settings" onClick={(event) => onOpenSettings(event.currentTarget)}><Icon name="gear" /></button> : null}
            <button type="button" className="icon-button replay-speed" aria-label={`Playback speed ${speed} times`} onClick={() => setSpeed((current) => SPEEDS[(SPEEDS.indexOf(current) + 1) % SPEEDS.length])}>{speed}x</button>
          </div>
          <label className="replay-hand">
            <Icon name="eye" />
            <span className="sr-only">Whose hand to show</span>
            <select value={revealedSeat ?? ''} onChange={(event) => setRevealedSeat(event.target.value || null)}>
              <option value="">Follow Play</option>
              {game.players.map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}
            </select>
          </label>
          <label className="replay-scrub">
            <span className="sr-only">Move</span>
            <input type="range" min={0} max={last} value={Math.min(index, last)} onChange={(event) => { setPlaying(false); setIndex(Number(event.target.value)); }} />
            <small>Move {Math.min(index, last)} of {last}</small>
          </label>
          {choices.length ? (
            <button type="button" className="primary-button replay-again" onClick={() => {
              setPicker(suggestedDecision(choices, isPlaying ? undefined : index) ?? null);
              setPlaying(false);
            }}>Play It Again</button>
          ) : null}
          {retryStart && onRetry ? (
            <button type="button" className="secondary-button replay-retry" onClick={() => onRetry(retryStart, index)}>
              <span>Retry This Turn</span>
            </button>
          ) : null}
        </div>
      )}
      isPaused={false}
      reducedMotion={reducedMotion}
      legalActions={[]}
      contextualActions={[]}
      revealedPlayerId={revealedSeat ?? prompt.playerId}
      playableCardIds={new Set()}
      selectedCardId={null}
      selectedPaymentCards={[]}
      selectedPaymentTotal={0}
      totalPayableValue={0}
      paymentCanSubmit={false}
      pendingPayment={null}
      chooser={null}
      shouldShowShield={false}
      turnStatusText=""
      isMandatoryPrompt={false}
      mainPhaseExhausted={false}
      discardOverLimitCount={0}
      showRulesHints={false}
      enhancedEventLog={false}
      coachHint={null}
      turnSnapshotsCount={0}
      showDebugActions={false}
      actionDetailText={() => null}
      onPauseToggle={noop}
      onOpenRules={noop}
      onOpenSavedGames={noop}
      onToggleDebugActions={noop}
      onRunAction={noop}
      onCardClick={noop}
      onPropertySelectionClick={noop}
      onPaymentCardToggle={noop}
      onAutoSelectPayment={noop}
      onSubmitSelectedPayment={noop}
      onUndoLastPlay={noop}
      onResetTurnPlays={noop}
      onCloseChooser={noop}
      onRevealTurn={noop}
      onNavigateHome={onClose}
    />
    {picker && source && onRetry ? (
      <PracticePicker
        choices={choices}
        initial={picker}
        originalWin={source.viewerWon === true}
        onStart={(choice) => onRetry(positions[choice.index], choice.index, choice)}
        onClose={() => setPicker(null)}
      />
    ) : null}
    </>
  );
}
