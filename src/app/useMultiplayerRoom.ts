import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  applyMultiplayerAction,
  checkMultiplayerHealth,
  createMultiplayerRoom,
  deleteMultiplayerCheckpoint,
  disconnectMultiplayerSocketTransport,
  getMultiplayerApiBase,
  getMultiplayerTransportMode,
  joinMultiplayerRoom,
  loadMultiplayerCheckpoint,
  leaveMultiplayerRoom,
  listMultiplayerCheckpoints,
  loadMultiplayerRoomState,
  loadMultiplayerRoomDeck,
  multiplayerErrorMessage,
  pauseMultiplayerRoom,
  reconnectMultiplayerRoom,
  renameMultiplayerSelf,
  rematchMultiplayerRoom,
  resetMultiplayerRoomTurn,
  resumeMultiplayerRoom,
  saveMultiplayerCheckpoint,
  sendMultiplayerChatMessage,
  sendMultiplayerReaction,
  setMultiplayerRoomPreset,
  setMultiplayerRoomVariant,
  setMultiplayerTyping,
  setMultiplayerReady,
  startMultiplayerRoom,
  subscribeMultiplayerTransportMode,
  subscribeMultiplayerRoomEvents,
  undoMultiplayerRoomAction,
} from '../network/multiplayerClient';
import type {
  MultiplayerActionRejectedReason,
  MultiplayerCheckpointSummary,
  MultiplayerConnectionState,
  MultiplayerConnectionUiState,
  MultiplayerEndedReason,
  MultiplayerPausedReason,
  MultiplayerPushState,
  MultiplayerReaction,
  MultiplayerResumeRoomResponse,
  MultiplayerRoomRuntimeState,
  MultiplayerRoomView,
  MultiplayerRoomSessionResponse,
  MultiplayerRoomOptions,
  MultiplayerSession,
  MultiplayerTransportMode,
} from '../network/multiplayerTypes';
import {
  canResumeRecoveryEntry,
  clearExpiredRecoveryEntries,
  createRecoveryEntryFromSession,
  loadRecoveryEntries,
  findAutoResumeEntry,
  isRoomLiveInTab,
  markRoomLiveInTab,
  recoveryEntryToSession,
  removeRecoveryEntry,
  saveRecoveryEntry,
  type MultiplayerRecoveryEntry,
  type MultiplayerRecoveryState,
} from '../persistence/multiplayerRecovery';
import { createTurnBasedRoom, manageMultiplayerBots, setMultiplayerRoomOptions, watchMultiplayerRoom, type BotChange } from '../network/roomFeatures';
import { isTurnRoomCode } from '../network/roomRouting';
import { forgetTurnRoom, rememberTurnRoom } from '../persistence/turnRooms';
import type { GrowthMetricEvent } from '../stats';
import { normalizeMultiplayerSessionPreset, type MultiplayerSessionPresetId } from '../ui/experience';
import type { Action, GameVariant } from '../engine';

const TURN_ROOM_POLL_MS = 30_000;

interface UseMultiplayerRoomOptions {
  enabled: boolean;
  pollIntervalMs?: number;
  pushEnabled?: boolean;
  reactionsEnabled?: boolean;
  onMetricEvent?: (event: GrowthMetricEvent) => void;
}

export type MultiplayerRecoveryReason = 'room_not_found' | 'reconnect_expired';

export interface MultiplayerRecoveryNotice {
  roomCode: string;
  reason: MultiplayerRecoveryReason;
}

export interface MultiplayerReconnectDiagnostics {
  roomCode: string | null;
  seatId: string | null;
  pushState: MultiplayerPushState;
  transportMode: MultiplayerTransportMode;
  reconnectAttempt: number;
  lastClientVersion: number | null;
  lastServerVersion: number | null;
  lastReconnectError: string | null;
  roomRuntimeState: MultiplayerRoomRuntimeState | null;
  pausedReason: MultiplayerPausedReason | null;
  endedReason: MultiplayerEndedReason | null;
}
const RECONNECT_BACKOFF_BASE_MS = 500;
const RECONNECT_BACKOFF_MAX_MS = 8_000;
const RECONNECT_JITTER_RATIO = 0.2;
const RECONNECT_TOTAL_BUDGET_MS = 30_000;
const PUSH_CONNECT_TIMEOUT_MS = 5_000;

export function isTransportReconnectableError(code: string): boolean {
  return code === 'request_failed' || code === 'network_unavailable';
}

export function computeReconnectDelayMs(
  attemptIndex: number,
  random: () => number = Math.random,
): number {
  if (attemptIndex <= 1) return 0;
  const exponent = Math.max(0, attemptIndex - 2);
  const baseDelay = Math.min(RECONNECT_BACKOFF_MAX_MS, RECONNECT_BACKOFF_BASE_MS * (2 ** exponent));
  const sampled = random();
  const normalizedSample = Number.isFinite(sampled) ? Math.min(1, Math.max(0, sampled)) : 0.5;
  const jitterMultiplier = 1 + ((normalizedSample * 2) - 1) * RECONNECT_JITTER_RATIO;
  return Math.max(0, Math.round(baseDelay * jitterMultiplier));
}

// A retry after a lost leave acknowledgement may report the old seat already gone.
function seatGone(error: unknown): boolean {
  return error instanceof Error && ['invalid_session', 'invalid_token', 'seat_not_found', 'seat_timed_out',
    'room_closed', 'room_not_found', 'reconnect_expired'].includes(error.message);
}

function sanitizeName(input: string): string {
  // A blank name goes to the server as blank, which assigns the seat's default.
  return input.trim().slice(0, 28);
}

