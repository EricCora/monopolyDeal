import { finalPlayLeadIn } from './features/finalPlay/leadIn';
import { autoSlotName, LOCAL_MATCH_KEY, NO_MATCH_OPTIONS, recoverSwitch, switchGame, type GameTarget, type LocalMatchOptions } from './persistence/gameSwitch';
import { loadPausedClock, nextClock, savePausedClock, type LocalClock } from './ui/table/turnClock';
import { DEAL_FLIGHT_MS, DEAL_STAGGER_MS } from './ui/components/HandFan';
import { GameSwitchBar } from './ui/GameSwitchBar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatPropertyColor, getCardDefinition, isEveryColorWild, type GameVariant, type PropertyColor } from './cards/catalog';
import { propertySets, isCompletePropertySet } from './engine/core';
import { buildCoachHint, chooseHeuristicAction, chooseMonteCarloAction } from './ai';
import { seatNameForController, startingSeatNames } from './ai/botNames';
import {
  applyAction,
  createGame,
  getLegalActions,
  getNextPrompt,
  isGameOver,
  type Action,
  type BotDifficulty,
  type GameConfig,
  type GameState,
  type LegalAction,
  type PlayerConfig,
  type PlayerController,
} from './engine';
import { actionRevealedDeckCards, appendTurnSnapshot, isReversibleActionType, shouldRetainTurnSnapshots } from './engine/undoPolicy';
import { normalizeActionForComparison } from './engine/actionComparison';
import {
  clearLifetimeStats,
  clearMatchHistory,
  clearGrowthMetrics,
  clearActiveGame,
  deleteSavedGameSlot,
  restoreActiveGame,
  restoreSavedGameSlot,
  MAX_SAVED_GAME_SLOTS,
  incrementGrowthMetric,
  loadActiveGame,
  loadAchievementState,
  loadDailyChallenge,
  loadSavedGameSlot,
  loadSavedGames,
  loadGrowthMetrics,
  loadLifetimeStats,
  loadMatchHistory,
  loadUiPreferencesWithParityDefaults,
  renameSavedGameSlot,
  saveActiveGame,
  upsertSavedGameSlot,
  saveLifetimeStats,
  saveMatchHistory,
  saveAchievementState,
  saveDailyChallenge,
  saveUiPreferences,
  type SavedGameSlotV1,
  type SavedGameV1,
  type UiPreferencesV1,
} from './persistence/storage';
import { canResumeFromHome, findAutoResumeEntry, loadRecoveryEntries } from './persistence/multiplayerRecovery';
import {
  achievementLabel,
  applyMatchToAchievementState,
  applyMatchToDailyChallenge,
  applyMatchToLifetime,
  buildMatchRecord,
  bestDailyWin,
  todayDay,
  createDevStatsFixture,
  defaultAchievementState,
  defaultDailyChallenge,
  ensureTodayDailyChallenge,
  getNewAchievementUnlocks,
  getUnlockedAchievementIds,
  buildPostGameSummary,
  type LifetimeStatsV1,
  type MatchRecordV1,
  type PostGameSummary,
  type AchievementId,
  type AchievementStateV1,
  type DailyChallengeV1,
  type GrowthMetricEvent,
  type GrowthMetricsV1,
} from './stats';
import { selectHomePanel } from './stats/homePanel';
import { recordMatchAction } from './stats/matchActions';
import { personalize } from './ui/table/wording';
import type { ActionVariantView } from './ui/components/PlayChooser';
import { GameShell } from './ui/layout/GameShell';
import { ActionConfirmDialog } from './ui/components/ActionConfirmDialog';
import { RoomReturnNotice } from './ui/components/RoomReturnNotice';
import { MultiplayerChatDock } from './ui/components/MultiplayerChatDock';
import { RulesDrawer } from './ui/components/RulesDrawer';
import { FirstGameOffer, FirstGameTips } from './walkthrough/FirstGameViews';
import { firstGameOffered, markFirstGameOffered, shouldOfferFirstGame } from './walkthrough/firstGame';
import {
  getMultiplayerSessionPresetDefinition,
  type MatchMode,
} from './ui/experience';
import { GameTableScreen } from './ui/screens/GameTableScreen';
import { collapseShackPlacements } from './ui/shackOptions';
import { shouldAskFirst, type CardInput } from './ui/tapPolicy';
import { ReplayScreen } from './ui/screens/ReplayScreen';
import { canOfferReview } from './ui/review/controller';
import { createGameReviewSession } from './review/runtime';
import { newlyUnlocked } from './ui/unlockables';
import { orderRentChoices } from './ui/table/rentChoices';
import { forcedDealTap, type ForcedDealPick } from './ui/table/rivalSets';
import { autoSelectPayment, paymentCardValue, paymentSelection } from './ui/paymentSelection';
import { loadReplays, saveActiveReplay, savePracticeResult, saveReplay, type GameReplayLog } from './persistence/replays';
import { practiceLabel, type PracticeDecision } from './replay/practice';
import { fetchMultiplayerReplay } from './network/roomFeatures';
import { isTurnRoomCode } from './network/roomRouting';
import { TableSchool } from './school/TableSchool';
import { HomeScreen } from './ui/screens/HomeScreen';
import { WinningPlayReveal } from './ui/components/WinningPlayReveal';
import { FinalPlayActions, FinalPlayView } from './features/finalPlay/FinalPlayView';
import { FINAL_PLAY_PATH, getFinalPlay, parseFinalPlay, type FinalPlay } from './features/finalPlay/replay';
import { winningPlay, type WinningPlay } from './ui/table/winningPlay';
import { PostGameScreen } from './ui/screens/PostGameScreen';
import { SavedGamesScreen, type PendingDeletion } from './ui/screens/SavedGamesScreen';
import { SettingsScreen } from './ui/screens/SettingsScreen';
import { MatchSettingsDialog } from './ui/components/MatchSettingsDialog';
import { SetupScreen } from './ui/screens/SetupScreen';
import { reorderSetupSeats } from './ui/screens/setupSeats';
import { StatsScreen } from './ui/screens/StatsScreen';
import { MultiplayerScreen } from './ui/screens/MultiplayerScreen';
import { generatePostGameSharePng, postGameShareFilename } from './ui/share/postGameShare';
import { useFeedback } from './app/useFeedback';
import { releaseExperience } from './ui/releaseExperience';
import { useMultiplayerRoom } from './app/useMultiplayerRoom';
import { resolveMultiplayerFeatureFlags } from './network/multiplayerClient';
import type { RiskyActionConfirmation, SetupViewModel, ShareStatus } from './ui/types';
import { ReportButton } from './ui/report/ReportButton';
import { DeckPicker } from './ui/godMode/DeckPicker';
import { godModeAppliesToLocalSeat, godModeHaptic, godModeOwnerForLocalGame, normalizeOwner, useGodMode } from './ui/godMode/godMode';
import { actionAsRecorded, drawCountForAction, drawPileInDrawOrder } from './engine/drawPick';
import './App.css';

type Screen = 'home' | 'setup' | 'game' | 'stats' | 'settings' | 'saved_games' | 'game_over' | 'multiplayer' | 'replay' | 'school';

const DEFAULT_SPEED_SECONDS = 45;
/** After a timed-out move, how soon the bot takes any next step of the same turn. */
const TIMED_OUT_STEP_MS = 1_500;
type SavedGamesBackScreen = 'home' | 'game';
type DevSeedStatus = 'seeded' | 'already-populated' | 'reseeded' | null;
const DEFAULT_SETUP_RULES = {
  winCompleteSets: 3,
  maxHandAtEndTurn: 7,
  maxPlaysPerTurn: 3,
} as const;

function maxPlaysPerTurnFor(game: GameState | null | undefined): number {
  return game?.ruleset?.maxPlaysPerTurn ?? DEFAULT_SETUP_RULES.maxPlaysPerTurn;
}

function maxHandAtEndTurnFor(game: GameState | null | undefined): number {
  return game?.ruleset?.maxHandAtEndTurn ?? DEFAULT_SETUP_RULES.maxHandAtEndTurn;
}

interface CardActionVariant extends ActionVariantView {
  action: Action;
  requiresConfirmation?: boolean;
  riskLevel?: 'low' | 'medium' | 'high';
  previewText?: string;
}

interface PlayChooserState {
  cardId: string;
  cardLabel: string;
  variants: CardActionVariant[];
}

type TableActionHint =
  | {
      token: number;
      action: Extract<Action, { type: 'play_to_bank' | 'play_property' | 'discard_card' | 'move_wild' }>;
      source: 'local' | 'multiplayer';
    }
  | null;


function initialSetup(): SetupViewModel {
  return {
    variant: 'classic',
    playerCount: 2,
    playerNames: ['Player 1', 'Player 2', 'Player 3', 'Player 4', 'Player 5'],
    playerControllers: ['human', 'human', 'human', 'human', 'human'],
    botDifficulties: ['easy', 'easy', 'easy', 'easy', 'easy'],
    customRules: {
      winCompleteSets: DEFAULT_SETUP_RULES.winCompleteSets,
      maxHandAtEndTurn: DEFAULT_SETUP_RULES.maxHandAtEndTurn,
      maxPlaysPerTurn: DEFAULT_SETUP_RULES.maxPlaysPerTurn,
    },
  };
}

function colorLabel(color: PropertyColor): string {
  return formatPropertyColor(color);
}

function actionToCardId(action: Action): string | null {
  if (action.type === 'play_to_bank') return action.cardId;
  if (action.type === 'play_property') return action.cardId;
  if (action.type === 'play_action') return action.cardId;
  if (action.type === 'discard_card') return action.cardId;
  if (action.type === 'repay_debt') return action.cardId;
  if (action.type === 'counter_response' && action.useJustSayNo && action.cardId) return action.cardId;
  return null;
}

function actionVariantId(action: Action): string {
  return JSON.stringify(action);
}

function actionCardName(action: Action, variant: GameVariant = 'classic'): string {
  if (action.type !== 'play_action') return 'Action';
  return getCardDefinition(action.cardId, variant).name;
}

function canonicalizePaymentCards(cardIds: string[], variant: GameVariant = 'classic'): string[] {
  return [...cardIds].sort((left, right) => {
    const valueDelta = paymentCardValue(left, variant) - paymentCardValue(right, variant);
    if (valueDelta !== 0) return valueDelta;
    return left.localeCompare(right);
  });
}

function actionsEqualForLegality(left: Action, right: Action): boolean {
  return JSON.stringify(normalizeActionForComparison(left)) === JSON.stringify(normalizeActionForComparison(right));
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  if (minutes < 60) return `${minutes}m ${remainingSeconds}s`;
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return `${hours}h ${remainingMinutes}m`;
}

function multiplayerConnectionLabel(
  state: 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected',
  pushState: 'disabled' | 'unsupported' | 'connecting' | 'connected' | 'fallback',
): string {
  if (state === 'connected' && pushState === 'connected') return 'Connected (Live)';
  if (state === 'connected' && pushState === 'fallback') return 'Connected (Polling Fallback)';
  if (state === 'connected') return 'Connected';
  if (state === 'connecting') return 'Connecting';
  if (state === 'reconnecting') return 'Reconnecting';
  if (state === 'disconnected') return 'Disconnected';
  return 'Idle';
}

