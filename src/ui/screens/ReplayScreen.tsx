import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { getNextPrompt, type GameState, type TurnPrompt } from '../../engine';
import { replayPositions, retryTurnStart } from '../../replay/positions';
import { Icon } from '../components/icons';
import { practiceDecisions, suggestedDecision, type PracticeDecision } from '../../replay/practice';
import type { MatchRecordV1 } from '../../stats/types';
import { PracticePicker } from './PracticePicker';
import type { GameReplayLog } from '../../persistence/replays';
import { getMatchModeDefinition, type MatchMode } from '../experience';
import { GameTableScreen } from './GameTableScreen';
import { canOfferReview, ReviewController, type ReviewFactory } from '../review/controller';
import { GameReview, ReviewBar } from '../review/GameReview';
import { frameAt } from '../review/model';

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
  review?: ReviewFactory;
  startReview?: boolean;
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

function WatchReplay({ log, positions, source, matchMode, turnBased, reducedMotion, onClose, onOpenSettings, settingsOpen = false, resumeIndex, onRetry, review, startReview }: ReplayScreenProps & { positions: GameState[] }) {
  const choices = useMemo(() => (
    onRetry && !turnBased && source?.mode === matchMode ? practiceDecisions(log, positions, source) : []
  ), [log, positions, source, matchMode, turnBased, onRetry]);
  const [picker, setPicker] = useState<PracticeDecision | null>(null);
  const reviewing = Boolean(startReview && review && choices.length && canOfferReview(log, source));
  const controller = useMemo(() => reviewing && review && source
    ? new ReviewController(() => review(log, source), log.actions.length) : null, [log, review, reviewing, source]);
  const [lens, setLens] = useState<'initial' | 'watching' | 'inspecting' | 'off'>(() =>
    !controller ? 'off' : resumeIndex == null ? 'initial' : 'watching');
  const reviewingReplay = controller && lens !== 'off';
  const panel = reviewingReplay && (lens === 'initial' || lens === 'inspecting');
  const [index, setIndex] = useState(resumeIndex ?? 0);
  const [playing, setPlaying] = useState(resumeIndex == null && !controller);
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
  useEffect(() => () => controller?.close(), [controller]);
  useEffect(() => {
    if (!controller || lens === 'off') return;
    function synchronize(resuming = false) {
      if (!controller) return;
      if (document.hidden || settingsOpen || picker) {
        controller.pause();
      } else if (lens === 'initial' && controller.snapshot().phase === 'loading') {
        void controller.start();
      } else if (panel) {
        void controller.seek(lens === 'initial' || resuming ? controller.snapshot().index : index);
      } else {
        void controller.seek(index, isPlaying ? 'playing' : 'paused', !isPlaying);
      }
    }
    // Respect both manual pause and the foreground budget. Simply returning
    // to a tab must not restart a review the player already put on hold.
    let resume = document.hidden && controller.snapshot().busy;
    function visibilityChanged() {
      if (document.hidden) {
        resume = Boolean(controller?.snapshot().busy);
        if (resume) controller?.pause();
      } else if (resume) {
        resume = false;
        synchronize(true);
      }
    }
    synchronize();
    document.addEventListener('visibilitychange', visibilityChanged);
    return () => document.removeEventListener('visibilitychange', visibilityChanged);
  }, [controller, lens, panel, index, isPlaying, settingsOpen, picker]);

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
          {reviewingReplay ? <ReplayMeter controller={controller} index={index} onOpen={() => {
            setPlaying(false);
            setLens('inspecting');
          }} /> : <label className="replay-hand">
            <Icon name="eye" />
            <span className="sr-only">Whose hand to show</span>
            <select value={revealedSeat ?? ''} onChange={(event) => setRevealedSeat(event.target.value || null)}>
              <option value="">Follow Play</option>
              {game.players.map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}
            </select>
          </label>}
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
    {panel && <ReviewPanel controller={controller} choices={choices}
      onClose={() => { if (lens === 'initial') onClose(); else setLens('watching'); }}
      onWatch={(target) => {
        if (controller.snapshot().phase !== 'ready') {
          controller.close();
          setLens('off');
        } else setLens('watching');
        setIndex(target);
        setPlaying(false);
      }}
      onPractice={(target) => {
        const choice = choices.find((decision) => decision.index === target);
        if (choice && onRetry && positions[target]) {
          controller.pause();
          onRetry(positions[target], target, choice);
        }
      }}
    />}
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

// Keep background estimates from re-rendering the table, its hand and card art.
function ReplayMeter({ controller, index, onOpen }: {
  controller: ReviewController; index: number; onOpen: () => void;
}) {
  const state = useSyncExternalStore(controller.subscribe, controller.snapshot);
  return <ReviewBar frame={frameAt(state, index)} busy={state.busy && !state.skipped.has(index)} onOpen={onOpen} />;
}

function ReviewPanel({ controller, choices, onWatch, onPractice, onClose }: {
  controller: ReviewController; choices: PracticeDecision[];
  onWatch: (target: number) => void; onPractice: (target: number) => void; onClose: () => void;
}) {
  const state = useSyncExternalStore(controller.subscribe, controller.snapshot);
  const choice = choices.find((item) => item.index === state.index);
  return <GameReview phase={state.phase} snapshot={state} index={state.index} busy={state.busy}
    incomplete={state.incomplete} unsupported={state.skipped.has(state.index)}
    canPractice={Boolean(choice)} prompt={choice?.kind === 'payment' ? `Before ${choice.title}` : undefined}
    onSelect={(target) => void controller.seek(target, 'panel', true)}
    onPause={() => controller.pause()}
    onRetry={() => void (state.phase === 'ready' ? controller.seek(state.index) : controller.start())}
    onWatch={onWatch} onPractice={onPractice} onClose={onClose} />;
}