function sanitizeRoomCode(input: string): string {
  const invite = input.match(/(?:https?:\/\/[^\s/]+\/|monopolydeal:\/\/)join\/([a-z0-9]{4,8})(?=[/?#\s]|$)/i);
  return (invite?.[1] ?? input).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

function hasExplicitJoinPath(pathname: string): boolean {
  return /^\/join\/[A-Za-z0-9]{4,8}\/?$/.test(pathname);
}

function createClientActionId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

interface ActionRejectedErrorPayload {
  error: 'action_rejected';
  reason: MultiplayerActionRejectedReason;
  serverStateVersion: number;
  requiresResync: boolean;
  message?: string;
}

function parseActionRejectedError(error: unknown): ActionRejectedErrorPayload | null {
  if (!(error instanceof Error) || error.message !== 'action_rejected') return null;
  const details = (error as Error & { details?: unknown }).details;
  if (!details || typeof details !== 'object') return null;
  const payload = details as Partial<ActionRejectedErrorPayload>;
  if (payload.error !== 'action_rejected') return null;
  if (
    payload.reason !== 'stale_state'
    && payload.reason !== 'not_your_turn'
    && payload.reason !== 'invalid_action'
    && payload.reason !== 'prompt_mismatch'
  ) {
    return null;
  }
  if (!Number.isFinite(payload.serverStateVersion) || typeof payload.requiresResync !== 'boolean') return null;
  return payload as ActionRejectedErrorPayload;
}

function isLocalApiBase(apiBase: string): boolean {
  try {
    const parsed = new URL(apiBase);
    return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '::1';
  } catch {
    return false;
  }
}

function isStaleSessionCode(code: string): code is MultiplayerRecoveryReason {
  return code === 'room_not_found' || code === 'reconnect_expired';
}

function normalizeRoomViewPayload(loaded: MultiplayerRoomView): MultiplayerRoomView {
  return {
    ...loaded,
    variant: loaded.variant ?? 'classic',
    presetId: normalizeMultiplayerSessionPreset(loaded.presetId),
    players: loaded.players.map((player) => ({
      ...player,
      ready: Boolean(player.ready),
    })),
    activityFeed: Array.isArray(loaded.activityFeed) ? loaded.activityFeed : [],
    chatMessages: Array.isArray(loaded.chatMessages) ? loaded.chatMessages : [],
    typingPlayerIds: Array.isArray(loaded.typingPlayerIds) ? loaded.typingPlayerIds : [],
    lastEventId: Number.isFinite(loaded.lastEventId) ? loaded.lastEventId : loaded.revision,
    canRematch: Boolean(loaded.canRematch),
  };
}

function isResumeHandshakeResponse(
  response: MultiplayerRoomSessionResponse | MultiplayerResumeRoomResponse,
): response is MultiplayerResumeRoomResponse {
  return typeof (response as MultiplayerResumeRoomResponse).status === 'string'
    && typeof (response as MultiplayerResumeRoomResponse).requiresFullResync === 'boolean';
}

function resolveSessionIdentityFields(response: {
  seatId?: string;
  resumeToken?: string;
  playerId?: string;
  sessionToken?: string;
}): {
  seatId: string;
  resumeToken: string;
  playerId: string;
  sessionToken: string;
} | null {
  const seatId = response.seatId ?? response.playerId;
  const resumeToken = response.resumeToken ?? response.sessionToken;
  const playerId = response.playerId ?? seatId;
  const sessionToken = response.sessionToken ?? resumeToken;
  if (!seatId || !resumeToken || !playerId || !sessionToken) return null;
  return { seatId, resumeToken, playerId, sessionToken };
}

export function mapConnectionUiState(
  connectionState: MultiplayerConnectionState,
  errorCode: string | null,
  roomRuntimeState?: MultiplayerRoomRuntimeState,
): MultiplayerConnectionUiState {
  if (roomRuntimeState === 'ended_timeout') return 'room_ended';
  if (errorCode === 'reconnect_expired' || errorCode === 'seat_timed_out') return 'timed_out';
  if (errorCode === 'room_not_found' || errorCode === 'room_closed') return 'room_ended';
  if (errorCode === 'invalid_token' || errorCode === 'protocol_mismatch') return 'resume_failed';
  if (connectionState === 'reconnecting') return 'reconnecting_attempting';
  if (connectionState === 'connecting') return 'reconnect_handshake_pending';
  return 'connected';
}

export function useMultiplayerRoom({
  enabled,
  pollIntervalMs = 2_000,
  pushEnabled = true,
  reactionsEnabled = true,
  onMetricEvent,
}: UseMultiplayerRoomOptions) {
  const [apiBase] = useState(() => getMultiplayerApiBase());
  const [isLocalDevApi] = useState(() => isLocalApiBase(apiBase));
  const [playerName, setPlayerName] = useState('Player');
  const [joinCode, setJoinCode] = useState('');
  const [session, setSession] = useState<MultiplayerSession | null>(null);
  const [roomView, setRoomView] = useState<MultiplayerRoomView | null>(null);
  const [recoveryEntries, setRecoveryEntries] = useState<MultiplayerRecoveryEntry[]>(() => clearExpiredRecoveryEntries());
  const [connectionState, setConnectionState] = useState<MultiplayerConnectionState>('idle');
  const [pushState, setPushState] = useState<MultiplayerPushState>(pushEnabled ? 'connecting' : 'disabled');
  const [transportMode, setTransportMode] = useState<MultiplayerTransportMode>(() => getMultiplayerTransportMode());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState<MultiplayerRecoveryNotice | null>(null);
  const [connectionUiStateOverride, setConnectionUiStateOverride] = useState<MultiplayerConnectionUiState | null>(null);
  const [healthOk, setHealthOk] = useState<boolean | null>(null);
  /** Set once a room loads, which proves the service answers. */
  const serviceReachedRef = useRef(false);
  const actionInFlight = useRef(false);
  const joining = useRef(false);
  const latestSeat = useRef<{ view: MultiplayerRoomView; seat: MultiplayerSession } | null>(null);
  const legacyReconnectAttemptRef = useRef(0);
  const reconnectLoopActiveRef = useRef(false);
  const reconnectLoopAttemptRef = useRef(0);
  const reconnectLoopStartedAtRef = useRef<number | null>(null);
  const reconnectLoopTimerRef = useRef<number | null>(null);
  const reconnectLoopRunnerRef = useRef<((activeSession?: MultiplayerSession | null) => void) | null>(null);
  const reconnectLastErrorCodeRef = useRef<string | null>(null);
  const reconnectAutoRetryBlockedRef = useRef(false);
  const autoReconnectAttemptedRef = useRef(false);
  const sessionOperationVersionRef = useRef(0);
  const [checkpointLoading, setCheckpointLoading] = useState(false);
  const [hostChangeNotice, setHostChangeNotice] = useState<string | null>(null);
  const lastHostPlayerIdRef = useRef<string | null>(null);
  const lastEventIdRef = useRef(0);
  const pushRefreshInFlightRef = useRef(false);
  const pushRefreshQueuedRef = useRef(false);
  const pushFallbackMetricSentRef = useRef(false);
  const reconnectInFlightRef = useRef<Promise<boolean> | null>(null);
  const recoveredUiTimerRef = useRef<number | null>(null);
  const diagnosticsClientVersionRef = useRef<number | null>(null);

  const expectedRevision = roomView?.revision;
  const primaryRecoveryEntry = useMemo(() => recoveryEntries[0] ?? null, [recoveryEntries]);

  const persistRecoveryEntry = useCallback((entry: MultiplayerRecoveryEntry) => {
    const next = saveRecoveryEntry(entry);
    setRecoveryEntries(next);
    return next;
  }, []);

  const deleteRecoveryEntry = useCallback((identity: { roomCode: string; seatId?: string; playerId?: string }) => {
    const next = removeRecoveryEntry(identity);
    setRecoveryEntries(next);
    return next;
  }, []);

  const upsertRecoveryFromSession = useCallback((
    activeSession: MultiplayerSession,
    overrides: Partial<MultiplayerRecoveryEntry> = {},
  ) => {
    return persistRecoveryEntry(createRecoveryEntryFromSession(activeSession, {
      lastSeenAt: Date.now(),
      ...overrides,
    }));
  }, [persistRecoveryEntry]);

  const markRecoveryEntryState = useCallback((
    activeSession: MultiplayerSession,
    recoveryState: MultiplayerRecoveryState,
    options: { dropCredentials?: boolean; lastKnownStatus?: MultiplayerRecoveryEntry['lastKnownStatus']; lastKnownRuntimeState?: MultiplayerRecoveryEntry['lastKnownRuntimeState'] } = {},
  ) => {
    return upsertRecoveryFromSession(activeSession, {
      recoveryState,
      lastKnownStatus: options.lastKnownStatus,
      lastKnownRuntimeState: options.lastKnownRuntimeState,
      seatId: options.dropCredentials ? undefined : activeSession.seatId ?? activeSession.playerId,
      resumeToken: options.dropCredentials ? undefined : activeSession.resumeToken ?? activeSession.sessionToken,
      playerId: options.dropCredentials ? undefined : activeSession.playerId,
      sessionToken: options.dropCredentials ? undefined : activeSession.sessionToken,
    });
  }, [upsertRecoveryFromSession]);

  const clearReconnectLoopTimer = useCallback(() => {
    if (reconnectLoopTimerRef.current != null) {
      window.clearTimeout(reconnectLoopTimerRef.current);
      reconnectLoopTimerRef.current = null;
    }
  }, []);

  const stopReconnectLoop = useCallback(() => {
    clearReconnectLoopTimer();
    reconnectLoopActiveRef.current = false;
    reconnectLoopAttemptRef.current = 0;
    reconnectLoopStartedAtRef.current = null;
  }, [clearReconnectLoopTimer]);

  const clearError = useCallback(() => {
    setError(null);
    setErrorCode(null);
  }, []);

  const clearRecoveredUiTimer = useCallback(() => {
    if (recoveredUiTimerRef.current != null) {
      window.clearTimeout(recoveredUiTimerRef.current);
      recoveredUiTimerRef.current = null;
    }
  }, []);

  const setRecoveredUiState = useCallback(() => {
    clearRecoveredUiTimer();
    setConnectionUiStateOverride('recovered');
    recoveredUiTimerRef.current = window.setTimeout(() => {
      setConnectionUiStateOverride(null);
      recoveredUiTimerRef.current = null;
    }, 1_250);
  }, [clearRecoveredUiTimer]);

  const setErrorFromCode = useCallback((code: string) => {
    setErrorCode(code);
    setError(multiplayerErrorMessage(code));
  }, []);

  const nextSessionOperationVersion = useCallback(() => {
    sessionOperationVersionRef.current += 1;
    return sessionOperationVersionRef.current;
  }, []);

  const clearSession = useCallback(() => {
    nextSessionOperationVersion();
    stopReconnectLoop();
    reconnectLastErrorCodeRef.current = null;
    reconnectAutoRetryBlockedRef.current = false;
    setSession(null);
    latestSeat.current = null;
    markRoomLiveInTab(null);
    setRoomView(null);
    setHostChangeNotice(null);
    clearRecoveredUiTimer();
    setConnectionUiStateOverride(null);
    lastHostPlayerIdRef.current = null;
    lastEventIdRef.current = 0;
    disconnectMultiplayerSocketTransport();
  }, [clearRecoveredUiTimer, nextSessionOperationVersion, stopReconnectLoop]);

  const recoverStaleSession = useCallback((reason: MultiplayerRecoveryReason, staleSession?: MultiplayerSession | null) => {
    const roomCode = staleSession?.roomCode ?? '';
    if (staleSession) {
      markRecoveryEntryState(
        staleSession,
        reason === 'reconnect_expired' ? 'expired' : 'room_closed',
        {
          dropCredentials: true,
          lastKnownStatus: roomView?.status,
          lastKnownRuntimeState: roomView?.roomRuntimeState ?? null,
        },
      );
    }
    clearSession();
    clearError();
    setConnectionState('idle');
    setConnectionUiStateOverride(reason === 'reconnect_expired' ? 'timed_out' : 'room_ended');
    if (roomCode) {
      setJoinCode(roomCode);
      if (staleSession?.playerName) {
        setPlayerName(staleSession.playerName);
      }
      setRecoveryNotice({ roomCode, reason });
    } else {
      setRecoveryNotice(null);
    }
  }, [clearError, clearSession, markRecoveryEntryState, roomView?.roomRuntimeState, roomView?.status]);

  const applyHydratedRoomView = useCallback((loaded: MultiplayerRoomView, activeSession: MultiplayerSession) => {
    // A poll sent before a rename can return after the new authoritative state.
    const previous = latestSeat.current;
    if (previous?.seat.sessionToken === activeSession.sessionToken && previous.view.roomCode === loaded.roomCode
      && previous.view.revision > loaded.revision) return previous.seat;
    const confirmed = loaded.players.find(player => player.id === activeSession.playerId)?.name;
    if (confirmed && confirmed !== activeSession.playerName) {
      activeSession = { ...activeSession, playerName: confirmed };
      setSession(activeSession);
      setPlayerName(confirmed);
      if (isTurnRoomCode(activeSession.roomCode)) rememberTurnRoom(activeSession);
    }
    latestSeat.current = { view: loaded, seat: activeSession };
    if (lastHostPlayerIdRef.current && lastHostPlayerIdRef.current !== loaded.hostPlayerId) {
      const hostName = loaded.players.find((player) => player.id === loaded.hostPlayerId)?.name ?? loaded.hostPlayerId;
      setHostChangeNotice(`${hostName} is now host.`);
    }
    lastHostPlayerIdRef.current = loaded.hostPlayerId;
    lastEventIdRef.current = Math.max(lastEventIdRef.current, loaded.lastEventId ?? loaded.revision);

    setRoomView(loaded);
    diagnosticsClientVersionRef.current = loaded.revision;
    setConnectionState('connected');
    reconnectAutoRetryBlockedRef.current = false;
    clearError();
    setRecoveryNotice(null);
    upsertRecoveryFromSession(activeSession, {
      reconnectDeadlineMs: loaded.reconnectDeadlineMs ?? activeSession.reconnectDeadlineMs,
      lastKnownStatus: loaded.status,
      lastKnownMatch: loaded.role === 'spectator' ? undefined : loaded.gameState?.createdAt,
      lastKnownRuntimeState: loaded.roomRuntimeState ?? null,
      recoveryState: 'resumable',
    });
    return activeSession;
  }, [clearError, upsertRecoveryFromSession]);

  const refreshRoom = useCallback(async (activeSession?: MultiplayerSession | null): Promise<MultiplayerRoomView | null> => {
    const current = activeSession ?? session;
    if (!current) return null;
    const operationVersion = sessionOperationVersionRef.current;
    let loaded: MultiplayerRoomView;
    try {
      loaded = await loadMultiplayerRoomState(current, apiBase);
    } catch (refreshError) {
      const code = refreshError instanceof Error ? refreshError.message : 'request_failed';
      setErrorFromCode(code);
      if (isStaleSessionCode(code)) {
        recoverStaleSession(code, current);
        return null;
      }
      throw refreshError;
    }
    if (operationVersion !== sessionOperationVersionRef.current) return null;
    const next = normalizeRoomViewPayload(loaded);
    applyHydratedRoomView(next, current);
    return next;
  }, [apiBase, applyHydratedRoomView, recoverStaleSession, session, setErrorFromCode]);

  interface ReconnectSessionOptions {
    suppressTerminalUi?: boolean;
    suppressReconnectMetrics?: boolean;
  }

  const reconnectSession = useCallback(async (
    activeSession?: MultiplayerSession | null,
    options: ReconnectSessionOptions = {},
  ): Promise<boolean> => {
    const current = activeSession ?? session;
    if (!current) return false;
    const operationVersion = sessionOperationVersionRef.current;
    onMetricEvent?.('multiplayer_resume_attempt');
    setConnectionUiStateOverride('reconnect_handshake_pending');
    diagnosticsClientVersionRef.current = expectedRevision ?? roomView?.revision ?? diagnosticsClientVersionRef.current;
    try {
      const reconnected = await reconnectMultiplayerRoom(current, apiBase, expectedRevision);
      reconnectLastErrorCodeRef.current = null;
      if (operationVersion !== sessionOperationVersionRef.current) return false;

        if (isResumeHandshakeResponse(reconnected)) {
          if (reconnected.status !== 'ok') {
            if (reconnected.status === 'seat_timed_out') {
              reconnectLastErrorCodeRef.current = 'reconnect_expired';
              setErrorFromCode('seat_timed_out');
              recoverStaleSession('reconnect_expired', current);
            } else if (reconnected.status === 'room_closed' || reconnected.status === 'seat_not_found') {
              reconnectLastErrorCodeRef.current = 'room_not_found';
              setErrorFromCode('room_closed');
              recoverStaleSession('room_not_found', current);
            } else {
              reconnectLastErrorCodeRef.current = reconnected.status;
              setErrorFromCode(reconnected.status);
              markRecoveryEntryState(current, 'resume_failed', {
                dropCredentials: reconnected.status === 'invalid_token' || reconnected.status === 'protocol_mismatch',
                lastKnownStatus: roomView?.status,
                lastKnownRuntimeState: roomView?.roomRuntimeState ?? null,
              });
              if (!options.suppressTerminalUi) {
                setConnectionUiStateOverride('resume_failed');
              }
            }
          onMetricEvent?.('multiplayer_resume_failure');
          if (!options.suppressReconnectMetrics) {
            onMetricEvent?.('multiplayer_reconnect_failed');
          }
          return false;
        }

        const identities = resolveSessionIdentityFields(reconnected);
        if (!identities) {
          reconnectLastErrorCodeRef.current = 'invalid_token';
          setErrorFromCode('invalid_token');
          markRecoveryEntryState(current, 'resume_failed', {
            dropCredentials: true,
            lastKnownStatus: roomView?.status,
            lastKnownRuntimeState: roomView?.roomRuntimeState ?? null,
          });
          if (!options.suppressTerminalUi) {
            setConnectionUiStateOverride('resume_failed');
          }
          onMetricEvent?.('multiplayer_resume_failure');
          if (!options.suppressReconnectMetrics) {
            onMetricEvent?.('multiplayer_reconnect_failed');
          }
          return false;
        }

        const nextSession: MultiplayerSession = {
          version: 1,
          roomCode: reconnected.roomCode,
          seatId: identities.seatId,
          resumeToken: identities.resumeToken,
          playerId: identities.playerId,
          sessionToken: identities.sessionToken,
          playerName: current.playerName,
          reconnectDeadlineMs: reconnected.reconnectDeadlineMs ?? current.reconnectDeadlineMs,
        };
        setSession(nextSession);
        upsertRecoveryFromSession(nextSession, { recoveryState: 'reconnecting' });
        setConnectionUiStateOverride('resync_pending');
        onMetricEvent?.('multiplayer_resync_started');
        if (reconnected.snapshot) {
          const normalizedSnapshot = normalizeRoomViewPayload(reconnected.snapshot);
          applyHydratedRoomView(normalizedSnapshot, nextSession);
        } else {
          await refreshRoom(nextSession);
        }
        onMetricEvent?.('multiplayer_resync_completed');
        if (operationVersion !== sessionOperationVersionRef.current) return false;
        setConnectionState('connected');
        setRecoveryNotice(null);
        onMetricEvent?.('multiplayer_resume_success');
        setRecoveredUiState();
        if (!options.suppressReconnectMetrics) {
          onMetricEvent?.('multiplayer_reconnect_success');
        }
        return true;
      }

      const identities = resolveSessionIdentityFields(reconnected);
      if (!identities) {
        throw new Error('invalid_session');
      }
      const nextSession: MultiplayerSession = {
        version: 1,
        roomCode: reconnected.roomCode,
        seatId: identities.seatId,
        resumeToken: identities.resumeToken,
        playerId: identities.playerId,
        sessionToken: identities.sessionToken,
        playerName: current.playerName,
        reconnectDeadlineMs: reconnected.reconnectDeadlineMs,
      };
      setSession(nextSession);
      upsertRecoveryFromSession(nextSession, { recoveryState: 'reconnecting' });
      setConnectionUiStateOverride('resync_pending');
      onMetricEvent?.('multiplayer_resync_started');
      await refreshRoom(nextSession);
      onMetricEvent?.('multiplayer_resync_completed');
      if (operationVersion !== sessionOperationVersionRef.current) return false;
      setConnectionState('connected');
      setRecoveryNotice(null);
      onMetricEvent?.('multiplayer_resume_success');
      setRecoveredUiState();
      if (!options.suppressReconnectMetrics) {
        onMetricEvent?.('multiplayer_reconnect_success');
      }
      return true;
    } catch (reconnectError) {
      const code = reconnectError instanceof Error ? reconnectError.message : 'request_failed';
      reconnectLastErrorCodeRef.current = code;
      setErrorFromCode(code);
      if (isStaleSessionCode(code)) {
        recoverStaleSession(code, current);
      } else if (!options.suppressTerminalUi) {
        markRecoveryEntryState(current, 'resume_failed', {
          lastKnownStatus: roomView?.status,
          lastKnownRuntimeState: roomView?.roomRuntimeState ?? null,
        });
        setConnectionUiStateOverride('resume_failed');
      }
      onMetricEvent?.('multiplayer_resume_failure');
      if (!options.suppressReconnectMetrics) {
        onMetricEvent?.('multiplayer_reconnect_failed');
      }
      return false;
    }
  }, [
    apiBase,
    applyHydratedRoomView,
    expectedRevision,
    markRecoveryEntryState,
    onMetricEvent,
    recoverStaleSession,
    refreshRoom,
    roomView?.roomRuntimeState,
    roomView?.revision,
    roomView?.status,
    session,
    setErrorFromCode,
    setRecoveredUiState,
    upsertRecoveryFromSession,
  ]);

  const reconnectSessionSingleFlight = useCallback((
    activeSession?: MultiplayerSession | null,
    options?: ReconnectSessionOptions,
  ): Promise<boolean> => {
    if (reconnectInFlightRef.current) {
      return reconnectInFlightRef.current;
    }
    const run = reconnectSession(activeSession, options)
      .finally(() => {
        reconnectInFlightRef.current = null;
      });
    reconnectInFlightRef.current = run;
    return run;
  }, [reconnectSession]);

  const scheduleReconnectAttempt = useCallback((delayMs: number, activeSession?: MultiplayerSession | null) => {
    if (!reconnectLoopActiveRef.current) return;
    clearReconnectLoopTimer();
    reconnectLoopTimerRef.current = window.setTimeout(() => {
      reconnectLoopTimerRef.current = null;
      reconnectLoopRunnerRef.current?.(activeSession);
    }, Math.max(0, Math.floor(delayMs)));
  }, [clearReconnectLoopTimer]);

  const markReconnectLoopTerminalFailure = useCallback((code: string) => {
    stopReconnectLoop();
    reconnectAutoRetryBlockedRef.current = true;
    if (session) {
      markRecoveryEntryState(session, 'resume_failed', {
        lastKnownStatus: roomView?.status,
        lastKnownRuntimeState: roomView?.roomRuntimeState ?? null,
      });
    }
    setConnectionState('disconnected');
    setConnectionUiStateOverride('resume_failed');
    setErrorFromCode(code);
    onMetricEvent?.('multiplayer_reconnect_failed');
  }, [markRecoveryEntryState, onMetricEvent, roomView?.roomRuntimeState, roomView?.status, session, setErrorFromCode, stopReconnectLoop]);

  const runReconnectAttempt = useCallback(async (activeSession?: MultiplayerSession | null) => {
    if (!reconnectLoopActiveRef.current) return;
    const current = activeSession ?? session;
    if (!current) {
      stopReconnectLoop();
      return;
    }
    const startedAt = reconnectLoopStartedAtRef.current ?? Date.now();
    if (reconnectLoopStartedAtRef.current == null) {
      reconnectLoopStartedAtRef.current = startedAt;
    }
    const elapsedBeforeAttempt = Date.now() - startedAt;
    if (elapsedBeforeAttempt >= RECONNECT_TOTAL_BUDGET_MS) {
      markReconnectLoopTerminalFailure(reconnectLastErrorCodeRef.current ?? 'request_failed');
      return;
    }

    reconnectLoopAttemptRef.current += 1;
    setConnectionState('reconnecting');
    setConnectionUiStateOverride('reconnecting_attempting');

    const recovered = await reconnectSessionSingleFlight(current, {
      suppressTerminalUi: true,
      suppressReconnectMetrics: true,
    });
    if (!reconnectLoopActiveRef.current) return;
    if (recovered) {
      stopReconnectLoop();
      reconnectAutoRetryBlockedRef.current = false;
      onMetricEvent?.('multiplayer_reconnect_success');
      return;
    }

    const failureCode = reconnectLastErrorCodeRef.current;
    if (failureCode && isStaleSessionCode(failureCode)) {
      stopReconnectLoop();
      return;
    }
    if (failureCode && !isTransportReconnectableError(failureCode)) {
      markReconnectLoopTerminalFailure(failureCode);
      return;
    }

    const elapsedAfterAttempt = Date.now() - startedAt;
    const remainingBudgetMs = RECONNECT_TOTAL_BUDGET_MS - elapsedAfterAttempt;
    if (remainingBudgetMs <= 0) {
      markReconnectLoopTerminalFailure(failureCode ?? 'request_failed');
      return;
    }
    const nextAttemptIndex = reconnectLoopAttemptRef.current + 1;
    const nextDelayMs = Math.min(remainingBudgetMs, computeReconnectDelayMs(nextAttemptIndex));
    scheduleReconnectAttempt(nextDelayMs, current);
  }, [
    markReconnectLoopTerminalFailure,
    onMetricEvent,
    reconnectSessionSingleFlight,
    scheduleReconnectAttempt,
    session,
    stopReconnectLoop,
  ]);

  useEffect(() => {
    reconnectLoopRunnerRef.current = (activeSession?: MultiplayerSession | null) => {
      void runReconnectAttempt(activeSession);
    };
    return () => {
      reconnectLoopRunnerRef.current = null;
    };
  }, [runReconnectAttempt]);

  const startReconnectLoop = useCallback((activeSession?: MultiplayerSession | null) => {
    if (reconnectAutoRetryBlockedRef.current) return;
    if (reconnectLoopActiveRef.current || reconnectInFlightRef.current) return;
    const current = activeSession ?? session;
    if (!current) return;
    reconnectLoopRunnerRef.current = (nextSession?: MultiplayerSession | null) => {
      void runReconnectAttempt(nextSession);
    };
    reconnectLoopActiveRef.current = true;
    reconnectLoopAttemptRef.current = 0;
    reconnectLoopStartedAtRef.current = Date.now();
    setConnectionState('reconnecting');
    setConnectionUiStateOverride('socket_disconnected');
    void runReconnectAttempt(current);
  }, [runReconnectAttempt, session]);

  const refreshFromPush = useCallback(() => {
    if (pushRefreshInFlightRef.current) {
      pushRefreshQueuedRef.current = true;
      return;
    }
    pushRefreshInFlightRef.current = true;
    refreshRoom()
      .catch((refreshError) => {
        const code = refreshError instanceof Error ? refreshError.message : 'request_failed';
        if (connectionState !== 'disconnected' && isTransportReconnectableError(code)) {
          startReconnectLoop();
          return;
        }
        setConnectionState('reconnecting');
      })
      .finally(() => {
        pushRefreshInFlightRef.current = false;
        if (pushRefreshQueuedRef.current) {
          pushRefreshQueuedRef.current = false;
          refreshFromPush();
        }
      });
  }, [connectionState, refreshRoom, startReconnectLoop]);

  const refreshOnRevisionConflict = useCallback(async (code: string, activeSession: MultiplayerSession) => {
    if (code !== 'revision_conflict') return;
    await refreshRoom(activeSession).catch(() => {
      // Keep original conflict message if refresh fails.
    });
  }, [refreshRoom]);

  const findRecoveryEntryForRoom = useCallback((roomCode: string) => {
    const normalizedRoomCode = sanitizeRoomCode(roomCode);
    const currentEntries = clearExpiredRecoveryEntries();
    setRecoveryEntries(currentEntries);
    return currentEntries.find((entry) => entry.roomCode === normalizedRoomCode) ?? null;
  }, []);

  const resumeRecoveryEntry = useCallback(async (entry: MultiplayerRecoveryEntry): Promise<boolean> => {
    const nextSession = recoveryEntryToSession(entry);
    if (!nextSession) return false;
    setPlayerName(entry.playerName);
    setJoinCode(entry.roomCode);
    setSession(nextSession);
    persistRecoveryEntry({
      ...entry,
      recoveryState: 'reconnecting',
      lastSeenAt: Date.now(),
      userExited: false,
    });
    return reconnectSessionSingleFlight(nextSession);
  }, [persistRecoveryEntry, reconnectSessionSingleFlight]);

  useEffect(() => {
    const code = session?.roomCode;
    if (!code || roomView?.roomCode !== code) return;
    markRoomLiveInTab(code);
    // Preserve an incoming invite until the selected room actually loads.
    if (hasExplicitJoinPath(window.location.pathname) && window.location.pathname !== `/join/${code}`) {
      window.history.replaceState(window.history.state, '', `/join/${code}`);
    }
  }, [roomView?.roomCode, session?.roomCode]);

  const hostRoom = useCallback(async (mode: 'live' | 'turn' = 'live'): Promise<boolean> => {
    setLoading(true);
    setConnectionState('connecting');
    setConnectionUiStateOverride(null);
    clearError();
    try {
      reconnectAutoRetryBlockedRef.current = false;
      const nextName = sanitizeName(playerName);
      const created = mode === 'turn' ? await createTurnBasedRoom(nextName) : await createMultiplayerRoom(nextName, apiBase);
      const identities = resolveSessionIdentityFields(created);
      if (!identities) {
        throw new Error('invalid_session');
      }
      const nextSession: MultiplayerSession = {
        version: 1,
        roomCode: created.roomCode,
        seatId: identities.seatId,
        resumeToken: identities.resumeToken,
        playerId: identities.playerId,
        sessionToken: identities.sessionToken,
        playerName: nextName || 'Player',
        reconnectDeadlineMs: created.reconnectDeadlineMs,
      };
      setPlayerName(nextName);
      setJoinCode(created.roomCode);
      setSession(nextSession);
      upsertRecoveryFromSession(nextSession);
      setRecoveryNotice(null);
      if (mode === 'turn') {
        rememberTurnRoom(nextSession);
      } else {
        // New live rooms let a bot cover a dropped seat. The host can turn it off in the lobby.
        await setMultiplayerRoomOptions(nextSession, { botFill: true }, apiBase).catch(() => undefined);
      }
      await refreshRoom(nextSession);
      onMetricEvent?.('multiplayer_host_started');
      onMetricEvent?.('lan_room_hosted');
      return true;
    } catch (hostError) {
      const code = hostError instanceof Error ? hostError.message : 'request_failed';
      setErrorFromCode(code);
      setConnectionState('disconnected');
      return false;
    } finally {
      setLoading(false);
    }
  }, [apiBase, clearError, onMetricEvent, playerName, refreshRoom, setErrorFromCode, upsertRecoveryFromSession]);

  /** Takes a place in the room's audience, with every hand hidden. */
  const watchRoom = useCallback(async (): Promise<boolean> => {
    setLoading(true);
    setConnectionState('connecting');
    setConnectionUiStateOverride(null);
    clearError();
    try {
      const nextName = sanitizeName(playerName);
      const watched = await watchMultiplayerRoom(sanitizeRoomCode(joinCode), nextName, apiBase);
      const identities = resolveSessionIdentityFields(watched);
      if (!identities) throw new Error('invalid_session');
      const nextSession: MultiplayerSession = {
        version: 1,
        roomCode: watched.roomCode,
        seatId: identities.seatId,
        resumeToken: identities.resumeToken,
        playerId: identities.playerId,
        sessionToken: identities.sessionToken,
        playerName: nextName || 'Spectator',
        reconnectDeadlineMs: watched.reconnectDeadlineMs,
      };
      setSession(nextSession);
      setRecoveryNotice(null);
      await refreshRoom(nextSession);
      return true;
    } catch (watchError) {
      setErrorFromCode(watchError instanceof Error ? watchError.message : 'request_failed');
      setConnectionState('disconnected');
      return false;
    } finally {
      setLoading(false);
    }
  }, [apiBase, clearError, joinCode, playerName, refreshRoom, setErrorFromCode]);

  /** Returns to a turn-by-turn room from the list of rooms this browser is in. */
  const openTurnRoom = useCallback(async (saved: MultiplayerSession): Promise<boolean> => {
    setLoading(true);
    clearError();
    try {
      setSession(saved);
      setJoinCode(saved.roomCode);
      await refreshRoom(saved);
      return true;
    } catch (openError) {
      const code = openError instanceof Error ? openError.message : 'request_failed';
      if (code === 'room_not_found' || code === 'invalid_session') forgetTurnRoom(saved.roomCode);
      setSession(null);
      setErrorFromCode(code);
      return false;
    } finally {
      setLoading(false);
    }
  }, [clearError, refreshRoom, setErrorFromCode]);

  const setRoomOptions = useCallback(async (changes: Partial<MultiplayerRoomOptions>) => {
    const current = session;
    if (!current) return;
    setLoading(true);
    clearError();
    try {
      await setMultiplayerRoomOptions(current, changes, apiBase);
      await refreshRoom(current);
    } catch (optionsError) {
      setErrorFromCode(optionsError instanceof Error ? optionsError.message : 'request_failed');
    } finally {
      setLoading(false);
    }
  }, [apiBase, clearError, refreshRoom, session, setErrorFromCode]);

  const manageBots = useCallback(async (change: BotChange) => {
    const current = session;
    if (!current) return;
    setLoading(true);
    clearError();
    try {
      await manageMultiplayerBots(current, change, apiBase);
      await refreshRoom(current);
    } catch (botError) {
      setErrorFromCode(botError instanceof Error ? botError.message : 'request_failed');
    } finally {
      setLoading(false);
    }
  }, [apiBase, clearError, refreshRoom, session, setErrorFromCode]);

  const renameSelf = useCallback(async (draft: string): Promise<boolean> => {
    const latest = latestSeat.current;
    const name = draft.trim();
    if (!latest || !name || name.length > 28 || latest.view.status === 'active' || latest.view.role === 'spectator') return false;
    const { seat, view } = latest;
    if (name === seat.playerName) return true;
    const version = sessionOperationVersionRef.current;
    setLoading(true);
    clearError();
    try {
      await renameMultiplayerSelf(seat, name, apiBase, view.revision);
      if (version !== sessionOperationVersionRef.current) return false;
      const confirmed = await refreshRoom(seat);
      return Boolean(confirmed && confirmed.revision > view.revision);
    } catch (error) {
      if (version !== sessionOperationVersionRef.current) return false;
      const code = error instanceof Error ? error.message : 'request_failed';
      await refreshOnRevisionConflict(code, seat);
      setErrorFromCode(code);
      return false;
    } finally {
      setLoading(false);
    }
  }, [apiBase, clearError, refreshOnRevisionConflict, refreshRoom, setErrorFromCode]);

  const joinRoom = useCallback(async (): Promise<boolean> => {
    if (joining.current) return false;
    joining.current = true;
    setLoading(true);
    setConnectionState('connecting');
    setConnectionUiStateOverride(null);
    clearError();
    try {
      reconnectAutoRetryBlockedRef.current = false;
      const nextName = sanitizeName(playerName);
      const roomCode = sanitizeRoomCode(joinCode);
      const reconnectEntry = (
        session && session.roomCode === roomCode
          ? createRecoveryEntryFromSession(session, {
              lastKnownStatus: roomView?.status,
              lastKnownRuntimeState: roomView?.roomRuntimeState ?? null,
            })
          : null
      ) ?? findRecoveryEntryForRoom(roomCode);
      if (reconnectEntry && canResumeRecoveryEntry(reconnectEntry)) {
        const reconnected = await resumeRecoveryEntry(reconnectEntry);
        const restored = latestSeat.current;
        if (reconnected && restored?.seat.roomCode === roomCode && restored.view.status !== 'active'
          && nextName && nextName !== 'Player' && nextName !== reconnectEntry.playerName
          && restored.seat.playerName === reconnectEntry.playerName) {
          await renameSelf(nextName);
        }
        return reconnected;
      }
      const joined = await joinMultiplayerRoom(roomCode, nextName, apiBase);
      const identities = resolveSessionIdentityFields(joined);
      if (!identities) {
        throw new Error('invalid_session');
      }
      const nextSession: MultiplayerSession = {
        version: 1,
        roomCode: joined.roomCode,
        seatId: identities.seatId,
        resumeToken: identities.resumeToken,
        playerId: identities.playerId,
        sessionToken: identities.sessionToken,
        playerName: nextName || 'Player',
        reconnectDeadlineMs: joined.reconnectDeadlineMs,
      };
      setPlayerName(nextName);
      setJoinCode(joined.roomCode);
      setSession(nextSession);
      upsertRecoveryFromSession(nextSession);
      setRecoveryNotice(null);
      if (isTurnRoomCode(nextSession.roomCode)) rememberTurnRoom(nextSession);
      await refreshRoom(nextSession);
      onMetricEvent?.('multiplayer_join_success');
      onMetricEvent?.('lan_room_joined');
      return true;
    } catch (joinError) {
      const code = joinError instanceof Error ? joinError.message : 'request_failed';
      setErrorFromCode(code);
      setConnectionState('disconnected');
      onMetricEvent?.('multiplayer_join_failed');
      return false;
    } finally {
      joining.current = false;
      setLoading(false);
    }
  }, [
    apiBase,
    clearError,
    joinCode,
    onMetricEvent,
    playerName,
    findRecoveryEntryForRoom,
    renameSelf,
    refreshRoom,
    roomView?.roomRuntimeState,
    roomView?.status,
    resumeRecoveryEntry,
    session,
    setErrorFromCode,
    upsertRecoveryFromSession,
  ]);

  const leaveRoomInternal = useCallback(async (forgetSession: boolean) => {
    const current = session;
    if (!current) {
      if (forgetSession) {
        clearSession();
      }
      return;
    }
    stopReconnectLoop();
    setLoading(true);
    // Leaving a lobby gives up the seat, so there is nothing left to resume.
    const dropSession = forgetSession || roomView?.status === 'lobby';
    // Bumping the version stops a poll already in flight from undoing this.
    const operationVersion = nextSessionOperationVersion();
    try {
      // A turn-by-turn room keeps a seat whose player only stepped away, so telling it would
      // change nothing and still cost storage reads. Spectators still leave the watcher list.
      const changesNothing = isTurnRoomCode(current.roomCode) && !dropSession && !current.playerId.startsWith('s');
      // A stale revision must not cancel giving up the seat, since local state clears regardless.
      if (!changesNothing) {
        await leaveMultiplayerRoom(current, apiBase, false, dropSession ? undefined : expectedRevision, forgetSession);
      }
    } catch (error) {
      if (dropSession && !seatGone(error)) {
        if (operationVersion === sessionOperationVersionRef.current) {
          setError("Couldn’t confirm you left. Your seat is saved. Try Forget Room again.");
        }
        setLoading(false);
        return;
      }
    }
    const staleOperation = operationVersion !== sessionOperationVersionRef.current;
    if (!staleOperation) {
      if (dropSession) {
        if (isTurnRoomCode(current.roomCode)) forgetTurnRoom(current.roomCode);
        deleteRecoveryEntry({
          roomCode: current.roomCode,
          seatId: current.seatId,
          playerId: current.playerId,
        });
        clearSession();
        setRecoveryNotice(null);
      } else {
        markRoomLiveInTab(null);
        upsertRecoveryFromSession(current, {
          recoveryState: 'resumable',
          lastKnownStatus: roomView?.status,
          lastKnownRuntimeState: roomView?.roomRuntimeState ?? null,
          userExited: true,
        });
        setRoomView(null);
      }
      setConnectionState('idle');
      setConnectionUiStateOverride(null);
      clearError();
    }
    setLoading(false);
  }, [
    apiBase,
    clearError,
    clearSession,
    deleteRecoveryEntry,
    expectedRevision,
    nextSessionOperationVersion,
    roomView?.roomRuntimeState,
    roomView?.status,
    session,
    stopReconnectLoop,
    upsertRecoveryFromSession,
  ]);

  const exitRoom = useCallback(async () => {
    await leaveRoomInternal(false);
  }, [leaveRoomInternal]);

  const leaveRoom = useCallback(async () => {
    await leaveRoomInternal(true);
  }, [leaveRoomInternal]);

  const startMatch = useCallback(async (checkpointId?: string) => {
    const current = session;
    if (!current) return;
    setLoading(true);
    clearError();
    try {
      await startMultiplayerRoom(current, apiBase, expectedRevision, checkpointId);
      await refreshRoom(current);
    } catch (startError) {
      const code = startError instanceof Error ? startError.message : 'request_failed';
      setErrorFromCode(code);
      await refreshOnRevisionConflict(code, current);
    } finally {
      setLoading(false);
    }
  }, [apiBase, clearError, expectedRevision, refreshOnRevisionConflict, refreshRoom, session, setErrorFromCode]);

  /** God mode: the draw pile in draw order, or null when the room won't show it. */
  const peekDrawPile = useCallback(async (): Promise<string[] | null> => {
    if (!session) return null;
    try {
      const view = await loadMultiplayerRoomDeck(session, apiBase);
      const pile = view.gameState?.drawPile;
      if (!pile || pile.some((cardId) => cardId === '__hidden__')) return null;
      return [...pile].reverse();
    } catch {
      return null;
    }
  }, [apiBase, session]);

  /** `chosen` replaces the legal action at `index` with the same move carrying a god mode pick. */
  const runAction = useCallback(async (index: number, chosen?: Action) => {
    const current = session;
    if (!current || !roomView) return;
    const legal = roomView.legalActions[index];
    if (!legal || actionInFlight.current) return;
    actionInFlight.current = true;
    const selected = chosen ? { ...legal, action: chosen } : legal;
    setLoading(true);
    clearError();
    try {
      diagnosticsClientVersionRef.current = roomView.revision;
      await applyMultiplayerAction(
        current,
        selected.action,
        apiBase,
        expectedRevision,
        {
          clientStateVersion: roomView.revision,
          actionId: createClientActionId(),
        },
      );
      await refreshRoom(current);
    } catch (actionError) {
      const actionRejected = parseActionRejectedError(actionError);
      if (actionRejected) {
        if (actionRejected.reason === 'stale_state' || actionRejected.requiresResync) {
          setConnectionUiStateOverride('resync_pending');
          onMetricEvent?.('multiplayer_resync_started');
          try {
            await refreshRoom(current);
            setRecoveredUiState();
          } catch (resyncError) {
            const resyncCode = resyncError instanceof Error ? resyncError.message : 'request_failed';
            setErrorFromCode(resyncCode);
            await refreshOnRevisionConflict(resyncCode, current);
          } finally {
            onMetricEvent?.('multiplayer_resync_completed');
          }
          return;
        }
        setErrorFromCode(actionRejected.reason);
        return;
      }
      const code = actionError instanceof Error ? actionError.message : 'request_failed';
      setErrorFromCode(code);
      await refreshOnRevisionConflict(code, current);
    } finally {
      actionInFlight.current = false;
      setLoading(false);
    }
  }, [
    apiBase,
    clearError,
    expectedRevision,
    onMetricEvent,
    refreshOnRevisionConflict,
    refreshRoom,
    roomView,
    session,
    setErrorFromCode,
    setRecoveredUiState,
  ]);

  const setReady = useCallback(async (ready: boolean) => {
    const current = session;
    if (!current) return;
    setLoading(true);
    clearError();
    try {
      // Ready only sets this player's own flag, so another player's change needn't reject it.
      await setMultiplayerReady(current, ready, apiBase, undefined);
      await refreshRoom(current);
    } catch (readyError) {
      const code = readyError instanceof Error ? readyError.message : 'request_failed';
      setErrorFromCode(code);
      await refreshOnRevisionConflict(code, current);
    } finally {
      setLoading(false);
    }
  }, [apiBase, clearError, refreshOnRevisionConflict, refreshRoom, session, setErrorFromCode]);

  const setRoomPreset = useCallback(async (presetId: MultiplayerSessionPresetId) => {
    const current = session;
    if (!current) return;
    setLoading(true);
    clearError();
    try {
      await setMultiplayerRoomPreset(current, presetId, apiBase, expectedRevision);
      await refreshRoom(current);
    } catch (presetError) {
      const code = presetError instanceof Error ? presetError.message : 'request_failed';
      setErrorFromCode(code);
      await refreshOnRevisionConflict(code, current);
    } finally {
      setLoading(false);
    }
  }, [apiBase, clearError, expectedRevision, refreshOnRevisionConflict, refreshRoom, session, setErrorFromCode]);

  const setRoomVariant = useCallback(async (variant: GameVariant) => {
    const current = session;
    if (!current) return;
    setLoading(true);
    clearError();
    try {
      await setMultiplayerRoomVariant(current, variant, apiBase, expectedRevision);
      await refreshRoom(current);
    } catch (variantError) {
      const code = variantError instanceof Error ? variantError.message : 'request_failed';
      setErrorFromCode(code);
      await refreshOnRevisionConflict(code, current);
    } finally {
      setLoading(false);
    }
  }, [apiBase, clearError, expectedRevision, refreshOnRevisionConflict, refreshRoom, session, setErrorFromCode]);

  const rematchMatch = useCallback(async () => {
    const current = session;
    if (!current) return false;
    setLoading(true);
    clearError();
    try {
      await rematchMultiplayerRoom(current, apiBase, expectedRevision);
      await refreshRoom(current);
      onMetricEvent?.('rematch_started');
      return true;
    } catch (rematchError) {
      const code = rematchError instanceof Error ? rematchError.message : 'request_failed';
      setErrorFromCode(code);
      await refreshOnRevisionConflict(code, current);
      return false;
    } finally {
      setLoading(false);
    }
  }, [apiBase, clearError, expectedRevision, onMetricEvent, refreshOnRevisionConflict, refreshRoom, session, setErrorFromCode]);

  const sendReaction = useCallback(async (reaction: MultiplayerReaction) => {
    const current = session;
    if (!current || !reactionsEnabled) return;
    clearError();
    try {
      await sendMultiplayerReaction(current, reaction, apiBase, expectedRevision);
      await refreshRoom(current);
    } catch (reactionError) {
      const code = reactionError instanceof Error ? reactionError.message : 'request_failed';
      setErrorFromCode(code);
      await refreshOnRevisionConflict(code, current);
    }
  }, [apiBase, clearError, expectedRevision, reactionsEnabled, refreshOnRevisionConflict, refreshRoom, session, setErrorFromCode]);

  const sendChatMessage = useCallback(async (text: string) => {
    const current = session;
    if (!current) return;
    clearError();
    try {
      await sendMultiplayerChatMessage(current, text, apiBase, expectedRevision);
      await refreshRoom(current);
    } catch (chatError) {
      const code = chatError instanceof Error ? chatError.message : 'request_failed';
      setErrorFromCode(code);
      await refreshOnRevisionConflict(code, current);
    }
  }, [apiBase, clearError, expectedRevision, refreshOnRevisionConflict, refreshRoom, session, setErrorFromCode]);

  const setTyping = useCallback(async (typing: boolean) => {
    const current = session;
    // Turn-by-turn rooms ignore typing, and the request would still start a window of uncached reads.
    if (!current || isTurnRoomCode(current.roomCode)) return;
    try {
      await setMultiplayerTyping(current, typing, apiBase, expectedRevision);
    } catch {
      // Typing indicators are best-effort and should not interrupt gameplay.
    }
  }, [apiBase, expectedRevision, session]);

  const pauseMatch = useCallback(async () => {
    const current = session;
    if (!current) return;
    setLoading(true);
    clearError();
    try {
      await pauseMultiplayerRoom(current, apiBase, expectedRevision);
      await refreshRoom(current);
    } catch (pauseError) {
      const code = pauseError instanceof Error ? pauseError.message : 'request_failed';
      setErrorFromCode(code);
      if (code === 'revision_conflict') {
        await refreshRoom(current).catch(() => {
          // leave the existing error for UI.
        });
      }
    } finally {
      setLoading(false);
    }
  }, [apiBase, clearError, expectedRevision, refreshRoom, session, setErrorFromCode]);

  const resumeMatch = useCallback(async () => {
    const current = session;
    if (!current) return;
    setLoading(true);
    clearError();
    try {
      await resumeMultiplayerRoom(current, apiBase, expectedRevision);
      await refreshRoom(current);
    } catch (resumeError) {
      const code = resumeError instanceof Error ? resumeError.message : 'request_failed';
      setErrorFromCode(code);
      if (code === 'revision_conflict') {
        await refreshRoom(current).catch(() => {
          // leave the existing error for UI.
        });
      }
    } finally {
      setLoading(false);
    }
  }, [apiBase, clearError, expectedRevision, refreshRoom, session, setErrorFromCode]);

  const undoLastAction = useCallback(async () => {
    const current = session;
    if (!current) return;
    setLoading(true);
    clearError();
    try {
      await undoMultiplayerRoomAction(current, apiBase, expectedRevision);
      await refreshRoom(current);
    } catch (undoError) {
      const code = undoError instanceof Error ? undoError.message : 'request_failed';
      setErrorFromCode(code);
      if (code === 'revision_conflict') {
        await refreshRoom(current).catch(() => {
          // leave the existing error for UI.
        });
      }
    } finally {
      setLoading(false);
    }
  }, [apiBase, clearError, expectedRevision, refreshRoom, session, setErrorFromCode]);

  const resetTurn = useCallback(async () => {
    const current = session;
    if (!current) return;
    setLoading(true);
    clearError();
    try {
      await resetMultiplayerRoomTurn(current, apiBase, expectedRevision);
      await refreshRoom(current);
    } catch (resetError) {
      const code = resetError instanceof Error ? resetError.message : 'request_failed';
      setErrorFromCode(code);
      if (code === 'revision_conflict') {
        await refreshRoom(current).catch(() => {
          // leave the existing error for UI.
        });
      }
    } finally {
      setLoading(false);
    }
  }, [apiBase, clearError, expectedRevision, refreshRoom, session, setErrorFromCode]);

  const saveCheckpoint = useCallback(async (name: string) => {
    const current = session;
    if (!current) return;
    setCheckpointLoading(true);
    clearError();
    try {
      await saveMultiplayerCheckpoint(current, name, apiBase, expectedRevision);
      await refreshRoom(current);
    } catch (saveError) {
      const code = saveError instanceof Error ? saveError.message : 'request_failed';
      setErrorFromCode(code);
      if (code === 'revision_conflict') {
        await refreshRoom(current).catch(() => {
          // leave the existing error for UI.
        });
      }
    } finally {
      setCheckpointLoading(false);
    }
  }, [apiBase, clearError, expectedRevision, refreshRoom, session, setErrorFromCode]);

  const loadCheckpoint = useCallback(async (checkpointId: string) => {
    const current = session;
    if (!current) return;
    setCheckpointLoading(true);
    clearError();
    try {
      await loadMultiplayerCheckpoint(current, checkpointId, apiBase, expectedRevision);
      await refreshRoom(current);
    } catch (loadError) {
      const code = loadError instanceof Error ? loadError.message : 'request_failed';
      setErrorFromCode(code);
      if (code === 'revision_conflict') {
        await refreshRoom(current).catch(() => {
          // leave the existing error for UI.
        });
      }
    } finally {
      setCheckpointLoading(false);
    }
  }, [apiBase, clearError, expectedRevision, refreshRoom, session, setErrorFromCode]);

  const deleteCheckpoint = useCallback(async (checkpointId: string) => {
    const current = session;
    if (!current) return;
    setCheckpointLoading(true);
    clearError();
    try {
      await deleteMultiplayerCheckpoint(current, checkpointId, apiBase, expectedRevision);
      await refreshRoom(current);
    } catch (deleteError) {
      const code = deleteError instanceof Error ? deleteError.message : 'request_failed';
      setErrorFromCode(code);
      if (code === 'revision_conflict') {
        await refreshRoom(current).catch(() => {
          // leave the existing error for UI.
        });
      }
    } finally {
      setCheckpointLoading(false);
    }
  }, [apiBase, clearError, expectedRevision, refreshRoom, session, setErrorFromCode]);

  const refreshCheckpoints = useCallback(async (): Promise<MultiplayerCheckpointSummary[]> => {
    const current = session;
    if (!current) return [];
    try {
      return await listMultiplayerCheckpoints(current, apiBase);
    } catch (listError) {
      const code = listError instanceof Error ? listError.message : 'request_failed';
      setErrorFromCode(code);
      return [];
    }
  }, [apiBase, session, setErrorFromCode]);

  const mappedConnectionUiState = useMemo(
    () => mapConnectionUiState(connectionState, errorCode, roomView?.roomRuntimeState),
    [connectionState, errorCode, roomView?.roomRuntimeState],
  );

  const connectionUiState = useMemo<MultiplayerConnectionUiState>(() => {
    return connectionUiStateOverride ?? mappedConnectionUiState;
  }, [connectionUiStateOverride, mappedConnectionUiState]);

  useEffect(() => {
    return () => {
      clearRecoveredUiTimer();
      stopReconnectLoop();
    };
  }, [clearRecoveredUiTimer, stopReconnectLoop]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    checkMultiplayerHealth(apiBase)
      .then((ok) => {
        if (!cancelled) setHealthOk(ok || serviceReachedRef.current);
      })
      .catch(() => {
        // A ping that fails after a room already loaded (Render waking slowly) proves nothing.
        if (!cancelled && !serviceReachedRef.current) setHealthOk(false);
      });
    return () => {
      cancelled = true;
    };
  }, [apiBase, enabled]);

  // A room that loads proves the service is reachable, so an earlier failed ping stops showing.
  useEffect(() => {
    if (!roomView) return;
    serviceReachedRef.current = true;
    setHealthOk(true);
  }, [roomView]);

  useEffect(() => {
    if (enabled) return;
    stopReconnectLoop();
  }, [enabled, stopReconnectLoop]);

  useEffect(() => {
    if (session || !primaryRecoveryEntry) return;
    if (typeof window !== 'undefined' && hasExplicitJoinPath(window.location.pathname)) return;
    setJoinCode((current) => (current.trim().length > 0 ? current : primaryRecoveryEntry.roomCode));
    setPlayerName((current) => (current.trim() && current !== 'Player' ? current : primaryRecoveryEntry.playerName));
  }, [primaryRecoveryEntry, session]);

  useEffect(() => {
    if (!enabled || autoReconnectAttemptedRef.current) return;
    autoReconnectAttemptedRef.current = true;
    if (session) return;
    // On a join link, only a refresh of this tab's own table resumes by itself.
    // Otherwise the player chooses, since the link may be for a different room.
    const linkedRoomCode = typeof window !== 'undefined' && hasExplicitJoinPath(window.location.pathname)
      ? sanitizeRoomCode(window.location.pathname.split('/')[2] ?? '')
      : null;
    if (linkedRoomCode !== null && !isRoomLiveInTab(linkedRoomCode)) return;
    const storedEntry = findAutoResumeEntry(clearExpiredRecoveryEntries()
      .filter((entry) => linkedRoomCode === null || entry.roomCode === linkedRoomCode));
    setRecoveryEntries(loadRecoveryEntries());
    if (!storedEntry) return;
    const stored = recoveryEntryToSession(storedEntry);
    if (!stored) return;
    setPlayerName(storedEntry.playerName);
    setJoinCode(storedEntry.roomCode);
    setSession(stored);
    persistRecoveryEntry({
      ...storedEntry,
      recoveryState: 'reconnecting',
      lastSeenAt: Date.now(),
    });
    setConnectionState('reconnecting');
    startReconnectLoop(stored);
  }, [enabled, persistRecoveryEntry, session, startReconnectLoop]);

  useEffect(() => {
    if (!enabled || !session || !pushEnabled) {
      setPushState(pushEnabled ? 'connecting' : 'disabled');
      return;
    }

    pushFallbackMetricSentRef.current = false;
    setPushState('connecting');
    let cancelled = false;
    let subscription: { close: () => void } | null = null;
    let opened = false;
    let connectTimeoutId: number | null = null;
    const clearConnectTimeout = () => {
      if (connectTimeoutId != null) {
        window.clearTimeout(connectTimeoutId);
        connectTimeoutId = null;
      }
    };
    const enterPushFallback = () => {
      if (cancelled) return;
      setPushState('fallback');
      onMetricEvent?.('multiplayer_push_disconnected');
      if (!pushFallbackMetricSentRef.current) {
        onMetricEvent?.('multiplayer_push_fallback');
        pushFallbackMetricSentRef.current = true;
      }
    };
    const markPushConnected = () => {
      if (cancelled || opened) return;
      opened = true;
      clearConnectTimeout();
      setPushState('connected');
      onMetricEvent?.('multiplayer_push_connected');
    };

    try {
      subscription = subscribeMultiplayerRoomEvents(
        session,
        {
          onOpen: () => {
            markPushConnected();
          },
          onEvent: (event) => {
            if (cancelled) return;
            // Some environments can deliver room events before an explicit onOpen callback.
            // Accepting the first event as stream readiness avoids false polling fallback.
            markPushConnected();
            if (event.eventId <= lastEventIdRef.current) return;
            lastEventIdRef.current = event.eventId;
            refreshFromPush();
          },
          onDisconnect: () => {
            clearConnectTimeout();
            enterPushFallback();
          },
        },
        apiBase,
        lastEventIdRef.current,
      );
      connectTimeoutId = window.setTimeout(() => {
        if (cancelled || opened) return;
        subscription?.close();
        enterPushFallback();
      }, PUSH_CONNECT_TIMEOUT_MS);
    } catch (pushError) {
      clearConnectTimeout();
      if (cancelled) return;
      const code = pushError instanceof Error ? pushError.message : 'push_not_supported';
      if (code === 'push_not_supported') {
        setPushState('unsupported');
      } else {
        setPushState('fallback');
      }
      if (!pushFallbackMetricSentRef.current) {
        onMetricEvent?.('multiplayer_push_fallback');
        pushFallbackMetricSentRef.current = true;
      }
    }

    return () => {
      cancelled = true;
      clearConnectTimeout();
      subscription?.close();
    };
  }, [apiBase, enabled, onMetricEvent, pushEnabled, refreshFromPush, session]);

  useEffect(() => {
    return subscribeMultiplayerTransportMode((mode) => {
      setTransportMode(mode);
    });
  }, []);

  useEffect(() => {
    if (!enabled || !session) return;
    // A turn-by-turn room reads free storage each time, so it checks gently, and only when
    // someone's looking.
    const isTurnRoom = isTurnRoomCode(session.roomCode);
    const effectivePollIntervalMs = isTurnRoom
      ? TURN_ROOM_POLL_MS
      : pushState === 'connected' ? Math.max(pollIntervalMs, 8_000) : pollIntervalMs;
    const timer = window.setInterval(() => {
      if (isTurnRoom && document.visibilityState !== 'visible') return;
      refreshRoom().catch(async (refreshError) => {
        const code = refreshError instanceof Error ? refreshError.message : 'request_failed';
        if (connectionState !== 'disconnected' && isTransportReconnectableError(code)) {
          startReconnectLoop();
          return;
        }
        setConnectionState('reconnecting');
        setConnectionUiStateOverride('reconnecting_attempting');
        if (reconnectInFlightRef.current) return;
        legacyReconnectAttemptRef.current += 1;
        const recovered = await reconnectSessionSingleFlight();
        if (!recovered) {
          if (legacyReconnectAttemptRef.current > 4) {
            setConnectionState('disconnected');
            setConnectionUiStateOverride('resume_failed');
          }
          return;
        }
        legacyReconnectAttemptRef.current = 0;
      });
    }, effectivePollIntervalMs);
    return () => window.clearInterval(timer);
  }, [
    enabled,
    connectionState,
    pollIntervalMs,
    pushState,
    reconnectSessionSingleFlight,
    refreshRoom,
    session,
    startReconnectLoop,
  ]);

  const isHost = useMemo(() => {
    if (!roomView || !session) return false;
    return roomView.hostPlayerId === session.playerId;
  }, [roomView, session]);

  const reconnectDiagnostics = useMemo<MultiplayerReconnectDiagnostics>(() => ({
    roomCode: session?.roomCode ?? null,
    seatId: session?.seatId ?? session?.playerId ?? null,
    pushState,
    transportMode,
    reconnectAttempt: reconnectLoopAttemptRef.current,
    lastClientVersion: diagnosticsClientVersionRef.current,
    lastServerVersion: roomView?.revision ?? null,
    lastReconnectError: reconnectLastErrorCodeRef.current ?? errorCode,
    roomRuntimeState: roomView?.roomRuntimeState ?? null,
    pausedReason: roomView?.pausedReason ?? null,
    endedReason: roomView?.endedReason ?? null,
  }), [
    errorCode,
    pushState,
    transportMode,
    roomView?.endedReason,
    roomView?.pausedReason,
    roomView?.revision,
    roomView?.roomRuntimeState,
    session?.playerId,
    session?.roomCode,
    session?.seatId,
  ]);

  const resumeStoredRoom = useCallback(async (match?: number): Promise<boolean> => {
    const entry = match === undefined ? primaryRecoveryEntry
      : loadRecoveryEntries().find((stored) => stored.lastKnownMatch === match && canResumeRecoveryEntry(stored));
    if (!entry || !canResumeRecoveryEntry(entry)) return false;
    setLoading(true);
    setConnectionState('connecting');
    setConnectionUiStateOverride(null);
    clearError();
    try {
      return await resumeRecoveryEntry(entry);
    } finally {
      setLoading(false);
    }
  }, [clearError, primaryRecoveryEntry, resumeRecoveryEntry]);

  const forgetStoredRoom = useCallback(async () => {
    const target = primaryRecoveryEntry;
    if (!target) return;
    const storedSession = canResumeRecoveryEntry(target) ? recoveryEntryToSession(target) : null;
    if (storedSession) {
      setLoading(true);
      try {
        await leaveMultiplayerRoom(storedSession, apiBase, false, undefined, true);
      } catch (error) {
        if (!seatGone(error)) {
          setError("Couldn’t confirm you left. Your seat is saved. Try again.");
          return;
        }
      } finally {
        setLoading(false);
      }
      if (isTurnRoomCode(storedSession.roomCode)) forgetTurnRoom(storedSession.roomCode);
    }
    deleteRecoveryEntry({
      roomCode: target.roomCode,
      seatId: target.seatId,
      playerId: target.playerId,
    });
    if (session?.roomCode === target.roomCode) {
      clearSession();
    }
    if (joinCode === target.roomCode) {
      setJoinCode('');
    }
    if (playerName === target.playerName) {
      setPlayerName('Player');
    }
    setRecoveryNotice(null);
    clearError();
  }, [apiBase, clearError, clearSession, deleteRecoveryEntry, joinCode, playerName, primaryRecoveryEntry, session?.roomCode]);

  return {
    apiBase,
    isLocalDevApi,
    healthOk,
    playerName,
    setPlayerName,
    joinCode,
    setJoinCode: (value: string) => setJoinCode(sanitizeRoomCode(value)),
    session,
    roomView,
    revision: roomView?.revision ?? 0,
    loading,
    checkpointLoading,
    error,
    errorCode,
    recoveryNotice,
    recoveryEntry: primaryRecoveryEntry,
    connectionState,
    connectionUiState,
    pushState,
    transportMode,
    reconnectDiagnostics,
    reactionsEnabled,
    hostChangeNotice,
    clearHostChangeNotice: () => setHostChangeNotice(null),
    isHost,
    hostRoom,
    manageBots,
    renameSelf,
    watchRoom,
    openTurnRoom,
    setRoomOptions,
    joinRoom,
    startMatch,
    runAction,
    peekDrawPile,
    setReady,
    setRoomPreset,
    setRoomVariant,
    rematchMatch,
    sendReaction,
    sendChatMessage,
    setTyping,
    pauseMatch,
    resumeMatch,
    undoLastAction,
    resetTurn,
    saveCheckpoint,
    loadCheckpoint,
    deleteCheckpoint,
    refreshCheckpoints,
    leaveRoom,
    exitRoom,
    refreshRoom: () => refreshRoom(),
    reconnectSession: () => reconnectSessionSingleFlight(),
    resumeStoredRoom,
    forgetStoredRoom,
    clearSession,
    clearRecoveryNotice: () => {
      setRecoveryNotice(null);
      clearError();
    },
    setError: (nextError: string | null) => {
      setError(nextError);
      if (nextError == null) setErrorCode(null);
    },
  };
}