function parseJoinPathname(pathname: string): string | null {
  const match = pathname.match(/^\/join\/([A-Za-z0-9]{4,8})\/?$/);
  if (!match) return null;
  return match[1].toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

function gameIdentity(game: GameState): string {
  return `${game.createdAt}`;
}

function sanitizeRuleset(input: SetupViewModel['customRules']): SetupViewModel['customRules'] {
  const winCompleteSets = Number.isFinite(input.winCompleteSets) ? Math.min(5, Math.max(2, Math.round(input.winCompleteSets))) : DEFAULT_SETUP_RULES.winCompleteSets;
  const maxHandAtEndTurn = Number.isFinite(input.maxHandAtEndTurn) ? Math.min(12, Math.max(4, Math.round(input.maxHandAtEndTurn))) : DEFAULT_SETUP_RULES.maxHandAtEndTurn;
  const maxPlaysPerTurn = Number.isFinite(input.maxPlaysPerTurn) ? Math.min(6, Math.max(1, Math.round(input.maxPlaysPerTurn))) : DEFAULT_SETUP_RULES.maxPlaysPerTurn;
  return { winCompleteSets, maxHandAtEndTurn, maxPlaysPerTurn };
}

function App() {
  const [switchError, setSwitchError] = useState(() => !recoverSwitch());
  const [pendingSwitch, setPendingSwitch] = useState<GameTarget | null>(null);
  const [undoSwitch, setUndoSwitch] = useState<SavedGameSlotV1 | null>(null);
  const [sharedFinalPlay, setSharedFinalPlay] = useState(() => window.location.pathname === FINAL_PLAY_PATH);
  const [finalPlay, setFinalPlay] = useState<FinalPlay | null>(() => (
    window.location.pathname === FINAL_PLAY_PATH ? parseFinalPlay(window.location.hash) : null
  ));
  const [finalPlayRematchStatus, setFinalPlayRematchStatus] = useState<string>();
  const [finalPlayRematchPending, setFinalPlayRematchPending] = useState(false);
  const [screen, setScreen] = useState<Screen>(() => (findAutoResumeEntry(loadRecoveryEntries()) ? 'multiplayer' : 'home'));
  const [matchSettingsAnchor, setMatchSettingsAnchor] = useState<HTMLButtonElement | null>(null);
  const settingsOpen = matchSettingsAnchor !== null;
  const [savedGamesBackScreen, setSavedGamesBackScreen] = useState<SavedGamesBackScreen>('home');
  const [localGame, setLocalGame] = useState<GameState | null>(null);
  const [retryGame, setRetryGame] = useState<GameState | null>(null);
  const [retryPaused, setRetryPaused] = useState(false);
  const [practiceOrigin, setPracticeOrigin] = useState<{ state: GameState; choice: PracticeDecision; source: MatchRecordV1 } | null>(null);
  const [statsReturnId, setStatsReturnId] = useState<string>();
  const isRetry = retryGame != null;
  const game = retryGame ?? localGame;
  const setGame = isRetry ? setRetryGame : setLocalGame;
  const [winReveal, setWinReveal] = useState<WinningPlay | null>(null);
  const showWinResults = useCallback(() => {
    setWinReveal(null);
    setScreen('game_over');
  }, []);
  const [postGameSummary, setPostGameSummary] = useState<PostGameSummary | null>(null);
  const [setup, setSetup] = useState<SetupViewModel>(initialSetup);
  const [localMatchMode, setLocalMatchMode] = useState<MatchMode>('hot_seat');
  const [error, setError] = useState<string | null>(null);
  const [revealedPlayerId, setRevealedPlayerId] = useState<string | null>(null);
  const [history, setHistory] = useState<MatchRecordV1[]>(() => loadMatchHistory());
  const [lifetime, setLifetime] = useState<LifetimeStatsV1>(() => loadLifetimeStats());
  const [growthMetrics, setGrowthMetrics] = useState<GrowthMetricsV1>(() => loadGrowthMetrics());
  const [achievementState, setAchievementState] = useState<AchievementStateV1>(() => loadAchievementState());
  const [dailyChallenge, setDailyChallenge] = useState<DailyChallengeV1>(() => ensureTodayDailyChallenge(loadDailyChallenge()));
  const [recentAchievementUnlocks, setRecentAchievementUnlocks] = useState<AchievementId[]>([]);
  const [savedSlots, setSavedSlots] = useState<SavedGameSlotV1[]>(() => loadSavedGames().slots);
  const [firstGameSeen, setFirstGameSeen] = useState(firstGameOffered);
  const [firstGameTipsOn, setFirstGameTipsOn] = useState(false);
  const [hadRoom] = useState(() => loadRecoveryEntries().length > 0);
  // The last save deleted on Saved Games, kept so Undo can put it back unchanged.
  const [deletedSave, setDeletedSave] = useState<
    (PendingDeletion & ({ kind: 'slot'; slot: SavedGameSlotV1; index: number } | { kind: 'inProgress'; snapshot: SavedGameV1 })) | null
  >(null);
  // Bumped when the game in progress is deleted or restored, so the rows that show it read storage again.
  const [activeGameRevision, setActiveGameRevision] = useState(0);
  const [chooser, setChooser] = useState<PlayChooserState | null>(null);
  const [localMatch, setLocalMatch] = useState<LocalMatchOptions>(NO_MATCH_OPTIONS);
  const [localClock, setLocalClock] = useState<LocalClock | null>(null);
  const clockRef = useRef<LocalClock | null>(null);
  const clockCarryRef = useRef<{ playerId: string; remainingMs: number } | null>(null);
  const [dealing, setDealing] = useState(false);
  const [dealtGameId, setDealtGameId] = useState<number | null>(null);
  const [newUnlocks, setNewUnlocks] = useState<string[]>([]);
  const [replayView, setReplayView] = useState<{ log: GameReplayLog; returnTo: Screen; mode?: MatchMode; turnBased?: boolean; source?: MatchRecordV1; resumeIndex?: number; review?: boolean } | null>(null);
  const replayLogRef = useRef<GameReplayLog | null>(null);
  /** Log length when each undo snapshot was taken, so undo can rewind the log too. */
  const replayMarksRef = useRef<number[]>([]);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [selectedPaymentCards, setSelectedPaymentCards] = useState<string[]>([]);
  const [forcedDealSelection, setForcedDealSelection] = useState<ForcedDealPick | null>(null);
  const [showDebugActions, setShowDebugActions] = useState(false);
  const [showMultiplayerDebugActions, setShowMultiplayerDebugActions] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [shareStatus, setShareStatus] = useState<ShareStatus>(null);
  const [riskyActionConfirmation, setRiskyActionConfirmation] = useState<RiskyActionConfirmation | null>(null);
  const godMode = useGodMode();
  const [deckPick, setDeckPick] = useState<{ action: Action; mode: 'local' | 'multiplayer'; count: number; pile: string[]; variant: GameVariant } | null>(null);
  const [godModeCue, setGodModeCue] = useState<{ on: boolean; token: number } | null>(null);
  const [showRulesDrawer, setShowRulesDrawer] = useState(false);
  const [tableActionHint, setTableActionHint] = useState<TableActionHint>(null);
  const [multiplayerChatOpen, setMultiplayerChatOpen] = useState(false);
  const [multiplayerChatUnread, setMultiplayerChatUnread] = useState(0);
  const [turnSnapshots, setTurnSnapshots] = useState<GameState[]>([]);
  const [uiPreferences, setUiPreferences] = useState<UiPreferencesV1>(() => loadUiPreferencesWithParityDefaults());
  const [devSeedStatus, setDevSeedStatus] = useState<DevSeedStatus>(null);
  const postGameTitleRef = useRef<HTMLHeadingElement | null>(null);
  const finalizedMatchRef = useRef<string | null>(null);
  const devAutoSeedAttemptedRef = useRef(false);
  const coachHintMetricRef = useRef<string | null>(null);
  const multiplayerFinishedMetricRef = useRef<string | null>(null);
  const multiplayerRecordedMatchRef = useRef<string | null>(null);
  const multiplayerChatLastSeenRef = useRef(0);
  const multiplayerTypingSentRef = useRef(false);
  const multiplayerPromptContextRef = useRef<{ revision: number; signature: string } | null>(null);
  const multiplayerPromptSoftLockRef = useRef<string | null>(null);
  const deepLinkHandledRef = useRef(false);

  useEffect(() => {
    if (!localGame || isGameOver(localGame).done) return;
    try {
      saveActiveGame(localGame, localMatchMode);
    } catch {
      setError('Could not save this game. Your browser may be out of storage.');
    }
  }, [localGame, localMatchMode]);

  useEffect(() => {
    saveUiPreferences(uiPreferences);
  }, [uiPreferences]);

  useEffect(() => {
    const next = ensureTodayDailyChallenge(dailyChallenge);
    if (next.day === dailyChallenge.day) return;
    setDailyChallenge(next);
    saveDailyChallenge(next);
  }, [dailyChallenge]);

  // A page left open overnight must not keep yesterday's "Tried today".
  useEffect(() => {
    const refresh = () => setDailyChallenge((current) => ensureTodayDailyChallenge(current));
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncPreference = () => {
      setPrefersReducedMotion(query.matches);
    };
    syncPreference();
    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', syncPreference);
      return () => query.removeEventListener('change', syncPreference);
    }
    query.addListener(syncPreference);
    return () => query.removeListener(syncPreference);
  }, []);

  useEffect(() => {
    if (!tableActionHint) return undefined;
    const clearTimer = window.setTimeout(() => {
      setTableActionHint((current) => (current?.token === tableActionHint.token ? null : current));
    }, 1_120);
    return () => window.clearTimeout(clearTimer);
  }, [tableActionHint]);

  useEffect(() => {
    if (screen !== 'game_over') return;
    postGameTitleRef.current?.focus();
  }, [screen, postGameSummary?.endedAt]);

  useEffect(() => {
    setIsSharing(false);
    setShareStatus(null);
  }, [postGameSummary?.endedAt, screen]);

  const applyDevFixture = useCallback((status: Exclude<DevSeedStatus, 'already-populated' | null>) => {
    const fixture = createDevStatsFixture('medium');
    const nextHistory = structuredClone(fixture.history);
    const nextLifetime = structuredClone(fixture.lifetime);
    saveMatchHistory(nextHistory);
    saveLifetimeStats(nextLifetime);
    setHistory(nextHistory);
    setLifetime(nextLifetime);
    setDevSeedStatus(status);
  }, []);

  const recordGrowthMetric = useCallback((event: GrowthMetricEvent) => {
    const next = incrementGrowthMetric(event);
    setGrowthMetrics(next);
  }, []);

  const appendMatchRecord = useCallback((matchRecord: MatchRecordV1) => {
    const nextHistory = [matchRecord, ...loadMatchHistory()].slice(0, 50);
    saveMatchHistory(nextHistory);
    setHistory(nextHistory);
    const nextLifetime = applyMatchToLifetime(loadLifetimeStats(), matchRecord);
    saveLifetimeStats(nextLifetime);
    setLifetime(nextLifetime);
    return nextLifetime;
  }, []);

  useEffect(() => {
    if (!uiPreferences.devModeEnabled) {
      devAutoSeedAttemptedRef.current = false;
      return;
    }
    if (devAutoSeedAttemptedRef.current) return;
    devAutoSeedAttemptedRef.current = true;
    if (history.length > 0) return;
    applyDevFixture('seeded');
  }, [applyDevFixture, history.length, uiPreferences.devModeEnabled]);

  const prompt = useMemo(() => (game ? getNextPrompt(game) : null), [game]);
  const homeActiveGame = useMemo(() => {
    if (screen !== 'home' && !(screen === 'saved_games' && savedGamesBackScreen === 'home')) return null;
    const saved = loadActiveGame();
    return saved ? { players: saved.gameState.players.map((player) => player.name), turn: saved.gameState.turnCount, variant: saved.gameState.variant, state: saved.gameState } : null;
    // activeGameRevision isn't read here: bumping it makes this read storage again after a delete or Undo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, savedGamesBackScreen, activeGameRevision]);
  const homePanel = useMemo(() => (screen === 'home'
    ? selectHomePanel({ activeGame: homeActiveGame?.state ?? null, history, daily: dailyChallenge, dailyEnabled: uiPreferences.experimental.dailyChallenges })
    : null), [screen, homeActiveGame, history, dailyChallenge, uiPreferences.experimental.dailyChallenges]);
  const dailyBestWin = useMemo(() => bestDailyWin(dailyChallenge, history), [dailyChallenge, history]);
  const displayedDaily = { ...dailyChallenge, bestWinTurnCount: dailyBestWin };
  const currentGameId = game ? gameIdentity(game) : null;
  const isPaused = isRetry ? retryPaused : Boolean(game && uiPreferences.gamePaused && uiPreferences.pausedGameId === currentGameId);
  const reduceCelebrationEffects = uiPreferences.reducedEffects;
  const celebrationEnabled = Boolean(postGameSummary && !prefersReducedMotion && !reduceCelebrationEffects);
  const cardFeedbackPolished = releaseExperience.cardFeedback;
  const { emitFeedback } = useFeedback({
    soundEnabled: uiPreferences.soundEnabled,
    hapticsEnabled: uiPreferences.hapticsEnabled,
  });
  const runtimeFeatureFlags = useMemo(() => resolveMultiplayerFeatureFlags(), []);
  const multiplayerPushEnabled = uiPreferences.experimental.multiplayerPushEnabled && runtimeFeatureFlags.multiplayerPushEnabled;
  const multiplayerReactionsEnabled = uiPreferences.experimental.multiplayerReactionsEnabled && runtimeFeatureFlags.multiplayerReactionsEnabled;
  const multiplayerReconnectDebugEnabled = runtimeFeatureFlags.mpReconnectDebugEnabled;
  const {
    apiBase: multiplayerApiBase,
    isLocalDevApi: multiplayerIsLocalDevApi,
    playerName: multiplayerPlayerName,
    setPlayerName: setMultiplayerPlayerName,
    joinCode: multiplayerJoinCode,
    setJoinCode: setMultiplayerJoinCode,
    session: multiplayerSession,
    roomView: multiplayerRoomView,
    loading: multiplayerLoading,
    checkpointLoading: multiplayerCheckpointLoading,
    error: multiplayerError,
    errorCode: multiplayerErrorCode,
    recoveryNotice: multiplayerRecoveryNotice,
    recoveryEntry: multiplayerRecoveryEntry,
    connectionState: multiplayerConnectionState,
    connectionUiState: multiplayerConnectionUiState,
    pushState: multiplayerPushState,
    transportMode: multiplayerTransportMode,
    reconnectDiagnostics: multiplayerReconnectDiagnostics,
    hostChangeNotice: multiplayerHostChangeNotice,
    clearHostChangeNotice: clearMultiplayerHostChangeNotice,
    clearRecoveryNotice: clearMultiplayerRecoveryNotice,
    isHost: multiplayerIsHost,
    healthOk: multiplayerHealthOk,
    hostRoom: hostMultiplayerRoom,
    watchRoom: watchMultiplayerGame,
    openTurnRoom: openTurnMultiplayerRoom,
    setRoomOptions: setMultiplayerRoomOptions,
    manageBots: manageMultiplayerBots,
    renameSelf: renameMultiplayerSelf,
    joinRoom: joinMultiplayerRoom,
    startMatch: startMultiplayerMatch,
    runAction: runMultiplayerAction,
    peekDrawPile: peekMultiplayerDrawPile,
    setReady: setMultiplayerReadyState,
    setRoomPreset: setMultiplayerRoomPreset,
    setRoomVariant: setMultiplayerRoomVariant,
    rematchMatch: rematchMultiplayerMatch,
    sendReaction: sendMultiplayerReactionAction,
    sendChatMessage: sendMultiplayerChatMessageAction,
    setTyping: setMultiplayerTypingIndicator,
    pauseMatch: pauseMultiplayerMatch,
    resumeMatch: resumeMultiplayerMatch,
    undoLastAction: undoMultiplayerAction,
    resetTurn: resetMultiplayerTurn,
    saveCheckpoint: saveMultiplayerCheckpoint,
    loadCheckpoint: loadMultiplayerCheckpoint,
    deleteCheckpoint: deleteMultiplayerCheckpoint,
    exitRoom: exitMultiplayerRoom,
    leaveRoom: leaveMultiplayerRoom,
    refreshRoom: refreshMultiplayerRoom,
    reconnectSession: retryMultiplayerSeat,
    resumeStoredRoom: resumeStoredMultiplayerRoom,
    forgetStoredRoom: forgetStoredMultiplayerRoom,
    setError: setMultiplayerError,
  } = useMultiplayerRoom({
    enabled: screen === 'multiplayer',
    pushEnabled: multiplayerPushEnabled,
    reactionsEnabled: multiplayerReactionsEnabled,
    onMetricEvent: recordGrowthMetric,
  });
  const showMultiplayerDevStatus = import.meta.env.DEV || multiplayerIsLocalDevApi;

  useEffect(() => {
    if (deepLinkHandledRef.current) return;
    deepLinkHandledRef.current = true;
    if (typeof window === 'undefined') return;
    const joinCodeFromPath = parseJoinPathname(window.location.pathname);
    if (!joinCodeFromPath) return;
    setMultiplayerJoinCode(joinCodeFromPath);
    setMultiplayerError(null);
    setScreen('multiplayer');
    recordGrowthMetric('multiplayer_deep_link_opened');
  }, [recordGrowthMetric, setMultiplayerError, setMultiplayerJoinCode]);

  const multiplayerChatSessionKey = `${multiplayerSession?.roomCode ?? ''}:${multiplayerSession?.playerId ?? ''}`;

  useEffect(() => {
    if (screen === 'multiplayer' && multiplayerChatSessionKey.length > 1) {
      setMultiplayerChatOpen(false);
      setMultiplayerChatUnread(0);
      multiplayerChatLastSeenRef.current = 0;
      multiplayerTypingSentRef.current = false;
      return;
    }
    if (screen === 'multiplayer') return;
    setMultiplayerChatOpen(false);
    setMultiplayerChatUnread(0);
    multiplayerChatLastSeenRef.current = 0;
    multiplayerTypingSentRef.current = false;
  }, [multiplayerChatSessionKey, screen]);

  useEffect(() => {
    if (!game || !prompt) {
      if (turnSnapshots.length > 0) setTurnSnapshots([]);
      return;
    }
    if (turnSnapshots.length === 0) return;
    if (!shouldRetainTurnSnapshots(game, prompt.playerId)) {
      setTurnSnapshots([]);
    }
  }, [game, prompt, turnSnapshots.length]);

  const legalActions = useMemo(() => {
    if (!game || !prompt) return [];
    return getLegalActions(game, prompt.playerId);
  }, [game, prompt]);
  const promptPlayerState = useMemo(
    () => (game && prompt ? game.players.find((player) => player.id === prompt.playerId) ?? null : null),
    [game, prompt],
  );
  const isBotPromptPlayer = promptPlayerState?.controller === 'bot';
  const humanTurn = Boolean(game && game.players[game.currentPlayerIndex]?.controller !== 'bot' && !isBotPromptPlayer);
  // With a single human there is nobody to hide the hand from.
  const soleHumanSeat = Boolean(game && game.players.filter((player) => player.controller !== 'bot').length === 1);
  const activeRevealedPlayerId = soleHumanSeat && prompt && !isBotPromptPlayer ? prompt.playerId : revealedPlayerId;
  const shouldShowShield = Boolean(game && prompt && !isBotPromptPlayer && !isGameOver(game).done && activeRevealedPlayerId !== prompt.playerId);
  const coachHint = useMemo(() => {
    if (!game || !prompt) return null;
    if (!uiPreferences.experimental.aiCoach) return null;
    if (!humanTurn) return null;
    if (legalActions.length === 0) return null;
    return buildCoachHint(game, prompt.playerId, legalActions, uiPreferences.hardCoach ? 'hard' : 'easy');
  }, [game, humanTurn, legalActions, prompt, uiPreferences.experimental.aiCoach, uiPreferences.hardCoach]);
  const unlockedAchievements = useMemo(() => getUnlockedAchievementIds(achievementState), [achievementState]);

  useEffect(() => {
    if (isRetry || !coachHint || !game || !prompt) return;
    const signature = `${game.updatedAt}:${prompt.playerId}`;
    if (coachHintMetricRef.current === signature) return;
    coachHintMetricRef.current = signature;
    recordGrowthMetric('coach_hint_viewed');
  }, [coachHint, game, isRetry, prompt, recordGrowthMetric]);

  const playerNameById = useCallback((playerId: string): string => {
    if (!game) return playerId;
    return game.players.find((player) => player.id === playerId)?.name ?? playerId;
  }, [game]);

  const describeCardAction = useCallback((action: Action): string => {
    if (action.type === 'play_to_bank') {
      const def = getCardDefinition(action.cardId, game?.variant ?? 'classic');
      return `Bank as $${def.moneyValue ?? def.value}`;
    }

    if (action.type === 'play_property') {
      return `Play to ${colorLabel(action.color)}${action.setId ? ` set ${action.setId}` : ''}`;
    }

    if (action.type === 'play_action') {
      const targetName = action.targetPlayerId ? playerNameById(action.targetPlayerId) : null;
      if (action.color && targetName) return `Use on ${targetName} (${colorLabel(action.color)} rent)`;
      if (targetName) return `Use on ${targetName}`;
      if (action.color) return `Charge rent on ${colorLabel(action.color)}`;
      return `Play ${getCardDefinition(action.cardId, game?.variant ?? 'classic').name}`;
    }

    if (action.type === 'counter_response' && action.useJustSayNo) {
      return 'Play Just Say No';
    }

    if (action.type === 'discard_card') return 'Discard';

    if (action.type === 'repay_debt') {
      return action.creditorPlayerId ? `Repay ${playerNameById(action.creditorPlayerId)}` : 'Repay debt';
    }

    return 'Play card';
  }, [game?.variant, playerNameById]);

  const cardActionVariants = useMemo(() => {
    const variants = new Map<string, CardActionVariant[]>();
    collapseShackPlacements(legalActions).forEach((item, index) => {
      const cardId = actionToCardId(item.action);
      if (!cardId) return;
      const option: CardActionVariant = {
        id: `${actionVariantId(item.action)}-${index}`,
        label: describeCardAction(item.action),
        description: uiPreferences.experimental.contextualActionPreviews ? item.previewText : undefined,
        action: item.action,
        requiresConfirmation: item.requiresConfirmation,
        riskLevel: item.riskLevel,
        previewText: item.previewText,
      };
      const existing = variants.get(cardId) ?? [];
      existing.push(option);
      variants.set(cardId, existing);
    });
    return variants;
  }, [describeCardAction, legalActions, uiPreferences.experimental.contextualActionPreviews]);

  const playableCardIds = useMemo(() => new Set(cardActionVariants.keys()), [cardActionVariants]);

  const contextualActions = useMemo(
    () => legalActions.filter((item) => !actionToCardId(item.action)),
    [legalActions],
  );
  const isMandatoryPrompt = Boolean(
    prompt && (prompt.kind === 'payment' || prompt.kind === 'debt' || prompt.kind === 'selection' || prompt.kind === 'response' || prompt.kind === 'discard'),
  );
  const maxPlaysPerTurn = maxPlaysPerTurnFor(game);
  const maxHandAtEndTurn = maxHandAtEndTurnFor(game);
  const mainPhaseExhausted = Boolean(
    game && prompt?.kind === 'main' && game.turn.phase === 'action' && game.turn.playsUsed >= maxPlaysPerTurn && !game.pending,
  );
  const discardOverLimitCount = useMemo(() => {
    if (!game || !prompt || prompt.kind !== 'discard') return 0;
    const activePlayer = game.players.find((player) => player.id === prompt.playerId);
    if (!activePlayer) return 0;
    return Math.max(activePlayer.hand.length - maxHandAtEndTurn, 0);
  }, [game, maxHandAtEndTurn, prompt]);

  useEffect(() => {
    if (screen !== 'game' || winReveal || settingsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea' || target?.isContentEditable) return;
      if (event.key.toLowerCase() === 'r' && shouldShowShield && prompt && !isPaused) {
        event.preventDefault();
        setRevealedPlayerId(prompt.playerId);
      }
      if (event.key.toLowerCase() === 'k' && !isPaused) {
        event.preventDefault();
        setShowRulesDrawer((prev) => !prev);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isPaused, prompt, screen, settingsOpen, shouldShowShield, winReveal]);
  const turnStatusText = useMemo(() => {
    if (!prompt) return '';
    const localCounterPending = game?.pending?.kind === 'counter' ? game.pending.payload : null;
    if (prompt.kind === 'response' && game && localCounterPending) {
      const awaitingPlayer = game.players.find((player) => player.id === localCounterPending.awaitingPlayerId);
      const currentPlayer = game.players[game.currentPlayerIndex];
      if (awaitingPlayer && currentPlayer.id === localCounterPending.sourcePlayerId && awaitingPlayer.id !== currentPlayer.id) {
        return `Waiting for ${awaitingPlayer.name} to respond to your action.`;
      }
      if (awaitingPlayer) {
        return `Waiting for ${awaitingPlayer.name} to respond.`;
      }
    }
    if (prompt.kind === 'discard') {
      return discardOverLimitCount > 0
        ? `Discard ${discardOverLimitCount} card${discardOverLimitCount === 1 ? '' : 's'} to end turn.`
        : 'Discard step complete. You can pass turn.';
    }
    if (prompt.kind === 'payment' || prompt.kind === 'response' || prompt.kind === 'selection') return prompt.text;
    if (prompt.kind === 'draw') return 'Draw to start the turn.';
    if (mainPhaseExhausted) return `${maxPlaysPerTurn}/${maxPlaysPerTurn} plays used. Pass turn or use non-play actions.`;
    return 'Play cards from hand or pass turn.';
  }, [discardOverLimitCount, game, mainPhaseExhausted, maxPlaysPerTurn, prompt]);

  const multiplayerGame = screen === 'multiplayer' ? (multiplayerRoomView?.gameState ?? null) : null;
  // A finished room works like a lobby, for whoever has left the results behind.
  // Tied to the game they left, so the next game's results show up by themselves.
  const [lobbyAfterGame, setLobbyAfterGame] = useState<number | null>(null);
  const localFinalPlay = useMemo(() => game ? getFinalPlay(game) : null, [game]);
  const onlineFinalPlay = useMemo(() => multiplayerGame && multiplayerRoomView?.role !== 'spectator'
    ? getFinalPlay(multiplayerGame, true)
    : null, [multiplayerGame, multiplayerRoomView?.role]);
  const backInLobby = multiplayerRoomView?.status === 'finished' && multiplayerGame?.createdAt === lobbyAfterGame;
  const multiplayerPrompt = useMemo(
    () => (multiplayerGame ? getNextPrompt(multiplayerGame) : null),
    [multiplayerGame],
  );
  const multiplayerLegalActions = useMemo(() => multiplayerRoomView?.legalActions ?? [], [multiplayerRoomView?.legalActions]);
  const multiplayerContextualActions = useMemo(
    () => multiplayerLegalActions.filter((item) => !actionToCardId(item.action)),
    [multiplayerLegalActions],
  );
  const multiplayerCardActionVariants = useMemo(() => {
    const variants = new Map<string, CardActionVariant[]>();
    collapseShackPlacements(multiplayerLegalActions).forEach((item, index) => {
      const cardId = actionToCardId(item.action);
      if (!cardId) return;
      const option: CardActionVariant = {
        id: `${actionVariantId(item.action)}-${index}`,
        label: item.label,
        description: uiPreferences.experimental.contextualActionPreviews ? item.previewText : undefined,
        action: item.action,
        requiresConfirmation: item.requiresConfirmation,
        riskLevel: item.riskLevel,
        previewText: item.previewText,
      };
      const existing = variants.get(cardId) ?? [];
      existing.push(option);
      variants.set(cardId, existing);
    });
    return variants;
  }, [multiplayerLegalActions, uiPreferences.experimental.contextualActionPreviews]);
  const multiplayerPlayableCardIds = useMemo(
    () => new Set(multiplayerCardActionVariants.keys()),
    [multiplayerCardActionVariants],
  );
  const multiplayerIsMandatoryPrompt = Boolean(
    multiplayerPrompt
      && (multiplayerPrompt.kind === 'payment'
        || multiplayerPrompt.kind === 'debt'
        || multiplayerPrompt.kind === 'selection'
        || multiplayerPrompt.kind === 'response'
        || multiplayerPrompt.kind === 'discard'),
  );
  // The server's clock and this device's rarely agree, so deadlines are shifted onto this one.
  const multiplayerServerTime = multiplayerRoomView?.serverTime;
  const multiplayerRevision = multiplayerRoomView?.revision;
  const multiplayerClockOffset = useMemo(() => {
    void multiplayerRevision;
    return multiplayerServerTime == null ? 0 : Date.now() - multiplayerServerTime;
    // The offset is measured once per room change, so it doesn't jitter with each poll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [multiplayerRevision]);
  const multiplayerSummary = useMemo(() => {
    if (!multiplayerGame || !isGameOver(multiplayerGame).done) return null;
    try {
      // Other players' hands are hidden from this seat, and nothing here shows them.
      return buildPostGameSummary({ ...multiplayerGame, players: multiplayerGame.players.map((player) => ({ ...player, hand: [] })) }, lifetime);
    } catch {
      return null;
    }
  }, [lifetime, multiplayerGame]);
  const multiplayerMaxPlaysPerTurn = maxPlaysPerTurnFor(multiplayerGame);
  const multiplayerMaxHandAtEndTurn = maxHandAtEndTurnFor(multiplayerGame);
  const multiplayerMainPhaseExhausted = Boolean(
    multiplayerGame
      && multiplayerPrompt?.kind === 'main'
      && multiplayerGame.turn.phase === 'action'
      && multiplayerGame.turn.playsUsed >= multiplayerMaxPlaysPerTurn
      && !multiplayerGame.pending,
  );
  const multiplayerDiscardOverLimitCount = useMemo(() => {
    if (!multiplayerGame || !multiplayerPrompt || multiplayerPrompt.kind !== 'discard') return 0;
    const activePlayer = multiplayerGame.players.find((player) => player.id === multiplayerPrompt.playerId);
    if (!activePlayer) return 0;
    return Math.max(activePlayer.hand.length - multiplayerMaxHandAtEndTurn, 0);
  }, [multiplayerGame, multiplayerMaxHandAtEndTurn, multiplayerPrompt]);
  const multiplayerPromptPlayerName = useMemo(() => {
    if (!multiplayerGame || !multiplayerPrompt) return null;
    return multiplayerGame.players.find((player) => player.id === multiplayerPrompt.playerId)?.name ?? multiplayerPrompt.playerId;
  }, [multiplayerGame, multiplayerPrompt]);
  const multiplayerTurnStatusText = useMemo(() => {
    if (!multiplayerPrompt) return '';
    const multiplayerCounterPending = multiplayerGame?.pending?.kind === 'counter' ? multiplayerGame.pending.payload : null;
    if (multiplayerPrompt.kind === 'response' && multiplayerGame && multiplayerCounterPending && multiplayerRoomView) {
      const awaitingPlayer = multiplayerGame.players.find((player) => player.id === multiplayerCounterPending.awaitingPlayerId);
      if (awaitingPlayer) {
        if (multiplayerCounterPending.sourcePlayerId === multiplayerRoomView.yourPlayerId && awaitingPlayer.id !== multiplayerRoomView.yourPlayerId) {
          return `Waiting for ${awaitingPlayer.name} to respond to your action.`;
        }
        if (awaitingPlayer.id !== multiplayerRoomView.yourPlayerId) {
          return `Waiting for ${awaitingPlayer.name} to respond.`;
        }
      }
    }
    if (multiplayerRoomView && multiplayerPrompt.playerId !== multiplayerRoomView.yourPlayerId) {
      return `Waiting for ${multiplayerPromptPlayerName ?? multiplayerPrompt.playerId} to act.`;
    }
    if (multiplayerPrompt.kind === 'discard') {
      return multiplayerDiscardOverLimitCount > 0
        ? `Discard ${multiplayerDiscardOverLimitCount} card${multiplayerDiscardOverLimitCount === 1 ? '' : 's'} to end turn.`
        : 'Discard step complete. You can pass turn.';
    }
    if (multiplayerPrompt.kind === 'payment' || multiplayerPrompt.kind === 'response' || multiplayerPrompt.kind === 'selection') {
      return multiplayerPrompt.text;
    }
    if (multiplayerPrompt.kind === 'draw') return 'Draw to start the turn.';
    if (multiplayerMainPhaseExhausted) return `${multiplayerMaxPlaysPerTurn}/${multiplayerMaxPlaysPerTurn} plays used. Pass turn or use non-play actions.`;
    return 'Play cards from hand or pass turn.';
  }, [
    multiplayerDiscardOverLimitCount,
    multiplayerGame,
    multiplayerMainPhaseExhausted,
    multiplayerMaxPlaysPerTurn,
    multiplayerPrompt,
    multiplayerPromptPlayerName,
    multiplayerRoomView,
  ]);
  const multiplayerConnectionByPlayerId = useMemo(() => {
    if (!multiplayerRoomView) return {} as Record<string, { connected: boolean; lastSeenAt: number; reconnectDeadlineMs: number }>;
    return multiplayerRoomView.players.reduce<Record<string, { connected: boolean; lastSeenAt: number; reconnectDeadlineMs: number }>>(
      (acc, player) => {
        acc[player.id] = {
          connected: player.connected,
          lastSeenAt: player.lastSeenAt,
          reconnectDeadlineMs: player.reconnectDeadlineMs,
        };
        return acc;
      },
      {},
    );
  }, [multiplayerRoomView]);
  const multiplayerDisconnectDeadlineMs = useMemo<number | null>(() => {
    if (!multiplayerRoomView) return null;
    if (
      multiplayerRoomView.roomRuntimeState !== 'paused_host_disconnect'
      && multiplayerRoomView.roomRuntimeState !== 'paused_disconnect'
    ) {
      return null;
    }
    if (multiplayerRoomView.roomRuntimeState === 'paused_host_disconnect') {
      const host = multiplayerRoomView.players.find((player) => player.id === multiplayerRoomView.hostPlayerId);
      if (host && !host.connected) return host.reconnectDeadlineMs;
    }
    const disconnectedDeadlines = multiplayerRoomView.players
      .filter((player) => !player.connected)
      .map((player) => player.reconnectDeadlineMs)
      .filter((deadline) => Number.isFinite(deadline));
    if (disconnectedDeadlines.length === 0) return null;
    return Math.min(...disconnectedDeadlines);
  }, [multiplayerRoomView]);
  const multiplayerTypingNames = useMemo(() => {
    if (!multiplayerRoomView) return [] as string[];
    const nameById = new Map(multiplayerRoomView.players.map((player) => [player.id, player.name]));
    return multiplayerRoomView.typingPlayerIds
      .filter((playerId) => playerId !== multiplayerRoomView.yourPlayerId)
      .map((playerId) => nameById.get(playerId))
      .filter((name): name is string => Boolean(name));
  }, [multiplayerRoomView]);
  const multiplayerRematchStatusText = useMemo(() => {
    if (!multiplayerRoomView || multiplayerRoomView.status !== 'finished') return null;
    if (multiplayerRoomView.canRematch) {
      return `Everyone is ready for ${getMultiplayerSessionPresetDefinition(multiplayerRoomView.presetId).label}.`;
    }
    const disconnectedPlayers = multiplayerRoomView.players.filter((player) => !player.connected);
    if (disconnectedPlayers.length > 0) {
      return `Waiting for ${disconnectedPlayers.map((player) => player.name).join(', ')} to reconnect before rematch.`;
    }
    const unreadyPlayers = multiplayerRoomView.players.filter((player) => !player.ready);
    if (unreadyPlayers.length > 0) {
      return `Waiting for ${unreadyPlayers.map((player) => player.name).join(', ')} to mark ready for the next match.`;
    }
    return 'Rematch unavailable right now.';
  }, [multiplayerRoomView]);

  useEffect(() => {
    if (screen !== 'multiplayer' || !multiplayerRoomView) return;
    const chatMessages = multiplayerRoomView.chatMessages ?? [];
    if (chatMessages.length === 0) return;
    const latestId = chatMessages[chatMessages.length - 1]?.id ?? 0;
    if (latestId <= multiplayerChatLastSeenRef.current) return;

    if (multiplayerChatOpen) {
      multiplayerChatLastSeenRef.current = latestId;
      setMultiplayerChatUnread(0);
      return;
    }

    const unseenFromOthers = chatMessages.filter((message) => (
      message.id > multiplayerChatLastSeenRef.current
      && message.playerId !== multiplayerRoomView.yourPlayerId
    )).length;
    if (unseenFromOthers > 0) {
      setMultiplayerChatUnread((count) => count + unseenFromOthers);
    }
    multiplayerChatLastSeenRef.current = latestId;
  }, [multiplayerChatOpen, multiplayerRoomView, screen]);
  const multiplayerPendingPayment = multiplayerGame?.pending?.kind === 'payment' ? multiplayerGame.pending.payload : null;
  const multiplayerPendingPaymentPlayer = useMemo(() => {
    if (!multiplayerGame || !multiplayerPendingPayment) return null;
    return multiplayerGame.players.find((player) => player.id === multiplayerPendingPayment.targetPlayerId) ?? null;
  }, [multiplayerGame, multiplayerPendingPayment]);
  const multiplayerPendingPaymentCardIds = useMemo(() => {
    if (!multiplayerPendingPaymentPlayer) return [];
    const propertyCards = (Object.keys(multiplayerPendingPaymentPlayer.properties) as PropertyColor[]).flatMap((color) =>
      multiplayerPendingPaymentPlayer.properties[color].map((entry) => entry.cardId),
    );
    const variant = multiplayerGame?.variant ?? multiplayerRoomView?.variant ?? 'classic';
    return [...multiplayerPendingPaymentPlayer.bank, ...propertyCards]
      .filter((cardId) => !(variant === 'no_mercy' && isEveryColorWild(cardId, variant)));
  }, [multiplayerGame?.variant, multiplayerPendingPaymentPlayer, multiplayerRoomView?.variant]);
  const multiplayerPaymentVariant = multiplayerGame?.variant ?? multiplayerRoomView?.variant ?? 'classic';
  const {
    cards: multiplayerSelectedPaymentCards,
    selectedTotal: multiplayerSelectedPaymentTotal,
    totalPayableValue: multiplayerTotalPayableValue,
    canSubmit: multiplayerPaymentCanSubmit,
  } = paymentSelection(multiplayerPendingPaymentCardIds, selectedPaymentCards, multiplayerPendingPayment?.amount ?? null, multiplayerPaymentVariant);
  // A bot may own the turn or be answering another player's request.
  const roomBotTurn = multiplayerGame?.players.some((player, index) =>
    (index === multiplayerGame.currentPlayerIndex || player.id === multiplayerPrompt?.playerId)
    && (player.controller === 'bot' || multiplayerRoomView?.botSeatIds?.includes(player.id))) ?? false;
  const multiplayerCoachHint = useMemo(() => {
    if (roomBotTurn || !multiplayerGame || !multiplayerPrompt || !multiplayerRoomView) return null;
    if (!uiPreferences.experimental.aiCoach) return null;
    if (multiplayerPrompt.playerId !== multiplayerRoomView.yourPlayerId) return null;
    if (multiplayerLegalActions.length === 0) return null;
    const mode = uiPreferences.experimental.aiOpponents ? 'hard' : 'easy';
    return buildCoachHint(multiplayerGame, multiplayerPrompt.playerId, multiplayerLegalActions, mode);
  }, [
    multiplayerGame,
    multiplayerLegalActions,
    multiplayerPrompt,
    multiplayerRoomView,
    roomBotTurn,
    uiPreferences.experimental.aiCoach,
    uiPreferences.experimental.aiOpponents,
  ]);
  const resetMultiplayerInteractionState = useCallback(() => {
    setChooser(null);
    setSelectedCardId(null);
    setSelectedPaymentCards([]);
    setForcedDealSelection(null);
    setRiskyActionConfirmation((current) => (current?.mode === 'multiplayer' ? null : current));
  }, []);
  const multiplayerPromptPendingSignature = useMemo(() => {
    if (!multiplayerRoomView?.started || !multiplayerGame || !multiplayerPrompt) return null;
    const pendingKind = multiplayerGame.pending?.kind ?? 'none';
    const pendingTargetPlayerId = multiplayerGame.pending?.kind === 'payment'
      ? multiplayerGame.pending.payload.targetPlayerId
      : '';
    return [
      multiplayerPrompt.playerId,
      multiplayerPrompt.kind,
      pendingKind,
      pendingTargetPlayerId,
      multiplayerGame.turn.phase,
      String(multiplayerGame.turn.playsUsed),
      String(multiplayerLegalActions.length),
    ].join('|');
  }, [multiplayerGame, multiplayerLegalActions.length, multiplayerPrompt, multiplayerRoomView?.started]);
  const multiplayerPromptSoftLockActive = useMemo(() => {
    if (screen !== 'multiplayer') return false;
    if (!multiplayerRoomView?.started || !multiplayerPrompt || !multiplayerGame) return false;
    const isMandatoryPrompt = multiplayerPrompt.kind === 'payment'
      || multiplayerPrompt.kind === 'selection'
      || multiplayerPrompt.kind === 'response'
      || multiplayerPrompt.kind === 'discard';
    if (!isMandatoryPrompt) return false;
    if (multiplayerPrompt.playerId !== multiplayerRoomView.yourPlayerId) return false;
    return multiplayerLegalActions.length === 0;
  }, [multiplayerGame, multiplayerLegalActions.length, multiplayerPrompt, multiplayerRoomView, screen]);

  useEffect(() => {
    if (screen !== 'multiplayer' || !multiplayerRoomView || !multiplayerGame) return;
    const status = isGameOver(multiplayerGame);
    if (!status.done || !status.winnerId) return;
    const signature = `${multiplayerRoomView.roomCode}:${status.winnerId}:${multiplayerRoomView.revision}`;
    if (multiplayerFinishedMetricRef.current === signature) return;
    multiplayerFinishedMetricRef.current = signature;
    recordGrowthMetric('multiplayer_match_completed');
    if (multiplayerRecordedMatchRef.current === signature) return;
    multiplayerRecordedMatchRef.current = signature;
    // Someone watching wasn't playing, so the result isn't theirs.
    if (multiplayerRoomView.role === 'spectator') return;
    const onlineRecord = buildMatchRecord(multiplayerGame, {
      mode: 'live_online',
      surface: 'multiplayer',
      presetId: multiplayerRoomView.presetId,
      roomCode: multiplayerRoomView.roomCode,
      viewerId: multiplayerRoomView.yourPlayerId,
    });
    appendMatchRecord(onlineRecord);
    if (status.winnerId !== multiplayerRoomView.yourPlayerId) emitFeedback('loss');
    const nextAchievements = applyMatchToAchievementState(loadAchievementState(), onlineRecord);
    saveAchievementState(nextAchievements);
    setAchievementState(nextAchievements);
    // Kept now, so this game can be watched from the history later.
    if (multiplayerRoomView.replayAvailable && multiplayerSession) {
      const winnerName = onlineRecord.winnerName ?? 'Nobody';
      void fetchMultiplayerReplay(multiplayerSession, multiplayerApiBase)
        .then((log) => saveReplay({
          ...log,
          id: onlineRecord.id,
          endedAt: onlineRecord.endedAt,
          title: `${winnerName} won in ${onlineRecord.turnCount} turns`,
          mode: 'live_online',
          turnBased: multiplayerRoomView.turnBased,
        }))
        .catch(() => undefined);
    }
  }, [appendMatchRecord, multiplayerApiBase, multiplayerGame, multiplayerRoomView, multiplayerSession, recordGrowthMetric, screen, emitFeedback]);

  useEffect(() => {
    const yourPlayerId = multiplayerRoomView?.yourPlayerId;
    const promptPlayerId = multiplayerPrompt?.playerId;
    const promptKind = multiplayerPrompt?.kind;
    if (screen !== 'multiplayer') return;
    if (!yourPlayerId || !promptPlayerId || !promptKind) {
      resetMultiplayerInteractionState();
      return;
    }

    const yourPrompt = promptPlayerId === yourPlayerId;
    if (!yourPrompt || promptKind !== 'main') {
      setChooser(null);
      setSelectedCardId(null);
    }

    if (multiplayerPendingPayment?.targetPlayerId !== yourPlayerId) {
      setSelectedPaymentCards([]);
    }
  }, [
    multiplayerPendingPayment?.targetPlayerId,
    multiplayerPrompt?.kind,
    multiplayerPrompt?.playerId,
    multiplayerRoomView?.yourPlayerId,
    resetMultiplayerInteractionState,
    screen,
  ]);

  useEffect(() => {
    if (screen !== 'multiplayer' || !multiplayerRoomView?.started || !multiplayerPromptPendingSignature) {
      multiplayerPromptContextRef.current = null;
      return;
    }
    const nextContext = {
      revision: multiplayerRoomView.revision,
      signature: multiplayerPromptPendingSignature,
    };
    const previousContext = multiplayerPromptContextRef.current;
    if (!previousContext) {
      multiplayerPromptContextRef.current = nextContext;
      return;
    }
    if (previousContext.revision !== nextContext.revision && previousContext.signature !== nextContext.signature) {
      resetMultiplayerInteractionState();
    }
    multiplayerPromptContextRef.current = nextContext;
  }, [
    multiplayerPromptPendingSignature,
    multiplayerRoomView?.revision,
    multiplayerRoomView?.started,
    resetMultiplayerInteractionState,
    screen,
  ]);

  useEffect(() => {
    if (!multiplayerPromptSoftLockActive || !multiplayerRoomView) {
      multiplayerPromptSoftLockRef.current = null;
      return;
    }
    const key = `${multiplayerRoomView.revision}:${multiplayerPromptPendingSignature ?? 'unknown'}`;
    if (multiplayerPromptSoftLockRef.current === key) return;
    multiplayerPromptSoftLockRef.current = key;
    setMultiplayerError('Prompt sync mismatch detected. Refreshing room state.');
    void refreshMultiplayerRoom();
  }, [
    multiplayerPromptPendingSignature,
    multiplayerPromptSoftLockActive,
    multiplayerRoomView,
    refreshMultiplayerRoom,
    setMultiplayerError,
  ]);

  useEffect(() => {
    if (screen !== 'multiplayer') return;
    if (!multiplayerRoomView?.started) return;
    if (multiplayerGame && multiplayerPrompt) return;
    setMultiplayerError('Room state was incomplete. Refreshing now.');
    void refreshMultiplayerRoom();
  }, [
    multiplayerGame,
    multiplayerPrompt,
    multiplayerRoomView?.revision,
    multiplayerRoomView?.started,
    refreshMultiplayerRoom,
    screen,
    setMultiplayerError,
  ]);

  useEffect(() => {
    if (screen === 'multiplayer') {
      if (multiplayerGame?.pending?.kind === 'forced_deal') return;
      setForcedDealSelection(null);
      return;
    }
    if (game?.pending?.kind === 'forced_deal') return;
    setForcedDealSelection(null);
  }, [game?.pending?.kind, multiplayerGame?.pending?.kind, screen]);

  const pendingPayment = game?.pending?.kind === 'payment' ? game.pending.payload : null;
  const canSaveCurrentGame = !isRetry && Boolean(game && !isGameOver(game).done);
  const pendingPaymentPlayer = useMemo(() => {
    if (!game || !pendingPayment) return null;
    return game.players.find((player) => player.id === pendingPayment.targetPlayerId) ?? null;
  }, [game, pendingPayment]);

  const pendingPaymentCardIds = useMemo(() => {
    if (!pendingPaymentPlayer) return [];
    const propertyCards = (Object.keys(pendingPaymentPlayer.properties) as PropertyColor[]).flatMap((color) =>
      pendingPaymentPlayer.properties[color].map((entry) => entry.cardId),
    );
    const variant = game?.variant ?? 'classic';
    return [...pendingPaymentPlayer.bank, ...propertyCards]
      .filter((cardId) => !(variant === 'no_mercy' && isEveryColorWild(cardId, variant)));
  }, [game?.variant, pendingPaymentPlayer]);
  const {
    cards: selectedLocalPaymentCards,
    selectedTotal: selectedPaymentTotal,
    totalPayableValue,
    canSubmit: paymentCanSubmit,
  } = paymentSelection(pendingPaymentCardIds, selectedPaymentCards, pendingPayment?.amount ?? null, game?.variant ?? 'classic');

  const openSettings = useCallback(() => {
    setScreen('settings');
    setError(null);
  }, []);

  const openMatchSettings = useCallback((button: HTMLButtonElement) => setMatchSettingsAnchor(button), []);
  const closeMatchSettings = useCallback(() => setMatchSettingsAnchor(null), []);

  const openSavedGames = useCallback((backScreen: SavedGamesBackScreen) => {
    setSavedGamesBackScreen(backScreen);
    setSavedSlots(loadSavedGames().slots);
    setScreen('saved_games');
    setError(null);
  }, []);

  const closeSavedGames = useCallback(() => {
    if (savedGamesBackScreen === 'game' && game) {
      setScreen('game');
      return;
    }
    setScreen('home');
  }, [game, savedGamesBackScreen]);

  const togglePause = useCallback(() => {
    if (!currentGameId) return;
    if (isRetry) setRetryPaused((paused) => !paused);
    else setUiPreferences((prev) => {
      if (prev.gamePaused && prev.pausedGameId === currentGameId) {
        return { ...prev, gamePaused: false, pausedGameId: null };
      }
      return { ...prev, gamePaused: true, pausedGameId: currentGameId };
    });
    setChooser(null);
    setSelectedCardId(null);
    setSelectedPaymentCards([]);
    setError(null);
  }, [currentGameId, isRetry]);

  const onToggleDevMode = useCallback((enabled: boolean) => {
    setUiPreferences((prev) => ({ ...prev, devModeEnabled: enabled }));
    if (!enabled) {
      setDevSeedStatus(null);
      devAutoSeedAttemptedRef.current = false;
      return;
    }
    devAutoSeedAttemptedRef.current = true;
    if (history.length > 0) {
      setDevSeedStatus('already-populated');
      return;
    }
    applyDevFixture('seeded');
  }, [applyDevFixture, history.length]);

  const onReseedDevData = useCallback(() => {
    applyDevFixture('reseeded');
  }, [applyDevFixture]);

  const onHostMultiplayerRoom = useCallback(async () => {
    await hostMultiplayerRoom();
  }, [hostMultiplayerRoom]);

  const onJoinMultiplayerRoom = useCallback(async () => {
    await joinMultiplayerRoom();
  }, [joinMultiplayerRoom]);

  const openGame = useCallback((target: GameTarget, discard = false) => {
    let outcome;
    try {
      outcome = switchGame(target, discard);
    } catch {
      setSwitchError(true);
      return;
    }
    if (!outcome) {
      setPendingSwitch(target);
      return;
    }
    const { gameState: nextGame, matchMode, match, log, undo } = outcome;
    setPendingSwitch(null);
    setUndoSwitch(undo);
    setSavedSlots(loadSavedGames().slots);
    setLocalMatchMode(matchMode);
    if (target.fresh && nextGame === target.gameState) {
      setDealtGameId(nextGame.createdAt);
      setUiPreferences(prev => ({ ...prev, gamePaused: false, pausedGameId: null }));
      setRecentAchievementUnlocks([]);
      setNewUnlocks([]);
      recordGrowthMetric('game_started');
    }
    finalizedMatchRef.current = null;
    // Any game at the table ends the first-game offer for good, and tips belong to one game.
    markFirstGameOffered();
    setFirstGameSeen(true);
    setFirstGameTipsOn(false);
    replayLogRef.current = log;
    replayMarksRef.current = [];
    setLocalMatch(match);
    setLocalGame(nextGame);
    setPostGameSummary(null);
    setWinReveal(null);
    setRevealedPlayerId(null);
    setScreen('game');
    setError(null);
    setChooser(null);
    setSelectedCardId(null);
    setSelectedPaymentCards([]);
    setTurnSnapshots([]);
    setForcedDealSelection(null);
    setRiskyActionConfirmation(null);
    setTableActionHint(null);
  }, [recordGrowthMetric]);

  const startGameWithPlayers = useCallback((players: PlayerConfig[], options?: { seed?: number; ruleset?: GameConfig['ruleset']; mode?: MatchMode; variant?: GameConfig['variant']; match?: LocalMatchOptions }) => {
    const config: GameConfig = { players, deckVersion: 'v1' };
    if (options?.variant === 'no_mercy') config.variant = 'no_mercy';
    if (typeof options?.seed === 'number') config.seed = options.seed;
    if (options?.ruleset) config.ruleset = options.ruleset;
    const nextGame = createGame(config);
    openGame({ gameState: nextGame, matchMode: options?.mode ?? 'hot_seat', match: options?.match ?? NO_MATCH_OPTIONS, fresh: true });
  }, [openGame]);

  const startNewGame = () => {
    const names = startingSeatNames(setup.playerNames.slice(0, setup.playerCount).map((name, index) => ({
      name,
      controller: setup.playerControllers[index] ?? 'human',
    })));
    const players: PlayerConfig[] = names.map((name, index) => ({
      id: `p${index + 1}`,
      name,
      controller: setup.playerControllers[index] ?? 'human',
      botDifficulty: setup.botDifficulties[index] ?? 'easy',
    }));
    startGameWithPlayers(players, {
      variant: setup.variant,
      ruleset: setup.variant === 'classic' && uiPreferences.experimental.customRules ? sanitizeRuleset(setup.customRules) : undefined,
      match: {
        speed: setup.speedMode === true,
        speedSeconds: setup.speedSeconds ?? DEFAULT_SPEED_SECONDS,
        series: setup.bestOf === 3 ? { bestOf: 3, wins: {}, gameNumber: 1 } : null,
      },
    });
  };

  const openHotSeatSetup = useCallback(() => {
    setScreen('setup');
    setError(null);
  }, []);

  const startPracticeGame = useCallback((variant: GameVariant = 'classic', botDifficulty: BotDifficulty = 'easy') => {
    setSetup((prev) => ({
      ...prev,
      playerCount: 2,
      playerNames: ['You', 'House Bot', prev.playerNames[2] ?? 'Player 3', prev.playerNames[3] ?? 'Player 4', prev.playerNames[4] ?? 'Player 5'],
      playerControllers: ['human', 'bot', prev.playerControllers[2] ?? 'human', prev.playerControllers[3] ?? 'human', prev.playerControllers[4] ?? 'human'],
      botDifficulties: ['easy', botDifficulty, prev.botDifficulties[2] ?? 'easy', prev.botDifficulties[3] ?? 'easy', prev.botDifficulties[4] ?? 'easy'],
    }));
    startGameWithPlayers([
      { id: 'p1', name: 'You', controller: 'human', botDifficulty: 'easy' },
      { id: 'p2', name: 'House Bot', controller: 'bot', botDifficulty },
    ], { mode: 'practice', variant });
  }, [startGameWithPlayers]);

  const startDailyChallengeMatch = useCallback(() => {
    const challenge = ensureTodayDailyChallenge(dailyChallenge);
    if (challenge !== dailyChallenge) {
      setDailyChallenge(challenge);
      saveDailyChallenge(challenge);
    }
    startGameWithPlayers([
      { id: 'p1', name: 'You', controller: 'human', botDifficulty: 'easy' },
      { id: 'p2', name: 'Daily Rival', controller: 'bot', botDifficulty: 'easy' },
    ], { seed: challenge.seed, mode: 'daily_challenge' });
  }, [dailyChallenge, startGameWithPlayers]);

  const endFirstGameTips = useCallback(() => setFirstGameTipsOn(false), []);
  const dismissFirstGame = () => { markFirstGameOffered(); setFirstGameSeen(true); };
  const startFirstGame = () => {
    dismissFirstGame();
    setShowRulesDrawer(false);
    startPracticeGame('classic', 'easy');
    setFirstGameTipsOn(true);
  };
  if (firstGameTipsOn && screen !== 'game') setFirstGameTipsOn(false);
  // Saves, history or an online room mean this player isn't new. That is remembered, so deleting
  // them later doesn't bring the offer back.
  const newPlayer = shouldOfferFirstGame({
    offered: false,
    activeGame: Boolean(homeActiveGame),
    savedGames: savedSlots.length,
    finishedGames: history.length + Object.keys(lifetime.players).length,
    hasRoom: hadRoom || Boolean(multiplayerRecoveryEntry),
  });
  if (!newPlayer && !firstGameSeen) setFirstGameSeen(true);
  useEffect(() => {
    if (firstGameSeen) markFirstGameOffered();
  }, [firstGameSeen]);
  const offerFirstGame = newPlayer && !firstGameSeen;

  // An older autosave or manual slot keeps the goal for the day it was dealt.
  const localDailyGoal = game && !isRetry && localMatchMode === 'daily_challenge'
    ? ensureTodayDailyChallenge(dailyChallenge, game.createdAt).targetTurns
    : undefined;

  const isCurrentDaily = game && localDailyGoal !== undefined && todayDay(game.createdAt) === todayDay();
  const postGameDailyOutcome = postGameSummary && localDailyGoal !== undefined ? {
    reachedGoal: Boolean(game?.players.some((player) => player.id === postGameSummary.winnerId && player.controller !== 'bot'))
      && postGameSummary.turnCount <= localDailyGoal,
    targetTurns: localDailyGoal,
    attempts: isCurrentDaily ? dailyChallenge.attempts : undefined,
    bestWinTurnCount: isCurrentDaily ? dailyBestWin : undefined,
    isToday: Boolean(isCurrentDaily),
  } : undefined;

  const resumeGame = () => {
    const saved = loadActiveGame();
    if (!saved) {
      setError('No active saved game found.');
      return;
    }
    setLocalMatchMode(saved.matchMode ?? 'hot_seat');
    if (isGameOver(saved.gameState).done) {
      const loadedLifetime = loadLifetimeStats();
      setLifetime(loadedLifetime);
      setLocalGame(saved.gameState);
      setPostGameSummary(buildPostGameSummary(saved.gameState, loadedLifetime));
      setScreen('game_over');
      setError(null);
      clearActiveGame();
      return;
    }
    openGame({ ...saved, resume: true });
  };

  const loadSavedSlotGame = (slotId: string) => {
    const slot = loadSavedGameSlot(slotId);
    if (!slot) {
      setError('Saved slot no longer exists.');
      return;
    }
    if (isGameOver(slot.gameState).done) {
      setLocalMatchMode(slot.matchMode ?? 'hot_seat');
      const loadedLifetime = loadLifetimeStats();
      setLifetime(loadedLifetime);
      setLocalGame(slot.gameState);
      setPostGameSummary(buildPostGameSummary(slot.gameState, loadedLifetime));
      setScreen('game_over');
      setError(null);
      return;
    }
    openGame(slot.parked ? { ...slot, exchangeId: slot.id } : slot);
  };

  const saveCurrentToNewSlot = () => {
    if (!game || isGameOver(game).done) return;
    try {
      const next = upsertSavedGameSlot({
        name: autoSlotName(game), match: localMatch, log: replayLogRef.current,
        gameState: game,
        matchMode: localMatchMode,
      });
      setSavedSlots(next.slots);
      setError(null);
    } catch (slotError) {
      if (slotError instanceof Error && slotError.message === 'save_slots_full') {
        setError('All 5 save slots are full. Overwrite an existing slot.');
        return;
      }
      setError('Could not save the current game.');
    }
  };

  const saveCurrentToExistingSlot = (slotId: string) => {
    if (!game || isGameOver(game).done) return;
    if (typeof window !== 'undefined') {
      const confirmed = window.confirm('Overwrite this saved slot with the current game?');
      if (!confirmed) return;
    }
    const existing = savedSlots.find((slot) => slot.id === slotId);
    const next = upsertSavedGameSlot({
      id: slotId,
      name: existing?.name ?? autoSlotName(game), match: localMatch, log: replayLogRef.current,
      gameState: game,
      matchMode: localMatchMode,
    });
    setSavedSlots(next.slots);
    forgetSwitch(slotId);
    setError(null);
  };

  // Once the player changes the slot themselves, Undo no longer applies to it.
  const forgetSwitch = (slotId: string) => setUndoSwitch((slot) => (slot?.id === slotId ? null : slot));

  const renameSavedSlot = (slotId: string) => {
    const target = savedSlots.find((slot) => slot.id === slotId);
    if (!target || typeof window === 'undefined') return;
    const nextName = window.prompt('Rename saved slot', target.name);
    if (!nextName) return;
    const next = renameSavedGameSlot(slotId, nextName);
    setSavedSlots(next.slots);
    forgetSwitch(slotId);
    setError(null);
  };

  // Deleting is immediate and offers Undo, so there's no "Are you sure?" dialog.
  const removeSavedSlot = (slotId: string) => {
    const before = loadSavedGames().slots;
    const index = before.findIndex((slot) => slot.id === slotId);
    if (index < 0) return;
    const slot = before[index];
    const next = deleteSavedGameSlot(slotId);
    setSavedSlots(next.slots);
    forgetSwitch(slotId);
    setDeletedSave({ kind: 'slot', id: `slot:${slot.id}:${Date.now()}`, label: slot.name, slot, index });
    setError(null);
  };

  const deleteGameInProgress = () => {
    const snapshot = loadActiveGame();
    if (!snapshot) return;
    clearActiveGame();
    setActiveGameRevision((revision) => revision + 1);
    const label = `${snapshot.gameState.variant === 'no_mercy' ? 'No Mercy' : 'Classic'} Game`;
    setDeletedSave({ kind: 'inProgress', id: `active:${snapshot.timestamp}:${Date.now()}`, label, snapshot });
    setError(null);
  };

  const undoDelete = () => {
    if (!deletedSave) return;
    if (deletedSave.kind === 'inProgress') {
      restoreActiveGame(deletedSave.snapshot);
      setActiveGameRevision((revision) => revision + 1);
    } else {
      const restored = restoreSavedGameSlot(deletedSave.slot, deletedSave.index);
      if (!restored) {
        setError(`All ${MAX_SAVED_GAME_SLOTS} slots are full now, so ${deletedSave.label} can't come back.`);
        setDeletedSave(null);
        return;
      }
      setSavedSlots(restored.slots);
    }
    setDeletedSave(null);
    setError(null);
  };
  const dismissUndo = useCallback(() => setDeletedSave(null), []);

  useEffect(() => {
    if (screen !== 'saved_games') setDeletedSave(null);
  }, [screen]);

  const finalizeIfGameOver = useCallback((previousState: GameState, nextState: GameState) => {
    const status = isGameOver(nextState);
    if (!status.done || !status.winnerId) return;
    const matchId = `${nextState.createdAt}-${nextState.updatedAt}`;
    if (finalizedMatchRef.current === `final:${matchId}`) return;
    finalizedMatchRef.current = `final:${matchId}`;
    const matchRecord = buildMatchRecord(nextState, {
      mode: localMatchMode,
      surface: 'local',
    });
    // A checkpoint of a game already counted can be finished again, but never counts twice.
    const counted = loadMatchHistory().some(record => record.surface === 'local' && record.startedAt === nextState.createdAt);
    const nextLifetime = counted ? loadLifetimeStats() : appendMatchRecord(matchRecord);
    const previousAchievementState = loadAchievementState();
    const nextAchievementState = counted ? previousAchievementState : applyMatchToAchievementState(previousAchievementState, matchRecord);
    saveAchievementState(nextAchievementState);
    setAchievementState(nextAchievementState);
    setNewUnlocks(newlyUnlocked(previousAchievementState.counters, nextAchievementState.counters));
    if (replayLogRef.current) {
      const winnerName = nextState.players.find((player) => player.id === status.winnerId)?.name ?? 'Nobody';
      saveReplay({
        ...replayLogRef.current,
        id: matchId,
        endedAt: nextState.updatedAt,
        title: `${winnerName} won in ${nextState.turnCount} turns`,
        mode: localMatchMode,
      });
    }
    saveActiveReplay(null);
    setLocalMatch((current) => {
      const series = current.series;
      if (!series || series.winnerId) return current;
      const wins = { ...series.wins, [status.winnerId as string]: (series.wins[status.winnerId as string] ?? 0) + 1 };
      return { ...current, series: { ...series, wins, winnerId: wins[status.winnerId as string] > series.bestOf / 2 ? status.winnerId : undefined } };
    });
    setRecentAchievementUnlocks(getNewAchievementUnlocks(previousAchievementState, nextAchievementState));
    const challengeForToday = ensureTodayDailyChallenge(loadDailyChallenge());
    const nextChallenge = counted ? challengeForToday : applyMatchToDailyChallenge(challengeForToday, matchRecord);
    saveDailyChallenge(nextChallenge);
    setDailyChallenge(nextChallenge);
    setPostGameSummary(buildPostGameSummary(nextState, nextLifetime));
    setRevealedPlayerId(null);
    setChooser(null);
    setSelectedCardId(null);
    setSelectedPaymentCards([]);
    setTurnSnapshots([]);
    if (nextState.players.find((player) => player.id === status.winnerId)?.controller === 'bot') emitFeedback('loss');
    const reveal = winningPlay(previousState, nextState);
    if (reveal) setWinReveal(reveal);
    else setScreen('game_over');
    clearActiveGame();
    if (!counted) recordGrowthMetric('game_completed');
  }, [appendMatchRecord, localMatchMode, recordGrowthMetric, emitFeedback]);

  const runAction = useCallback((action: Action, automated = false) => {
    if (!game || isPaused || isGameOver(game).done) return;
    const ownMove = !automated && humanTurn && game.players[game.currentPlayerIndex]?.id === action.playerId;
    const shouldSnapshot = ownMove && isReversibleActionType(action.type) && prompt?.playerId === action.playerId;
    const snapshotBeforeAction = shouldSnapshot ? structuredClone(game) : null;
    const result = applyAction(game, action);
    if (result.error) {
      setError(result.error.message);
      emitFeedback('error');
      return;
    }
    recordMatchAction(result.state, action, result.events, automated);
    const byBot = automated && game.players.find((player) => player.id === action.playerId)?.controller === 'bot';
    const cue = action.type === 'counter_response' && action.useJustSayNo ? 'block'
      : action.type === 'pay_request' && action.cards.length ? 'pay'
      : cardFeedbackPolished && action.type === 'play_to_bank' ? 'tap' : 'success';
    emitFeedback(byBot ? 'bot' : cue);
    setError(null);
    const previousPromptPlayerId = prompt?.playerId ?? null;
    const nextPromptPlayerId = getNextPrompt(result.state).playerId;
    if (previousPromptPlayerId && previousPromptPlayerId !== nextPromptPlayerId) {
      setRevealedPlayerId(null);
    }
    if (snapshotBeforeAction) {
      setTurnSnapshots((prev) => appendTurnSnapshot(prev, snapshotBeforeAction));
      if (!isRetry) replayMarksRef.current.push(replayLogRef.current?.actions.length ?? 0);
    }
    // Every draw is logged with the cards it took, so a chosen draw looks like any other in the replay.
    if (!isRetry) replayLogRef.current?.actions.push(actionAsRecorded(game, result.state, action));
    if (!ownMove || game.turnCount !== result.state.turnCount || !shouldRetainTurnSnapshots(result.state, nextPromptPlayerId)
      || (game && actionRevealedDeckCards(game, result.state, action.type))) {
      setTurnSnapshots([]);
      if (!isRetry) replayMarksRef.current = [];
    }
    if (!isRetry) saveActiveReplay(replayLogRef.current);
    setChooser(null);
    setSelectedCardId(null);
    setSelectedPaymentCards([]);
    setRiskyActionConfirmation(null);
    if (
      action.type === 'play_to_bank'
      || action.type === 'play_property'
      || action.type === 'discard_card'
      || action.type === 'move_wild'
    ) {
      setTableActionHint({
        token: Date.now(),
        action,
        source: 'local',
      });
    }
    setGame(result.state);
    if (!isRetry) finalizeIfGameOver(game, result.state);
    else if (practiceOrigin && isGameOver(result.state).done && result.state.winnerId) {
      savePracticeResult({
        matchId: practiceOrigin.source.id,
        decision: practiceLabel(practiceOrigin.choice),
        won: result.state.players.some((player) => player.id === result.state.winnerId && player.controller === 'human'),
      });
    }
  }, [cardFeedbackPolished, emitFeedback, finalizeIfGameOver, game, humanTurn, isPaused, isRetry, practiceOrigin, prompt, setGame]);

  const queueRiskyAction = (
    action: Action,
    mode: 'local' | 'multiplayer',
    source?: Partial<Pick<RiskyActionConfirmation, 'riskLevel' | 'previewText'>> & { requiresConfirmation?: boolean },
  ): boolean => {
    if (!uiPreferences.confirmRiskyActions) return false;
    if (action.type !== 'play_action') return false;
    const highImpactActionKinds = new Set(['rent', 'rent_wild', 'debt_collector', 'sly_deal', 'forced_deal', 'deal_breaker']);
    const variant = mode === 'multiplayer'
      ? multiplayerGame?.variant ?? multiplayerRoomView?.variant ?? 'classic'
      : game?.variant ?? 'classic';
    const cardDef = getCardDefinition(action.cardId, variant);
    const kind = cardDef.actionKind ?? null;
    const shouldConfirm = source ? Boolean(source.requiresConfirmation) : kind != null && highImpactActionKinds.has(kind);
    if (!shouldConfirm) return false;
    setRiskyActionConfirmation({
      action,
      mode,
      label: actionCardName(action, variant),
      riskLevel: source?.riskLevel ?? (kind === 'forced_deal' || kind === 'deal_breaker' ? 'high' : 'medium'),
      previewText:
        source?.previewText ??
        (kind === 'deal_breaker'
          ? 'This can steal an opponent complete set.'
          : kind === 'forced_deal'
            ? 'This swaps properties and can shift both players progress.'
            : kind === 'sly_deal'
              ? 'This steals a property from an opponent.'
              : kind === 'debt_collector'
                ? 'This demands payment from the selected opponent.'
                : 'This can trigger a high-impact rent payment sequence.'),
    });
    return true;
  };

  const runActionWithConfirmation = (
    action: Action,
    source?: LegalAction,
    options?: { skipConfirmation?: boolean },
  ) => {
    if (isPaused) return;
    if (openDeckPicker(action, 'local')) return;
    if (
      !options?.skipConfirmation
      && queueRiskyAction(
        action,
        'local',
        source
          ? {
              requiresConfirmation: source.requiresConfirmation,
              riskLevel: source.riskLevel,
              previewText: source.previewText,
            }
          : undefined,
      )
    ) {
      return;
    }
    runAction(action);
  };

  const runMultiplayerActionByPayload = useCallback(async (action: Action) => {
    if (!multiplayerRoomView) return;
    // The room advertises a capped set of examples. The authoritative engine validates a
    // custom payment, so a legal user-picked combination need not be one of those examples.
    const index = multiplayerRoomView.legalActions.findIndex((item) => action.type === 'pay_request'
      ? item.action.type === 'pay_request' && item.action.playerId === action.playerId
      : actionsEqualForLegality(item.action, action));
    if (index < 0) {
      await refreshMultiplayerRoom();
      setMultiplayerError('That action is no longer available. Check the updated table and try again.');
      return;
    }
    if (
      action.type === 'play_to_bank'
      || action.type === 'play_property'
      || action.type === 'discard_card'
      || action.type === 'move_wild'
    ) {
      setTableActionHint({
        token: Date.now(),
        action,
        source: 'multiplayer',
      });
    }
    await runMultiplayerAction(index, action.type === 'pay_request' || ('pick' in action && action.pick !== undefined) ? action : undefined);
  }, [multiplayerRoomView, refreshMultiplayerRoom, runMultiplayerAction, setMultiplayerError]);

  /** The seat that holds the table owns god mode, so on a shared device nobody else sees the picker. */
  const toggleGodMode = (mode: 'local' | 'multiplayer') => {
    const owner = mode === 'multiplayer'
      ? normalizeOwner(multiplayerGame?.players.find((player) => player.id === multiplayerRoomView?.yourPlayerId)?.name)
      : game ? godModeOwnerForLocalGame(game.players, game.currentPlayerIndex) : null;
    const next = godMode.toggle(owner);
    godModeHaptic(next);
    setGodModeCue({ on: next, token: Date.now() });
  };

  /** God mode: a draw or Pass Go first shows the deck. True when the picker took the action. */
  const openDeckPicker = (action: Action, mode: 'local' | 'multiplayer'): boolean => {
    if (!godMode.on || (mode === 'local' && isRetry)) return false;
    if (action.type !== 'draw_cards' && action.type !== 'play_action') return false;
    if (action.pick !== undefined) return false;
    const activeGame = mode === 'multiplayer' ? multiplayerGame : game;
    if (!activeGame) return false;
    const count = drawCountForAction(activeGame, action);
    if (!count) return false;
    const variant = activeGame.variant ?? 'classic';
    // Online, this device only ever draws for its own seat. At a shared table, only the owner's draws open the deck.
    if (mode === 'local' && !godModeAppliesToLocalSeat(godMode.owner, activeGame.players, action.playerId)) return false;
    if (mode === 'local') {
      const pile = drawPileInDrawOrder(activeGame);
      if (pile.length === 0) return false;
      setChooser(null);
      setDeckPick({ action, mode, count, pile, variant });
      return true;
    }
    setChooser(null);
    void peekMultiplayerDrawPile().then((pile) => {
      if (pile && pile.length > 0) setDeckPick({ action, mode, count, pile, variant });
      else void runMultiplayerActionByPayload(action);
    });
    return true;
  };

  const runMultiplayerActionWithConfirmation = (
    action: Action,
    source?: LegalAction,
    options?: { skipConfirmation?: boolean },
  ) => {
    if (multiplayerRoomView?.paused) return;
    if (openDeckPicker(action, 'multiplayer')) return;
    if (
      !options?.skipConfirmation
      && queueRiskyAction(
        action,
        'multiplayer',
        source
          ? {
              requiresConfirmation: source.requiresConfirmation,
              riskLevel: source.riskLevel,
              previewText: source.previewText,
            }
          : undefined,
      )
    ) {
      return;
    }
    // Close local chooser/select state immediately after user commits an action.
    setChooser(null);
    setSelectedCardId(null);
    void runMultiplayerActionByPayload(action);
  };

  useEffect(() => {
    if (!game || !prompt || screen !== 'game' || isPaused) return;
    if (!promptPlayerState || promptPlayerState.controller !== 'bot') return;
    if (legalActions.length === 0) return;

    const handle = window.setTimeout(() => {
      if (!game) return;
      const decision = promptPlayerState.botDifficulty === 'hard'
        ? chooseMonteCarloAction(game, prompt.playerId, legalActions, { simulations: 18, depth: 11, timeBudgetMs: 2500 })
        : chooseHeuristicAction(game, prompt.playerId, legalActions);
      const selectedAction = decision?.action;
      const nextAction = selectedAction
        && legalActions.some((item) => actionsEqualForLegality(item.action, selectedAction))
        ? selectedAction
        : legalActions[0].action;
      runAction(nextAction, true);
    }, 480);

    return () => window.clearTimeout(handle);
  }, [
    game,
    isPaused,
    legalActions,
    prompt,
    promptPlayerState,
    runAction,
    screen,
  ]);

  // Speed and series survive a reload, tied to the game they were chosen for.
  const localGameCreatedAt = localGame?.createdAt;
  useEffect(() => {
    if (localGameCreatedAt == null) return;
    try {
      localStorage.setItem(LOCAL_MATCH_KEY, JSON.stringify({ ...localMatch, gameCreatedAt: localGameCreatedAt }));
    } catch {
      // Storage can be full or blocked; the match simply won't resume its options.
    }
  }, [localGameCreatedAt, localMatch]);

  // Every local game shows a turn clock. Speed games also run out, and then a bot moves.
  const clockOwnerId = game && prompt && !isGameOver(game).done ? prompt.playerId : null;
  const clockRuns = !isRetry && localMatch.speed && !isBotPromptPlayer && !shouldShowShield;
  const clockStopped = isPaused || dealing || screen !== 'game';

  // A new game's clock waits for the opening deal to land.
  const dealingGameId = game && game.history.length === 0 && game.createdAt === dealtGameId ? game.createdAt : null;
  const openingCards = game?.players[0]?.hand.length ?? 0;
  useEffect(() => {
    if (dealingGameId == null || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    setDealing(true);
    const handle = window.setTimeout(() => setDealing(false), openingCards * DEAL_STAGGER_MS + DEAL_FLIGHT_MS);
    return () => {
      window.clearTimeout(handle);
      setDealing(false);
    };
  }, [dealingGameId, openingCards]);

  const gameCreatedAt = game?.createdAt ?? 0;
  useEffect(() => {
    const show = (clock: LocalClock | null) => {
      clockRef.current = clock;
      setLocalClock(clock);
    };
    if (!clockOwnerId) {
      show(null);
      return;
    }
    const now = Date.now();
    const limitMs = (localMatch.speedSeconds ?? DEFAULT_SPEED_SECONDS) * 1000;
    const previous = clockRef.current?.gameCreatedAt === gameCreatedAt ? clockRef.current : null;
    if (!previous) clockCarryRef.current = null;
    const stored = !previous && isPaused && !isRetry ? loadPausedClock(gameCreatedAt) : null;
    if (stored?.remainingMs != null) clockCarryRef.current = { playerId: clockOwnerId, remainingMs: stored.remainingMs };
    if (clockCarryRef.current?.playerId !== clockOwnerId) clockCarryRef.current = null;
    const clock = nextClock(previous, {
      gameCreatedAt, playerId: clockOwnerId, runs: clockRuns, stopped: clockStopped, limitMs, now,
      usedMs: stored?.usedMs, remainingMs: clockCarryRef.current?.remainingMs,
    });
    if (clock.runs) clockCarryRef.current = null;
    show(clock);
    if (isRetry) return;
    savePausedClock(isPaused && clock.pausedAt != null ? {
      gameCreatedAt,
      usedMs: clock.pausedAt - clock.startedAt,
      remainingMs: clock.deadlineMs == null ? clockCarryRef.current?.remainingMs ?? null : clock.deadlineMs - clock.pausedAt,
    } : null);
  }, [clockOwnerId, clockRuns, clockStopped, gameCreatedAt, isPaused, isRetry, localMatch.speedSeconds]);

  const deadlineMs = localClock && localClock.pausedAt == null ? localClock.deadlineMs : null;
  useEffect(() => {
    if (isRetry || clockStopped || deadlineMs == null || !game || !prompt || screen !== 'game' || legalActions.length === 0) return undefined;
    const handle = window.setTimeout(() => {
      const choice = chooseHeuristicAction(game, prompt.playerId, legalActions);
      const action = choice?.action && legalActions.some((item) => actionsEqualForLegality(item.action, choice.action))
        ? choice.action
        : legalActions[0].action;
      runAction(action, true);
      // If it's still this player's decision, the next step follows shortly.
      setLocalClock((current) => {
        const next = current ? { ...current, deadlineMs: Date.now() + TIMED_OUT_STEP_MS } : current;
        clockRef.current = next;
        return next;
      });
    }, Math.max(0, deadlineMs - Date.now()));
    return () => window.clearTimeout(handle);
  }, [clockStopped, deadlineMs, game, isRetry, legalActions, prompt, runAction, screen]);

  const undoLastPlay = () => {
    if (isPaused || !humanTurn || turnSnapshots.length === 0) return;
    const previousState = turnSnapshots[turnSnapshots.length - 1];
    setGame(previousState);
    emitFeedback('undo');
    setTurnSnapshots((prev) => prev.slice(0, -1));
    if (!isRetry) {
      const mark = replayMarksRef.current.pop();
      if (replayLogRef.current && mark != null) replayLogRef.current.actions = replayLogRef.current.actions.slice(0, mark);
      saveActiveReplay(replayLogRef.current);
    }
    setChooser(null);
    setSelectedCardId(null);
    setSelectedPaymentCards([]);
    setError(null);
  };

  const resetTurnPlays = () => {
    if (isPaused || !humanTurn || turnSnapshots.length === 0) return;
    const firstState = turnSnapshots[0];
    setGame(firstState);
    emitFeedback('undo');
    setTurnSnapshots([]);
    if (!isRetry) {
      const mark = replayMarksRef.current[0];
      if (replayLogRef.current && mark != null) replayLogRef.current.actions = replayLogRef.current.actions.slice(0, mark);
      replayMarksRef.current = [];
      saveActiveReplay(replayLogRef.current);
    }
    setChooser(null);
    setSelectedCardId(null);
    setSelectedPaymentCards([]);
    setError(null);
  };

  const handleCardClick = (cardId: string, input: CardInput = 'pointer', circuit = false) => {
    if (isPaused) return;
    if (!game || !prompt) return;
    if (isGameOver(game).done) return;
    if (activeRevealedPlayerId !== prompt.playerId) return;
    if (!playableCardIds.has(cardId)) return;

    const variants = cardActionVariants.get(cardId) ?? [];
    if (variants.length === 0) return;

    setSelectedCardId(cardId);

    if (variants.length === 1 && !shouldAskFirst(cardId, variants[0].action, input, game.variant ?? 'classic', circuit)) {
      runActionWithConfirmation(variants[0].action, variants[0]);
      return;
    }

    const def = getCardDefinition(cardId, game?.variant ?? 'classic');
    const cardLabel = def.kind === 'money' ? `$${def.moneyValue ?? def.value}` : def.name;
    setChooser({ cardId, cardLabel, variants: orderRentChoices(variants, game, prompt.playerId, game?.variant ?? 'classic') });
  };

  const handlePaymentCardToggle = (cardId: string) => {
    if (isPaused) return;
    if (!pendingPayment || totalPayableValue < pendingPayment.amount || !pendingPaymentCardIds.includes(cardId)) return;
    setSelectedPaymentCards((prev) => (prev.includes(cardId) ? prev.filter((id) => id !== cardId) : [...prev, cardId]));
  };

  const submitSelectedPayment = () => {
    if (isPaused) return;
    if (!pendingPayment || !paymentCanSubmit) return;
    runAction({
      type: 'pay_request',
      playerId: pendingPayment.targetPlayerId,
      cards: canonicalizePaymentCards(selectedLocalPaymentCards, game?.variant ?? 'classic'),
    });
  };

  const handleMultiplayerCardClick = (cardId: string, input: CardInput = 'pointer', circuit = false) => {
    if (!multiplayerGame || !multiplayerPrompt || !multiplayerRoomView || multiplayerRoomView.paused || multiplayerLoading) return;
    if (multiplayerPrompt.playerId !== multiplayerRoomView.yourPlayerId) return;
    if (isGameOver(multiplayerGame).done) return;
    if (!multiplayerPlayableCardIds.has(cardId)) return;

    const variants = multiplayerCardActionVariants.get(cardId) ?? [];
    if (variants.length === 0) return;
    setSelectedCardId(cardId);
    const multiplayerVariant = multiplayerGame?.variant ?? multiplayerRoomView?.variant ?? 'classic';
    if (variants.length === 1 && !shouldAskFirst(cardId, variants[0].action, input, multiplayerVariant, circuit)) {
      runMultiplayerActionWithConfirmation(variants[0].action, variants[0]);
      return;
    }
    const def = getCardDefinition(cardId, multiplayerGame?.variant ?? multiplayerRoomView?.variant ?? 'classic');
    const cardLabel = def.kind === 'money' ? `$${def.moneyValue ?? def.value}` : def.name;
    setChooser({ cardId, cardLabel, variants: orderRentChoices(variants, multiplayerGame, multiplayerRoomView?.yourPlayerId, multiplayerVariant) });
  };

  const handleMultiplayerPaymentCardToggle = (cardId: string) => {
    if (!multiplayerPendingPayment || multiplayerTotalPayableValue < multiplayerPendingPayment.amount || !multiplayerPendingPaymentCardIds.includes(cardId)) return;
    setSelectedPaymentCards((prev) => (prev.includes(cardId) ? prev.filter((id) => id !== cardId) : [...prev, cardId]));
  };

  const handleSelectionPropertyPick = (
    mode: 'local' | 'multiplayer',
    ownerPlayerId: string,
    color: PropertyColor,
    cardId: string,
  ) => {
    const legalPool = mode === 'multiplayer' ? multiplayerLegalActions : legalActions;
    const pending = mode === 'multiplayer' ? multiplayerGame?.pending : game?.pending;
    const promptForMode = mode === 'multiplayer' ? multiplayerPrompt : prompt;
    const activePlayerId = mode === 'multiplayer' ? multiplayerRoomView?.yourPlayerId : prompt?.playerId;

    if (!pending || pending.kind === 'payment' || pending.kind === 'counter' || pending.kind === 'rent') return;
    if (!promptForMode || promptForMode.kind !== 'selection') return;
    if (!activePlayerId || promptForMode.playerId !== activePlayerId) return;

    if (pending.kind === 'sly_deal') {
      const matches = legalPool.filter((entry) =>
        entry.action.type === 'sly_deal_pick'
        && entry.action.cardId === cardId
        && entry.action.sourceColor === color,
      );
      if (matches.length === 0) return;
      if (matches.length === 1) {
        if (mode === 'multiplayer') {
          runMultiplayerActionWithConfirmation(matches[0].action, matches[0]);
        } else {
          runAction(matches[0].action);
        }
        return;
      }
      setChooser({
        cardId,
        cardLabel: getCardDefinition(cardId, mode === 'multiplayer' ? multiplayerGame?.variant ?? multiplayerRoomView?.variant ?? 'classic' : game?.variant ?? 'classic').name,
        variants: matches.map((item, index) => ({
          id: `selection-${index}-${actionVariantId(item.action)}`,
          label: item.label,
          action: item.action,
        })),
      });
      return;
    }

    if (pending.kind === 'deal_breaker') {
      const activeGame = mode === 'multiplayer' ? multiplayerGame : game;
      const owner = activeGame?.players.find((player) => player.id === ownerPlayerId);
      const variant = activeGame?.variant ?? 'classic';
      const clickedSet = owner && propertySets(owner, color, variant).find((set) => set.entries.some((entry) => entry.cardId === cardId));
      if (!clickedSet || !isCompletePropertySet(clickedSet.entries, color, variant)) return;
      const selected = legalPool.find((entry) => entry.action.type === 'deal_breaker_pick'
        && entry.action.color === color
        && (!entry.action.setId || entry.action.setId === clickedSet.setId));
      if (!selected) return;
      if (mode === 'multiplayer') {
        runMultiplayerActionWithConfirmation(selected.action, selected);
      } else {
        runAction(selected.action);
      }
      return;
    }

    if (pending.kind === 'forced_deal') {
      const side = ownerPlayerId === activePlayerId ? 'give' : 'take';
      const { selection, matches } = forcedDealTap(forcedDealSelection, { side, cardId, color }, legalPool);
      setForcedDealSelection(selection);
      if (matches.length === 0) return;
      if (matches.length === 1) {
        if (mode === 'multiplayer') {
          runMultiplayerActionWithConfirmation(matches[0].action, matches[0]);
        } else {
          runAction(matches[0].action);
        }
        setForcedDealSelection(null);
        return;
      }
      // The choice is where the taken card goes, whichever side was tapped last.
      const takeCardId = matches[0].action.type === 'forced_deal_pick' ? matches[0].action.takeCardId : cardId;
      setChooser({
        cardId: takeCardId,
        cardLabel: getCardDefinition(takeCardId, mode === 'multiplayer' ? multiplayerGame?.variant ?? multiplayerRoomView?.variant ?? 'classic' : game?.variant ?? 'classic').name,
        variants: matches.map((item, index) => ({
          id: `selection-${index}-${actionVariantId(item.action)}`,
          label: item.action.type === 'forced_deal_pick' ? `Put in ${formatPropertyColor(item.action.destinationColor)}` : item.label,
          action: item.action,
        })),
      });
    }
  };

  const submitMultiplayerSelectedPayment = () => {
    if (!multiplayerPendingPayment || multiplayerLoading || !multiplayerPaymentCanSubmit) return;
    runMultiplayerActionWithConfirmation({
      type: 'pay_request',
      playerId: multiplayerPendingPayment.targetPlayerId,
      cards: canonicalizePaymentCards(multiplayerSelectedPaymentCards, multiplayerGame?.variant ?? multiplayerRoomView?.variant ?? 'classic'),
    });
  };

  const autoSelectMultiplayerPayment = () => {
    if (!multiplayerGame || !multiplayerPendingPayment) return;
    setSelectedPaymentCards(autoSelectPayment(multiplayerGame));
    recordGrowthMetric('payment_auto_selected');
  };

  const autoSelectLocalPayment = () => {
    if (isPaused) return;
    if (!game || !pendingPayment) return;
    setSelectedPaymentCards(autoSelectPayment(game));
    if (!isRetry) recordGrowthMetric('payment_auto_selected');
  };

  useEffect(() => {
    const isLocalTable = screen === 'game' && game && prompt;
    const isMultiplayerTable = screen === 'multiplayer' && multiplayerRoomView?.started && multiplayerGame && multiplayerPrompt && !backInLobby;
    if (settingsOpen || (!isLocalTable && !isMultiplayerTable)) return undefined;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea' || target?.isContentEditable) return;
      if (chooser || riskyActionConfirmation || deckPick || showRulesDrawer) return;
      const key = event.key.toLowerCase();

      if (isLocalTable) {
        if (isPaused || shouldShowShield || isGameOver(game).done) return;
        if (activeRevealedPlayerId !== prompt.playerId || promptPlayerState?.controller === 'bot') return;
        if (key === 'd') {
          const draw = legalActions.find((item) => item.action.type === 'draw_cards');
          if (draw) {
            event.preventDefault();
            runActionWithConfirmation(draw.action, draw);
          }
          return;
        }
        if (key === 'e') {
          const pass = legalActions.find((item) => item.action.type === 'pass_turn');
          if (pass) {
            event.preventDefault();
            runActionWithConfirmation(pass.action, pass);
          }
          return;
        }
        if (key === 'z' && turnSnapshots.length > 0 && (prompt.kind === 'main' || prompt.kind === 'discard' || prompt.kind === 'draw')) {
          event.preventDefault();
          undoLastPlay();
        }
        return;
      }

      if (isMultiplayerTable && !multiplayerRoomView.paused && !isGameOver(multiplayerGame).done) {
        if (multiplayerPrompt.playerId !== multiplayerRoomView.yourPlayerId) return;
        if (key === 'd') {
          const draw = multiplayerLegalActions.find((item) => item.action.type === 'draw_cards');
          if (draw) {
            event.preventDefault();
            runMultiplayerActionWithConfirmation(draw.action, draw);
          }
          return;
        }
        if (key === 'e') {
          const pass = multiplayerLegalActions.find((item) => item.action.type === 'pass_turn');
          if (pass) {
            event.preventDefault();
            runMultiplayerActionWithConfirmation(pass.action, pass);
          }
          return;
        }
        if (key === 'z' && !roomBotTurn && multiplayerRoomView.turnSnapshotCount > 0 && (multiplayerPrompt.kind === 'main' || multiplayerPrompt.kind === 'discard' || multiplayerPrompt.kind === 'draw')) {
          event.preventDefault();
          void undoMultiplayerAction();
        }
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  });

  const clearStatsData = () => {
    if (typeof window !== 'undefined') {
      const shouldClear = window.confirm('Clear all local stats and match history data?');
      if (!shouldClear) return;
    }
    clearMatchHistory();
    clearLifetimeStats();
    clearGrowthMetrics();
    setHistory([]);
    setLifetime({ version: 1, players: {} });
    setGrowthMetrics(loadGrowthMetrics());
    const resetAchievements = defaultAchievementState();
    saveAchievementState(resetAchievements);
    setAchievementState(resetAchievements);
    setRecentAchievementUnlocks([]);
    const resetChallenge = defaultDailyChallenge();
    saveDailyChallenge(resetChallenge);
    setDailyChallenge(resetChallenge);
    setError(null);
  };

  const actionDetailText = (item: LegalAction): string | null => {
    const financialDetail = item.requestedAmount != null && item.collectibleCap != null
      ? `Ask $${item.requestedAmount}, likely collect up to $${item.collectibleCap}${item.requiresPropertyTransfer ? ' (likely requires property transfer)' : ''}`
      : null;
    if (!uiPreferences.experimental.contextualActionPreviews) return financialDetail;
    if (item.previewText && financialDetail) return `${item.previewText} ${financialDetail}`;
    return item.previewText ?? financialDetail;
  };

  const handleMultiplayerTypingChange = useCallback((typing: boolean) => {
    if (!multiplayerSession) return;
    if (multiplayerTypingSentRef.current === typing) return;
    multiplayerTypingSentRef.current = typing;
    void setMultiplayerTypingIndicator(typing);
  }, [multiplayerSession, setMultiplayerTypingIndicator]);

  const syncSetupPlayerNames = useCallback(
    (names: string[], controllers?: PlayerController[], difficulties?: BotDifficulty[], customRules?: GameConfig['ruleset']) => {
    setSetup((prev) => {
      const nextNames = [...prev.playerNames];
      const nextControllers = [...prev.playerControllers];
      const nextDifficulties = [...prev.botDifficulties];
      for (let index = 0; index < 5; index += 1) {
        if (index < names.length) {
          nextNames[index] = names[index];
          nextControllers[index] = controllers?.[index] ?? 'human';
          nextDifficulties[index] = difficulties?.[index] ?? 'easy';
        } else if (!nextNames[index]?.trim()) {
          nextNames[index] = `Player ${index + 1}`;
          nextControllers[index] = 'human';
          nextDifficulties[index] = 'easy';
        }
      }
      return {
        ...prev,
        playerCount: Math.min(5, Math.max(2, names.length)),
        playerNames: nextNames,
        playerControllers: nextControllers,
        botDifficulties: nextDifficulties,
        customRules: customRules ? sanitizeRuleset({
          winCompleteSets: customRules.winCompleteSets ?? prev.customRules.winCompleteSets,
          maxHandAtEndTurn: customRules.maxHandAtEndTurn ?? prev.customRules.maxHandAtEndTurn,
          maxPlaysPerTurn: customRules.maxPlaysPerTurn ?? prev.customRules.maxPlaysPerTurn,
        }) : prev.customRules,
      };
    });
    },
    [],
  );

  const goHome = useCallback(() => {
    setLocalGame(null);
    setPostGameSummary(null);
    setScreen('home');
    setError(null);
    setChooser(null);
    setSelectedCardId(null);
    setSelectedPaymentCards([]);
    setTurnSnapshots([]);
    setShowDebugActions(false);
    setShowRulesDrawer(false);
    setIsSharing(false);
    setShareStatus(null);
    setMultiplayerError(null);
    setRecentAchievementUnlocks([]);
    setRiskyActionConfirmation(null);
  }, [setMultiplayerError]);

  const startRematch = useCallback(() => {
    if (!game) return;
    const playerNames = game.players.map((player) => player.name);
    const playerControllers = game.players.map((player) => player.controller ?? 'human');
    const botDifficulties = game.players.map((player) => player.botDifficulty ?? 'easy');
    syncSetupPlayerNames(playerNames, playerControllers, botDifficulties, game.ruleset);
    startGameWithPlayers(
      game.players.map((player, index) => ({
        id: `p${index + 1}`,
        name: player.name,
        controller: player.controller ?? 'human',
        botDifficulty: player.botDifficulty ?? 'easy',
      })),
      {
        mode: localMatchMode === 'daily_challenge' ? 'hot_seat' : localMatchMode,
        variant: game.variant,
        ruleset: game.variant === 'classic' && uiPreferences.experimental.customRules ? game.ruleset : undefined,
        match: {
          speed: localMatch.speed,
          speedSeconds: localMatch.speedSeconds,
          series: localMatch.series
            ? localMatch.series.winnerId
              ? { bestOf: localMatch.series.bestOf, wins: {}, gameNumber: 1 }
              : { ...localMatch.series, gameNumber: localMatch.series.gameNumber + 1 }
            : null,
        },
      },
    );
    setIsSharing(false);
    setShareStatus(null);
    recordGrowthMetric('rematch_started');
  }, [game, localMatch, localMatchMode, recordGrowthMetric, startGameWithPlayers, syncSetupPlayerNames, uiPreferences.experimental.customRules]);

  const downloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  };

  const copyImageToClipboard = async (blob: Blob): Promise<boolean> => {
    const clipboardWithWrite = (navigator.clipboard as Clipboard & { write?: (items: ClipboardItem[]) => Promise<void> } | undefined);
    if (!clipboardWithWrite?.write || typeof window.ClipboardItem !== 'function') {
      return false;
    }
    const item = new window.ClipboardItem({ 'image/png': blob });
    await clipboardWithWrite.write([item]);
    return true;
  };

  const sharePostGameImage = async (summary: PostGameSummary | null = postGameSummary) => {
    if (!summary || isSharing) return;
    recordGrowthMetric('share_image_clicked');
    setIsSharing(true);
    setShareStatus(null);
    try {
      const blob = await generatePostGameSharePng(game ? personalize(summary, game.players) : summary);
      const copied = await copyImageToClipboard(blob).catch(() => false);
      if (copied) {
        recordGrowthMetric('share_image_success');
        setShareStatus({ tone: 'success', message: 'Brag image copied to your clipboard.' });
        return;
      }
      downloadBlob(blob, postGameShareFilename(summary));
      recordGrowthMetric('share_image_success');
      setShareStatus({ tone: 'success', message: 'Brag image downloaded. Share it in your group chat.' });
    } catch {
      setShareStatus({ tone: 'error', message: 'Could not generate the share image. Please try again.' });
    } finally {
      setIsSharing(false);
    }
  };

  const resetRetryTable = () => {
    setRetryPaused(false);
    setTurnSnapshots([]);
    setRevealedPlayerId(null);
    setChooser(null);
    setSelectedCardId(null);
    setSelectedPaymentCards([]);
    setForcedDealSelection(null);
    setRiskyActionConfirmation(null);
    setShowRulesDrawer(false);
    setTableActionHint(null);
    clockRef.current = null;
    clockCarryRef.current = null;
    setLocalClock(null);
    setError(null);
  };

  const startRetry = (state: GameState, index: number, choice?: PracticeDecision) => {
    resetRetryTable();
    setPracticeOrigin(choice && replayView?.source ? { state, choice, source: replayView.source } : null);
    setReplayView((view) => view && { ...view, resumeIndex: index });
    setRetryGame(structuredClone(state));
    setScreen('game');
  };

  const closeRetry = () => {
    resetRetryTable();
    setRetryGame(null);
    setPracticeOrigin(null);
    setScreen('replay');
  };

  const retryLocalResult = postGameDailyOutcome ? () => {
    startDailyChallengeMatch();
    setIsSharing(false);
    setShareStatus(null);
    recordGrowthMetric('rematch_started');
  } : startRematch;

  const closeFinalPlay = () => {
    if (sharedFinalPlay) window.history.replaceState(null, '', '/');
    setSharedFinalPlay(false);
    setFinalPlay(null);
    setFinalPlayRematchStatus(undefined);
  };

  const openFinalPlayRematch = async () => {
    const match = finalPlay?.match;
    if (!match || finalPlayRematchPending) return;
    const currentMatch = multiplayerRoomView?.gameState?.createdAt === match && multiplayerRoomView?.role !== 'spectator';
    if (multiplayerSession && !currentMatch && multiplayerRoomView) {
      setFinalPlayRematchStatus('Exit your current room before returning to this table.');
      return;
    }
    setFinalPlayRematchPending(true);
    setFinalPlayRematchStatus(undefined);
    try {
      const connected = currentMatch || await resumeStoredMultiplayerRoom(match);
      if (!connected) {
        setFinalPlayRematchStatus('Return to the table from a device with your original seat.');
        return;
      }
      setLobbyAfterGame(match);
      closeFinalPlay();
      setScreen('multiplayer');
    } finally {
      setFinalPlayRematchPending(false);
    }
  };

  if (sharedFinalPlay) {
    return finalPlay ? (
      <FinalPlayView replay={finalPlay} shared reducedMotion={prefersReducedMotion || uiPreferences.reducedEffects}
        onClose={closeFinalPlay}
        onRematch={finalPlay.match ? () => void openFinalPlayRematch() : undefined}
        rematchStatus={finalPlayRematchStatus}
        rematchPending={finalPlayRematchPending}
      />
    ) : (
      <main className="final-play-page">
        <div className="final-play-panel">
          <h1>Replay unavailable</h1>
          <p>This replay link is missing or invalid.</p>
          <button type="button" className="secondary-button" onClick={closeFinalPlay}>Back to game</button>
        </div>
      </main>
    );
  }

  // The evaluator starts only after an explicit Review Match action. Watching
  // a regular replay, including a multiplayer replay, stays computation-free.
  const reviewAvailable = typeof Worker === 'function';
  const finishedLog = screen === 'game_over' ? replayLogRef.current : null;
  const finishedSource = finishedLog && game
    ? history.find((match) => match.id === `${game.createdAt}-${game.updatedAt}`) : undefined;
  const openFinishedReplay = (review: boolean) => {
    if (!finishedLog) return;
    setReplayView({ log: finishedLog, returnTo: 'game_over', mode: localMatchMode, source: finishedSource, review });
    setScreen('replay');
  };

  const settings = screen === 'settings' || settingsOpen ? (
    <SettingsScreen
      onPreviewCue={emitFeedback}
      uiPreferences={uiPreferences}
      devSeedStatus={devSeedStatus}
      onToggleReducedEffects={(enabled) => setUiPreferences((prev) => ({ ...prev, reducedEffects: enabled }))}
      onToggleHighContrast={(enabled) => setUiPreferences((prev) => ({ ...prev, highContrast: enabled }))}
      onToggleHardCoach={(enabled) => setUiPreferences((prev) => ({ ...prev, hardCoach: enabled }))}
      onToggleSound={(enabled) => setUiPreferences((prev) => ({ ...prev, soundEnabled: enabled }))}
      onToggleHaptics={(enabled) => setUiPreferences((prev) => ({ ...prev, hapticsEnabled: enabled }))}
      onChangeTextScale={(value) => setUiPreferences((prev) => ({ ...prev, textScale: value }))}
      onChangeTableDensity={(value) => setUiPreferences((prev) => ({ ...prev, tableDensity: value }))}
      onChangeTableStyle={(value) => setUiPreferences((prev) => ({ ...prev, tableStyle: value }))}
      onChangeCardBack={(value) => setUiPreferences((prev) => ({ ...prev, cardBack: value }))}
      unlockProgress={achievementState.counters}
      onToggleConfirmRiskyActions={(enabled) => setUiPreferences((prev) => ({ ...prev, confirmRiskyActions: enabled }))}
      onToggleRulesDrawerHints={(enabled) => setUiPreferences((prev) => ({ ...prev, showRulesDrawerHints: enabled }))}
      onToggleExperimentalFlag={(flag, enabled) => {
        setUiPreferences((prev) => ({
          ...prev,
          experimental: {
            ...prev.experimental,
            [flag]: enabled,
          },
        }));
      }}
      onToggleDevMode={onToggleDevMode}
      onReseedDevData={onReseedDevData}
      onClearStatsData={clearStatsData}
      inMatch={settingsOpen}
      onBack={settingsOpen ? closeMatchSettings : () => setScreen('home')}
    />
  ) : null;

  return (
    <GameShell
      screenClassName={`screen-${screen}`}
      textScale={uiPreferences.textScale}
      highContrast={uiPreferences.highContrast}
      reducedMotion={prefersReducedMotion || uiPreferences.reducedEffects}
      tableStyle={uiPreferences.tableStyle}
      cardBack={uiPreferences.cardBack}
    >
      <GameSwitchBar
        full={!!pendingSwitch} failed={switchError}
        onCancel={() => { setPendingSwitch(null); setSwitchError(false); }}
        onDiscard={() => pendingSwitch && openGame(pendingSwitch, true)}
        slot={screen === 'game' && !isRetry && !winReveal ? undoSwitch : null}
        onUndo={() => {
          if (!undoSwitch) return;
          openGame({ ...undoSwitch, exchangeId: undoSwitch.id });
          setUndoSwitch(null);
        }}
        onDismiss={() => setUndoSwitch(null)}
      />
      {finalPlay ? (
        <FinalPlayView
          replay={finalPlay}
          leadIn={game && !finalPlay.match ? finalPlayLeadIn(game) : undefined}
          rematchLabel={postGameDailyOutcome && !finalPlay.match ? (isCurrentDaily ? 'Retry today’s deal' : 'Rematch with today’s deal') : undefined}
          reducedMotion={prefersReducedMotion || uiPreferences.reducedEffects}
          onClose={closeFinalPlay}
          onRematch={finalPlay.match ? () => void openFinalPlayRematch() : () => {
            closeFinalPlay();
            retryLocalResult();
          }}
          rematchStatus={finalPlayRematchStatus}
          rematchPending={finalPlayRematchPending}
        />
      ) : null}
      {screen === 'game' && prompt ? (
        <p className="sr-only" aria-live="polite" aria-atomic="true">
          {promptPlayerState?.name ?? 'Player'}. {({
            draw: 'Draw cards.', main: 'Choose a card or end your turn.', payment: 'Choose how to pay.',
            response: 'Respond to the action.', discard: 'Choose a card to discard.',
            selection: 'Choose a target.', debt: 'Repay a debt.', finished: 'Game over.',
          } as Record<string, string>)[prompt.kind] ?? 'Check the table for your next move.'}
        </p>
      ) : null}

      {screen === 'home' ? (
        <HomeScreen
          tableStyle={uiPreferences.tableStyle}
          error={error}
          showDailyChallenge={uiPreferences.experimental.dailyChallenges}
          dailyChallenge={displayedDaily}
          showAchievements={uiPreferences.experimental.achievements}
          achievementSummary={{ unlocked: unlockedAchievements.length, total: 7 }}
          showMultiplayer={true}
          activeGame={homeActiveGame}
          panel={homePanel}
          offer={offerFirstGame ? <FirstGameOffer onStart={startFirstGame} onSkip={dismissFirstGame} /> : undefined}
          roomResume={canResumeFromHome(multiplayerRecoveryEntry) ? {
            code: multiplayerRecoveryEntry.roomCode,
            mode: isTurnRoomCode(multiplayerRecoveryEntry.roomCode) ? 'Turn-by-turn' : 'Live',
            deadlineMs: multiplayerRecoveryEntry.reconnectDeadlineMs,
            onResume: () => {
              if (!canResumeFromHome(multiplayerRecoveryEntry)) return;
              setScreen('multiplayer');
              void resumeStoredMultiplayerRoom();
            },
          } : undefined}
          reducedEffects={uiPreferences.reducedEffects || prefersReducedMotion}
          onOpenRules={() => setShowRulesDrawer(true)}
          onNewGame={openHotSeatSetup}
          onStartPracticeGame={startPracticeGame}
          onOpenSchool={() => setScreen('school')}
          onStartDailyChallenge={startDailyChallengeMatch}
          onResumeGame={resumeGame}
          onOpenSavedGames={() => openSavedGames('home')}
          onOpenStats={() => setScreen('stats')}
          onOpenSettings={openSettings}
          onOpenMultiplayer={() => {
            setMultiplayerError(null);
            setScreen('multiplayer');
          }}
        />
      ) : null}

      {screen === 'school' ? (
        <TableSchool
          onGuided={startFirstGame}
          onHome={() => setScreen('home')}
          onOpenRules={() => setShowRulesDrawer(true)}
          reducedMotion={prefersReducedMotion || uiPreferences.reducedEffects}
        />
      ) : null}

      {screen === 'setup' ? (
        <SetupScreen
          setup={setup}
          allowAiOpponents={uiPreferences.experimental.aiOpponents}
          allowCustomRules={uiPreferences.experimental.customRules && setup.variant === 'classic'}
          onPlayerCountChange={(playerCount) => setSetup((prev) => ({ ...prev, playerCount }))}
          onVariantChange={(variant) => setSetup((prev) => ({ ...prev, variant }))}
          onPlayerNameChange={(index, value) => {
            setSetup((prev) => {
              const nextNames = [...prev.playerNames];
              nextNames[index] = value;
              return { ...prev, playerNames: nextNames };
            });
          }}
          onPlayerControllerChange={(index, controller) => {
            setSetup((prev) => {
              const nextControllers = [...prev.playerControllers];
              nextControllers[index] = controller;
              const nextNames = [...prev.playerNames];
              nextNames[index] = seatNameForController(
                nextNames[index] ?? '',
                index,
                controller,
                nextNames.filter((_, other) => other !== index),
              );
              return { ...prev, playerControllers: nextControllers, playerNames: nextNames };
            });
          }}
          onPlayerDifficultyChange={(index, difficulty) => {
            setSetup((prev) => {
              const nextDifficulties = [...prev.botDifficulties];
              nextDifficulties[index] = difficulty;
              return { ...prev, botDifficulties: nextDifficulties };
            });
          }}
          onReorderSeats={(seatOrder) => setSetup((prev) => reorderSetupSeats(prev, seatOrder) ?? prev)}
          onChangeCustomRule={(rule, value) => {
            setSetup((prev) => ({
              ...prev,
              customRules: {
                ...prev.customRules,
                [rule]: Number.isFinite(value) ? value : prev.customRules[rule],
              },
            }));
          }}
          onStartMatch={startNewGame}
          onSpeedModeChange={(speedMode) => setSetup((prev) => ({ ...prev, speedMode }))}
          onSpeedSecondsChange={(speedSeconds) => setSetup((prev) => ({ ...prev, speedSeconds }))}
          onBestOfChange={(bestOf) => setSetup((prev) => ({ ...prev, bestOf }))}
          onBack={() => setScreen('home')}
        />
      ) : null}

      {screen === 'game' && game && prompt ? (
        <GameTableScreen
          matchMode={isRetry ? 'practice' : localMatchMode}
          dailyGoal={localDailyGoal}
          forceInputBlocked={Boolean(winReveal)}
          isRetry={isRetry}
          teaching={firstGameTipsOn}
          practice={practiceOrigin ? {
            label: practiceLabel(practiceOrigin.choice),
            originalWin: practiceOrigin.source.viewerWon === true,
            again: () => startRetry(practiceOrigin.state, practiceOrigin.choice.index, practiceOrigin.choice),
          } : undefined}
          game={game}
          prompt={prompt}
          turnClock={localClock}
          series={isRetry ? undefined : localMatch.series}
          tableActionHint={tableActionHint}
          isPaused={isPaused}
          reducedMotion={prefersReducedMotion || uiPreferences.reducedEffects}
          onFeedback={emitFeedback}
          onTableHold={isRetry ? undefined : () => toggleGodMode('local')}
          legalActions={legalActions}
          contextualActions={contextualActions}
          revealedPlayerId={activeRevealedPlayerId}
          playableCardIds={playableCardIds}
          selectedCardId={selectedCardId}
          selectedSelectionCardId={forcedDealSelection?.cardId ?? null}
          selectedPaymentCards={selectedLocalPaymentCards}
          selectedPaymentTotal={selectedPaymentTotal}
          totalPayableValue={totalPayableValue}
          paymentCanSubmit={paymentCanSubmit}
          paymentError={pendingPayment ? error : null}
          pendingPayment={pendingPayment}
          chooser={chooser}
          shouldShowShield={shouldShowShield}
          turnStatusText={turnStatusText}
          isMandatoryPrompt={isMandatoryPrompt}
          mainPhaseExhausted={mainPhaseExhausted}
          discardOverLimitCount={discardOverLimitCount}
          showRulesHints={uiPreferences.showRulesDrawerHints}
          enhancedEventLog={uiPreferences.experimental.enhancedEventLog}
          coachHint={coachHint}
          turnSnapshotsCount={humanTurn ? turnSnapshots.length : 0}
          showDebugActions={showDebugActions}
          actionDetailText={actionDetailText}
          onPauseToggle={togglePause}
          onOpenRules={() => {
            setShowRulesDrawer(true);
            if (!isRetry) recordGrowthMetric('rules_drawer_opened');
          }}
          onOpenSavedGames={isRetry ? undefined : () => openSavedGames('game')}
          onOpenSettings={openMatchSettings}
          onToggleDebugActions={() => {
            if (isPaused) return;
            setShowDebugActions((prev) => !prev);
          }}
          confirmRiskyActions={uiPreferences.confirmRiskyActions}
          onRunAction={runActionWithConfirmation}
          onCardClick={handleCardClick}
          onPropertySelectionClick={(ownerPlayerId, color, cardId) => {
            handleSelectionPropertyPick('local', ownerPlayerId, color, cardId);
          }}
          onPaymentCardToggle={handlePaymentCardToggle}
          onAutoSelectPayment={autoSelectLocalPayment}
          onClearPayment={() => {
            if (!isPaused) setSelectedPaymentCards([]);
          }}
          onSubmitSelectedPayment={submitSelectedPayment}
          onUndoLastPlay={undoLastPlay}
          onResetTurnPlays={resetTurnPlays}
          onCloseChooser={() => {
            if (isPaused) return;
            setChooser(null);
            setSelectedCardId(null);
          }}
          onRevealTurn={() => {
            if (isPaused) return;
            setRevealedPlayerId(prompt.playerId);
          }}
          onNavigateHome={isRetry ? closeRetry : () => setScreen('home')}
        />
      ) : null}

      {screen === 'game' && winReveal ? (
        <WinningPlayReveal
          play={winReveal}
          reducedMotion={prefersReducedMotion || uiPreferences.reducedEffects}
          onFinish={showWinResults}
        />
      ) : null}

      {screen === 'multiplayer' && multiplayerRoomView?.started && multiplayerGame && multiplayerPrompt && !backInLobby ? (
        <GameTableScreen
          mode="multiplayer"
          matchMode="live_online"
          game={multiplayerGame}
          prompt={multiplayerPrompt}
          tableActionHint={tableActionHint}
          isMultiplayerChatOpen={multiplayerChatOpen}
          isPaused={multiplayerRoomView.paused}
          reducedMotion={prefersReducedMotion || uiPreferences.reducedEffects}
          onFeedback={emitFeedback}
          onTableHold={() => toggleGodMode('multiplayer')}
          pauseReasonText={
            multiplayerRoomView.roomRuntimeState === 'ended_timeout'
              ? (multiplayerRoomView.endedReason === 'host_timeout'
                  ? 'Host timed out. Room ended.'
                  : 'Room ended due to disconnect timeout.')
              : multiplayerRoomView.pausedReason === 'host_disconnect'
                ? 'Host disconnected. Room is paused until reconnect or timeout.'
                : multiplayerRoomView.pausedReason === 'player_disconnect'
                  ? 'A player disconnected. Room is paused while reconnect is in progress.'
                  : multiplayerRoomView.pausedByPlayerId
                    ? `Gameplay is paused by ${multiplayerGame.players.find((player) => player.id === multiplayerRoomView.pausedByPlayerId)?.name ?? multiplayerRoomView.pausedByPlayerId}.`
                    : 'Gameplay is paused by the host.'
          }
          disconnectDeadlineMs={multiplayerDisconnectDeadlineMs}
          connectionStatusLabel={multiplayerConnectionLabel(multiplayerConnectionState, multiplayerRoomView.turnBased ? 'disabled' : multiplayerPushState)}
          multiplayerConnectionState={multiplayerConnectionState}
          multiplayerConnectionUiState={multiplayerConnectionUiState}
          multiplayerPushState={multiplayerPushState}
          multiplayerRoomCode={multiplayerRoomView.roomCode}
          multiplayerSeatPlayerId={multiplayerRoomView.yourPlayerId}
          forceInputBlocked={multiplayerPromptSoftLockActive || multiplayerRoomView.roomRuntimeState === 'ended_timeout'}
          showDevStatusChip={showMultiplayerDevStatus}
          devStatus={{
            reconnectPolicyActive: true,
            versionGuardActive: true,
            disconnectPausePolicyActive: true,
            transportMode: multiplayerTransportMode,
            pushState: multiplayerPushState,
            roomRuntimeState: multiplayerRoomView.roomRuntimeState ?? null,
          }}
          playerConnectionById={multiplayerConnectionByPlayerId}
          isMultiplayerHost={multiplayerIsHost}
          checkpointSlots={multiplayerRoomView.checkpointSlots}
          activityFeed={multiplayerRoomView.activityFeed}
          multiplayerPresetId={multiplayerRoomView.presetId}
          canRematchMultiplayer={multiplayerRoomView.canRematch}
          rematchStatusText={multiplayerRematchStatusText}
          hostChangeNotice={multiplayerHostChangeNotice}
          onDismissHostChangeNotice={clearMultiplayerHostChangeNotice}
          checkpointLoading={multiplayerCheckpointLoading}
          legalActions={multiplayerLegalActions}
          contextualActions={multiplayerContextualActions}
          revealedPlayerId={multiplayerRoomView.yourPlayerId}
          playableCardIds={multiplayerPlayableCardIds}
          selectedCardId={selectedCardId}
          selectedSelectionCardId={forcedDealSelection?.cardId ?? null}
          selectedPaymentCards={multiplayerSelectedPaymentCards}
          selectedPaymentTotal={multiplayerSelectedPaymentTotal}
          totalPayableValue={multiplayerTotalPayableValue}
          paymentCanSubmit={multiplayerPaymentCanSubmit && !multiplayerLoading}
          paymentError={multiplayerPendingPayment ? multiplayerError : null}
          pendingPayment={multiplayerPendingPayment}
          chooser={
            multiplayerPrompt.playerId === multiplayerRoomView.yourPlayerId
              ? chooser
              : null
          }
          shouldShowShield={false}
          multiplayerSummary={multiplayerSummary}
          turnClock={multiplayerRoomView.turnClock
            ? { ...multiplayerRoomView.turnClock, startedAt: multiplayerRoomView.turnClock.startedAt + multiplayerClockOffset, deadlineMs: multiplayerRoomView.turnClock.deadlineMs == null ? null : multiplayerRoomView.turnClock.deadlineMs + multiplayerClockOffset }
            : null}
          series={multiplayerRoomView.series ?? null}
          botSeatIds={multiplayerRoomView.botSeatIds}
          isSpectator={multiplayerRoomView.role === 'spectator'}
          isTurnBased={multiplayerRoomView.turnBased === true}
          spectatorCount={multiplayerRoomView.spectatorCount ?? 0}
          isSharingResult={isSharing}
          shareResultStatus={shareStatus?.message ?? null}
          onShareResult={() => void sharePostGameImage(multiplayerSummary)}
          onWatchReplay={multiplayerRoomView.replayAvailable && multiplayerSession ? () => {
            void fetchMultiplayerReplay(multiplayerSession, multiplayerApiBase)
              .then((log) => {
                setReplayView({ log, returnTo: 'multiplayer', mode: 'live_online', turnBased: multiplayerRoomView.turnBased });
                setScreen('replay');
              })
              .catch(() => setMultiplayerError('Could not load the replay. Please try again.'));
          } : undefined}
          turnStatusText={multiplayerTurnStatusText}
          isMandatoryPrompt={multiplayerIsMandatoryPrompt}
          mainPhaseExhausted={multiplayerMainPhaseExhausted}
          discardOverLimitCount={multiplayerDiscardOverLimitCount}
          showRulesHints={uiPreferences.showRulesDrawerHints}
          enhancedEventLog={uiPreferences.experimental.enhancedEventLog}
          coachHint={multiplayerCoachHint}
          turnSnapshotsCount={roomBotTurn ? 0 : multiplayerRoomView.turnSnapshotCount}
          showDebugActions={showMultiplayerDebugActions}
          actionDetailText={actionDetailText}
          onPauseToggle={() => {
            if (!multiplayerIsHost) return;
            if (multiplayerRoomView.paused) {
              void resumeMultiplayerMatch();
              return;
            }
            void pauseMultiplayerMatch();
          }}
          onRefreshMultiplayer={() => {
            void refreshMultiplayerRoom();
          }}
          onSetMultiplayerPreset={multiplayerIsHost ? (presetId) => {
            void setMultiplayerRoomPreset(presetId);
          } : undefined}
          finalPlayActions={onlineFinalPlay ? (
            <FinalPlayActions replay={onlineFinalPlay} onWatch={() => setFinalPlay(onlineFinalPlay)} />
          ) : undefined}
          onRematchMultiplayer={multiplayerIsHost ? () => {
            void rematchMultiplayerMatch();
          } : undefined}
          onBackToLobby={multiplayerRoomView.role !== 'spectator' ? () => setLobbyAfterGame(multiplayerGame.createdAt) : undefined}
          onSetBotDifficulty={multiplayerIsHost ? (seatId, difficulty) => void manageMultiplayerBots({ op: 'difficulty', targetSeatId: seatId, difficulty }) : undefined}
          seatDifficulties={Object.fromEntries(multiplayerRoomView.players.map((player) => [player.id, player.botDifficulty ?? 'easy']))}
          onExitMultiplayer={() => {
            void exitMultiplayerRoom();
            setScreen('home');
          }}
          onForgetMultiplayer={() => {
            void leaveMultiplayerRoom();
            setScreen('home');
          }}
          onSaveCheckpoint={(name) => {
            void saveMultiplayerCheckpoint(name);
          }}
          onLoadCheckpoint={(checkpointId) => {
            void loadMultiplayerCheckpoint(checkpointId);
          }}
          onDeleteCheckpoint={(checkpointId) => {
            void deleteMultiplayerCheckpoint(checkpointId);
          }}
          onOpenRules={() => {
            setShowRulesDrawer(true);
            recordGrowthMetric('rules_drawer_opened');
          }}
          onOpenSavedGames={() => {}}
          onOpenSettings={openMatchSettings}
          onToggleDebugActions={() => {
            setShowMultiplayerDebugActions((prev) => !prev);
          }}
          confirmRiskyActions={uiPreferences.confirmRiskyActions}
          onRunAction={runMultiplayerActionWithConfirmation}
          onCardClick={handleMultiplayerCardClick}
          onPropertySelectionClick={(ownerPlayerId, color, cardId) => {
            handleSelectionPropertyPick('multiplayer', ownerPlayerId, color, cardId);
          }}
          onPaymentCardToggle={handleMultiplayerPaymentCardToggle}
          onAutoSelectPayment={autoSelectMultiplayerPayment}
          onClearPayment={() => setSelectedPaymentCards([])}
          onSubmitSelectedPayment={submitMultiplayerSelectedPayment}
          onUndoLastPlay={() => {
            emitFeedback('undo');
            void undoMultiplayerAction();
          }}
          onResetTurnPlays={() => {
            emitFeedback('undo');
            void resetMultiplayerTurn();
          }}
          onCloseChooser={() => {
            setChooser(null);
            setSelectedCardId(null);
          }}
          onRevealTurn={() => {
            // no pass-and-play shield for multiplayer.
          }}
          onNavigateHome={() => {
            void exitMultiplayerRoom();
            setScreen('home');
          }}
        />
      ) : null}

      {screen === 'multiplayer' && (!multiplayerRoomView?.started || !multiplayerGame || !multiplayerPrompt || backInLobby) ? (
        <MultiplayerScreen
          playerName={multiplayerPlayerName}
          joinCode={multiplayerJoinCode}
          session={multiplayerSession}
          roomView={backInLobby && multiplayerRoomView ? {
            ...multiplayerRoomView,
            started: false,
            status: 'lobby',
            canStart: multiplayerRoomView.canRematch,
            winnerId: undefined,
            promptPlayerId: undefined,
            players: multiplayerRoomView.players.map((player) => ({ ...player, handCount: 0, bankCount: 0, completeSets: 0 })),
          } : multiplayerRoomView}
          loading={multiplayerLoading}
          healthOk={multiplayerHealthOk}
          apiBase={multiplayerApiBase}
          isLocalDevApi={multiplayerIsLocalDevApi}
          error={multiplayerError}
          errorCode={multiplayerErrorCode}
          recoveryNotice={multiplayerRecoveryNotice}
          recoveryEntry={multiplayerRecoveryEntry}
          connectionState={multiplayerConnectionState}
          connectionUiState={multiplayerConnectionUiState}
          reconnectDebugEnabled={multiplayerReconnectDebugEnabled}
          reconnectDiagnostics={multiplayerReconnectDiagnostics}
          showDevStatusChip={showMultiplayerDevStatus}
          pushState={multiplayerPushState}
          isHost={multiplayerIsHost}
          onPlayerNameChange={setMultiplayerPlayerName}
          onJoinCodeChange={setMultiplayerJoinCode}
          onHostRoom={onHostMultiplayerRoom}
          onHostTurnRoom={() => void hostMultiplayerRoom('turn')}
          onWatchRoom={() => void watchMultiplayerGame()}
          onOpenTurnRoom={(saved) => void openTurnMultiplayerRoom(saved)}
          onSetRoomOptions={(changes) => void setMultiplayerRoomOptions(changes)}
          onJoinRoom={onJoinMultiplayerRoom}
          onStartMatch={backInLobby ? () => void rematchMultiplayerMatch() : startMultiplayerMatch}
          onManageBots={(change) => manageMultiplayerBots(change)}
          onRenameSelf={renameMultiplayerSelf}
          onRunAction={runMultiplayerAction}
          onSetReady={(ready) => {
            void setMultiplayerReadyState(ready);
          }}
          onSetRoomPreset={(presetId) => {
            void setMultiplayerRoomPreset(presetId);
          }}
          onSetRoomVariant={(variant) => {
            void setMultiplayerRoomVariant(variant);
          }}
          onCopyInviteLink={() => {
            recordGrowthMetric('multiplayer_invite_copied');
          }}
          onRefresh={multiplayerConnectionUiState === 'resume_failed' ? retryMultiplayerSeat : refreshMultiplayerRoom}
          onLeaveRoom={leaveMultiplayerRoom}
          onResumeStoredRoom={() => {
            void resumeStoredMultiplayerRoom();
          }}
          onForgetStoredRoom={forgetStoredMultiplayerRoom}
          onClearRecoveryNotice={clearMultiplayerRecoveryNotice}
          onBack={() => setScreen('home')}
        />
      ) : null}

      {screen === 'replay' && replayView ? (
        <ReplayScreen
          log={replayView.log}
          resumeIndex={replayView.resumeIndex}
          matchMode={replayView.mode}
          turnBased={replayView.turnBased}
          source={replayView.source}
          review={replayView.review ? createGameReviewSession : undefined}
          startReview={replayView.review}
          onRetry={replayView.source ? startRetry : undefined}
          onOpenSettings={openMatchSettings}
          settingsOpen={settingsOpen}
          reducedMotion={prefersReducedMotion || uiPreferences.reducedEffects}
          onClose={() => {
            setStatsReturnId(replayView.returnTo === 'stats' && 'id' in replayView.log ? String(replayView.log.id) : undefined);
            setScreen(replayView.returnTo);
            setReplayView(null);
          }}
        />
      ) : null}

      {screen === 'stats' ? (
        <StatsScreen
          history={history}
          lifetime={lifetime}
          growthMetrics={growthMetrics}
          unlockedAchievements={unlockedAchievements}
          dailyChallenge={displayedDaily}
          replays={loadReplays()}
          initialMatchId={statsReturnId}
          reviewAvailable={reviewAvailable}
          onWatchReplay={(replay, review) => {
            const match = history.find((entry) => entry.id === replay.id);
            setReplayView({
              log: replay,
              returnTo: 'stats',
              mode: replay.mode ?? match?.mode,
              turnBased: replay.turnBased ?? (match?.roomCode ? isTurnRoomCode(match.roomCode) : undefined),
              source: match?.surface === 'local' ? match : undefined,
              review: !!review && reviewAvailable && canOfferReview(replay, match),
            });
            setScreen('replay');
          }}
          onBack={() => { setStatsReturnId(undefined); setScreen('home'); }}
        />
      ) : null}

      {screen === 'saved_games' ? (
        <SavedGamesScreen
          slots={savedSlots}
          inProgress={savedGamesBackScreen === 'home' ? homeActiveGame : null}
          onResumeInProgress={resumeGame}
          onDeleteInProgress={deleteGameInProgress}
          deletion={deletedSave}
          onUndoDelete={undoDelete}
          onDismissUndo={dismissUndo}
          canSaveCurrent={canSaveCurrentGame}
          error={error}
          onSaveCurrentToNewSlot={saveCurrentToNewSlot}
          onLoadSlot={loadSavedSlotGame}
          onSaveToExistingSlot={saveCurrentToExistingSlot}
          onRenameSlot={renameSavedSlot}
          onDeleteSlot={removeSavedSlot}
          onBack={closeSavedGames}
        />
      ) : null}

      {screen === 'settings' ? settings : null}
      {settingsOpen ? (
        <MatchSettingsDialog returnFocus={matchSettingsAnchor} onClose={closeMatchSettings}>
          {settings}
        </MatchSettingsDialog>
      ) : null}

      {screen === 'game_over' && postGameSummary ? (
        <PostGameScreen
          key={postGameSummary.endedAt}
          postGameSummary={postGameSummary}
          game={game}
          celebrationEnabled={celebrationEnabled}
          reduceCelebrationEffects={reduceCelebrationEffects}
          prefersReducedMotion={prefersReducedMotion}
          isSharing={isSharing}
          shareStatus={shareStatus}
          replayEvents={game?.history ?? []}
          showReplayTimeline={uiPreferences.experimental.replayTimeline}
          showAchievements={uiPreferences.experimental.achievements}
          recentAchievementUnlockLabels={recentAchievementUnlocks.map(achievementLabel)}
          titleRef={postGameTitleRef}
          formatDuration={formatDuration}
          onToggleReduceEffects={(enabled) => setUiPreferences((prev) => ({ ...prev, reducedEffects: enabled }))}
          dailyOutcome={postGameDailyOutcome}
          onStartRematch={retryLocalResult}
          finalPlayActions={localFinalPlay ? (
            <FinalPlayActions replay={localFinalPlay} onWatch={() => setFinalPlay(localFinalPlay)} />
          ) : undefined}
          series={localMatch.series}
          newUnlocks={newUnlocks}
          onWatchReplay={finishedLog ? () => openFinishedReplay(false) : undefined}
          onReviewMatch={reviewAvailable && finishedLog && canOfferReview(finishedLog, finishedSource)
            ? () => openFinishedReplay(true) : undefined}
          onShareImage={() => void sharePostGameImage()}
          onOpenSetup={() => {
            const names = game?.players.map((player) => player.name);
            const controllers = game?.players.map((player) => player.controller ?? 'human');
            const difficulties = game?.players.map((player) => player.botDifficulty ?? 'easy');
            if (names && names.length > 0) {
              syncSetupPlayerNames(names, controllers, difficulties, game?.ruleset);
            }
            setScreen('setup');
            setPostGameSummary(null);
            setError(null);
          }}
          onOpenStats={() => setScreen('stats')}
          onGoHome={goHome}
        />
      ) : null}

      {deckPick ? (
        <DeckPicker
          pile={deckPick.pile}
          count={deckPick.count}
          variant={deckPick.variant}
          onCancel={() => {
            setDeckPick(null);
            setSelectedCardId(null);
          }}
          onConfirm={(pick) => {
            const chosen = { ...deckPick.action, pick } as Action;
            setDeckPick(null);
            if (deckPick.mode === 'multiplayer') {
              setSelectedCardId(null);
              void runMultiplayerActionByPayload(chosen);
            } else {
              runAction(chosen);
            }
          }}
        />
      ) : null}

      {godModeCue ? <span key={godModeCue.token} className={`table-hold-cue ${godModeCue.on ? 'is-on' : 'is-off'}`} aria-hidden="true" onAnimationEnd={() => setGodModeCue(null)} /> : null}

      {riskyActionConfirmation ? (
        <ActionConfirmDialog
          title={riskyActionConfirmation.label}
          previewText={riskyActionConfirmation.previewText}
          riskLevel={riskyActionConfirmation.riskLevel}
          onConfirm={() => {
            if (riskyActionConfirmation.mode === 'multiplayer') {
              void runMultiplayerActionByPayload(riskyActionConfirmation.action);
              setRiskyActionConfirmation(null);
              return;
            }
            runAction(riskyActionConfirmation.action);
          }}
          onCancel={() => setRiskyActionConfirmation(null)}
        />
      ) : null}

      {screen === 'multiplayer' && multiplayerRoomView?.gameState && multiplayerRoomView.role !== 'spectator' && (
        <RoomReturnNotice
          key={`${multiplayerRoomView.roomCode}.${multiplayerRoomView.yourPlayerId}.${multiplayerRoomView.gameState.createdAt}`}
          room={multiplayerRoomView}
        />
      )}

      {screen === 'multiplayer' && multiplayerRoomView && multiplayerSession && multiplayerRoomView.role !== 'spectator' ? (
        <MultiplayerChatDock
          messages={multiplayerRoomView.chatMessages}
          activityFeed={multiplayerRoomView.activityFeed}
          typingNames={multiplayerTypingNames}
          yourPlayerId={multiplayerRoomView.yourPlayerId}
          yourName={multiplayerSession.playerName}
          isOpen={multiplayerChatOpen}
          unreadCount={multiplayerChatUnread}
          shellTone={multiplayerRoomView.started ? 'table-live' : 'lobby-live'}
          disabled={multiplayerLoading || multiplayerCheckpointLoading}
          reactionsEnabled={multiplayerReactionsEnabled}
          onToggle={() => {
            setMultiplayerChatOpen((open) => {
              const nextOpen = !open;
              if (nextOpen) {
                setMultiplayerChatUnread(0);
                const latestId = multiplayerRoomView.chatMessages[multiplayerRoomView.chatMessages.length - 1]?.id ?? 0;
                multiplayerChatLastSeenRef.current = latestId;
              }
              return nextOpen;
            });
          }}
          onSendMessage={(text) => {
            void sendMultiplayerChatMessageAction(text);
            multiplayerTypingSentRef.current = false;
          }}
          onSendReaction={(reaction) => {
            void sendMultiplayerReactionAction(reaction);
          }}
          onTypingChange={handleMultiplayerTypingChange}
        />
      ) : null}

      {(screen === 'home' || screen === 'game' || screen === 'multiplayer' || screen === 'school') && showRulesDrawer ? <RulesDrawer onClose={() => setShowRulesDrawer(false)} onStartFirstGame={screen === 'home' ? startFirstGame : undefined} /> : null}
      {firstGameTipsOn && screen === 'game' && game && prompt ? <FirstGameTips game={game} prompt={prompt} viewerId="p1" onEnd={endFirstGameTips} /> : null}

      <ReportButton getSnapshot={() => ({
        screen,
        game: screen === 'multiplayer' && multiplayerRoomView
          ? { kind: 'online', roomCode: multiplayerRoomView.roomCode, state: multiplayerRoomView.gameState ?? null }
          : game
            ? { kind: isRetry ? 'retry' : 'local', state: game, log: isRetry ? null : replayLogRef.current }
            : null,
        meta: { tableStyle: uiPreferences.tableStyle, textScale: uiPreferences.textScale, tableDensity: uiPreferences.tableDensity },
      })} />
    </GameShell>
  );
}

export default App;
