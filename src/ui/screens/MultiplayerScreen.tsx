import { TurnTimerSlider } from '../components/TurnTimerSlider';
import { reactionEmoji } from '../reactions';
import type { BotChange } from '../../network/roomFeatures';
import { TurnOrderCard } from './TurnOrderCard';
import { Icon } from '../components/icons';
import { useLandscapePhone, useWideCircuit } from '../table/useLandscapePhone';
import { loadTurnRooms } from '../../persistence/turnRooms';
import { isTurnRoomCode } from '../../network/roomRouting';
import { releaseExperience } from '../releaseExperience';
import { PlayWithFriendsEntry } from './PlayWithFriendsEntry';
import { canUseTurnPush, enableTurnPush, type TurnPushResult } from '../../network/turnPush';

const DEFAULT_SPEED_SECONDS = 45;

/** The host types a bot's name. It's sent on Enter or when the field loses focus, and only if it changed, so typing costs no requests. */
function BotNameField({ name, disabled, onRename }: { name: string; disabled?: boolean; onRename: (name: string) => void }) {
  const [draft, setDraft] = useState(name);
  const [editing, setEditing] = useState(false);
  const value = editing ? draft : name;
  const commit = () => {
    setEditing(false);
    const trimmed = draft.trim();
    if (trimmed && trimmed !== name) onRename(trimmed);
  };
  return (
    <input
      className="room-bot-name"
      type="text"
      aria-label={`Rename ${name}`}
      maxLength={28}
      value={value}
      disabled={disabled}
      onFocus={() => { setDraft(name); setEditing(true); }}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') { setDraft(name); setEditing(false); event.currentTarget.blur(); }
      }}
    />
  );
}

function LobbyNameEditor({ name, disabled, save }: { name: string; disabled: boolean; save: (name: string) => Promise<boolean> }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  if (draft === null) {
    return <button type="button" disabled={disabled} onClick={() => { setDraft(name); setFailed(false); }}>Edit name</button>;
  }
  const trimmed = draft.trim();
  return (
    <form className="lobby-name-editor" onSubmit={async event => {
      event.preventDefault();
      if (!trimmed || disabled || saving) return;
      setSaving(true);
      setFailed(false);
      const ok = await save(trimmed).catch(() => false);
      setSaving(false);
      if (ok) setDraft(null);
      else setFailed(true);
    }}>
      <input aria-label="Your name" maxLength={28} value={draft} disabled={saving} autoFocus
        onChange={event => setDraft(event.target.value)}
        onKeyDown={event => { if (event.key === 'Escape') setDraft(null); }} />
      <button type="submit" aria-label="Save name" disabled={disabled || !trimmed || saving}>{saving ? 'Saving…' : 'Save'}</button>
      <button type="button" disabled={saving} onClick={() => setDraft(null)}>Cancel</button>
      {failed && <small role="alert">Couldn’t confirm the change. Check your name and try again.</small>}
    </form>
  );
}

function DifficultyPicker({ label, value, disabled, onChange }: {
  label: string;
  value: 'easy' | 'hard';
  disabled?: boolean;
  onChange: (difficulty: 'easy' | 'hard') => void;
}) {
  return (
    <div className="difficulty-picker" role="group" aria-label={label}>
      {(['easy', 'hard'] as const).map((difficulty) => (
        <button
          key={difficulty}
          type="button"
          aria-pressed={value === difficulty}
          className={value === difficulty ? 'is-selected' : ''}
          disabled={disabled}
          onClick={() => onChange(difficulty)}
        >
          {difficulty === 'easy' ? 'Easy' : 'Hard'}
        </button>
      ))}
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { listMultiplayerLanOrigins } from '../../network/multiplayerClient';
import type {
  MultiplayerConnectionState,
  MultiplayerConnectionUiState,
  MultiplayerPushState,
  MultiplayerRoomView,
  MultiplayerRoomOptions,
  MultiplayerSession,
} from '../../network/multiplayerTypes';
import type { MultiplayerRecoveryEntry } from '../../persistence/multiplayerRecovery';
import type { GameVariant } from '../../engine';
import {
  MULTIPLAYER_SESSION_PRESET_OPTIONS,
  getMultiplayerSessionPresetDefinition,
  normalizeMultiplayerSessionPreset,
  type MultiplayerSessionPresetId,
} from '../experience';

const COPY_NOTICE_TIMEOUT_MS = 2_200;

interface MultiplayerScreenProps {
  playerName: string;
  joinCode: string;
  session: MultiplayerSession | null;
  roomView: MultiplayerRoomView | null;
  loading: boolean;
  healthOk: boolean | null;
  apiBase: string;
  isLocalDevApi: boolean;
  error: string | null;
  errorCode?: string | null;
  recoveryNotice?: { roomCode: string; reason: 'room_not_found' | 'reconnect_expired' } | null;
  recoveryEntry?: MultiplayerRecoveryEntry | null;
  connectionState: MultiplayerConnectionState;
  connectionUiState?: MultiplayerConnectionUiState;
  reconnectDebugEnabled?: boolean;
  showDevStatusChip?: boolean;
  reconnectDiagnostics?: {
    roomCode: string | null;
    seatId: string | null;
    pushState: MultiplayerPushState;
    transportMode: 'socket_primary' | 'http_fallback';
    reconnectAttempt: number;
    lastClientVersion: number | null;
    lastServerVersion: number | null;
    lastReconnectError: string | null;
    roomRuntimeState: 'active' | 'paused_disconnect' | 'paused_host_disconnect' | 'ended_timeout' | null;
    pausedReason: 'manual' | 'player_disconnect' | 'host_disconnect' | null;
    endedReason: 'host_timeout' | 'disconnect_timeout' | null;
  } | null;
  pushState: MultiplayerPushState;
  isHost: boolean;
  onPlayerNameChange: (value: string) => void;
  onJoinCodeChange: (value: string) => void;
  onHostRoom: () => void;
  onHostTurnRoom?: () => void;
  onWatchRoom?: () => void;
  onOpenTurnRoom?: (session: MultiplayerSession) => void;
  onSetRoomOptions?: (changes: Partial<MultiplayerRoomOptions>) => void;
  onJoinRoom: () => void;
  onStartMatch: (checkpointId?: string) => void;
  onRenameSelf?: (name: string) => Promise<boolean>;
  onManageBots?: (change: BotChange) => void | Promise<void>;
  onRunAction: (index: number) => void;
  onSetReady: (ready: boolean) => void;
  onSetRoomPreset?: (presetId: MultiplayerSessionPresetId) => void;
  onSetRoomVariant?: (variant: GameVariant) => void;
  onCopyInviteLink: () => void;
  onRefresh: () => void;
  onLeaveRoom: () => void;
  onResumeStoredRoom?: () => void;
  onForgetStoredRoom?: () => void;
  onClearRecoveryNotice?: () => void;
  onBack: () => void;
}

function connectionLabel(state: MultiplayerConnectionState): string {
  if (state === 'connected') return 'Connected';
  if (state === 'connecting') return 'Connecting';
  if (state === 'reconnecting') return 'Reconnecting';
  if (state === 'disconnected') return 'Disconnected';
  return 'Idle';
}

function pushLabel(state: MultiplayerPushState): string {
  if (state === 'connected') return 'Live updates active';
  if (state === 'connecting') return 'Connecting live updates';
  if (state === 'fallback') return 'Live updates unavailable, using polling';
  if (state === 'unsupported') return 'Live updates unsupported on this browser';
  return 'Live updates disabled';
}

function connectionTone(state: MultiplayerConnectionState): 'is-positive' | 'is-neutral' | 'is-warning' | 'is-danger' {
  if (state === 'connected') return 'is-positive';
  if (state === 'connecting') return 'is-neutral';
  if (state === 'reconnecting') return 'is-warning';
  if (state === 'disconnected') return 'is-danger';
  return 'is-neutral';
}

function connectionUiLabel(state: MultiplayerConnectionUiState): string {
  if (state === 'socket_disconnected') return 'Socket disconnected';
  if (state === 'reconnecting_attempting') return 'Reconnecting';
  if (state === 'reconnect_handshake_pending') return 'Restoring seat';
  if (state === 'resync_pending') return 'Syncing state';
  if (state === 'recovered') return 'Recovered';
  if (state === 'resume_failed') return 'Resume failed';
  if (state === 'timed_out') return 'Reconnect expired';
  if (state === 'room_ended') return 'Room ended';
  return 'Connected';
}

function connectionUiTone(state: MultiplayerConnectionUiState): 'is-positive' | 'is-neutral' | 'is-warning' | 'is-danger' {
  if (state === 'connected' || state === 'recovered') return 'is-positive';
  if (state === 'reconnect_handshake_pending' || state === 'resync_pending') return 'is-neutral';
  if (state === 'socket_disconnected' || state === 'reconnecting_attempting') return 'is-warning';
  return 'is-danger';
}

function pushTone(state: MultiplayerPushState): 'is-positive' | 'is-neutral' | 'is-warning' {
  if (state === 'connected') return 'is-positive';
  if (state === 'connecting') return 'is-neutral';
  if (state === 'fallback' || state === 'unsupported') return 'is-warning';
  return 'is-neutral';
}

function deadlineLabel(deadlineMs: number): string {
  if (!Number.isFinite(deadlineMs) || deadlineMs <= Date.now()) return 'expired';
  const seconds = Math.max(0, Math.floor((deadlineMs - Date.now()) / 1000));
  if (seconds < 60) return `${seconds}s`;
  if (seconds >= 86_400) {
    const days = Math.floor(seconds / 86_400);
    const hours = Math.floor((seconds % 86_400) / 3_600);
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }
  if (seconds >= 3_600) {
    const hours = Math.floor(seconds / 3_600);
    const minutes = Math.floor((seconds % 3_600) / 60);
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${minutes}m ${remainder}s`;
}

function playerConnectionLabel(connected: boolean, lastSeenAt: number): string {
  if (connected) return 'Connected';
  const secondsAgo = Math.max(0, Math.floor((Date.now() - lastSeenAt) / 1000));
  if (secondsAgo < 60) return `Disconnected (${secondsAgo}s ago)`;
  const minutesAgo = Math.floor(secondsAgo / 60);
  return `Disconnected (${minutesAgo}m ago)`;
}

function recoveryReasonText(reason: 'room_not_found' | 'reconnect_expired'): string {
  if (reason === 'reconnect_expired') {
    return 'Your reconnect window expired for that room.';
  }
  return 'That room no longer exists on the server.';
}

function recoveryStateLabel(entry: MultiplayerRecoveryEntry): string {
  if (entry.recoveryState === 'reconnecting') return 'Reconnecting';
  if (entry.recoveryState === 'expired') return isTurnRoomCode(entry.roomCode) ? 'Seat expired' : 'Reconnect expired';
  if (entry.recoveryState === 'room_closed') return 'Room closed';
  if (entry.recoveryState === 'resume_failed') return 'Resume needs attention';
  return isTurnRoomCode(entry.roomCode) ? 'Saved between turns' : 'Waiting to reconnect';
}

function recoveryStateDescription(entry: MultiplayerRecoveryEntry): string {
  if (entry.recoveryState === 'expired') {
    if (isTurnRoomCode(entry.roomCode)) return 'This saved seat expired. Ask the host for a new invite.';
    return 'The reconnect window expired for this room. Keep the code if you still need to coordinate with the host.';
  }
  if (entry.recoveryState === 'room_closed') {
    return 'This room is no longer available on the server. You can forget it or join another room.';
  }
  if (entry.recoveryState === 'resume_failed') {
    return 'Automatic resume did not complete, but this browser still remembers the room details.';
  }
  if (entry.recoveryState === 'reconnecting') {
    return 'A reconnect attempt is already in progress for this room.';
  }
  return isTurnRoomCode(entry.roomCode)
    ? 'Your seat is saved. Open the game to check whose move is next.'
    : 'This browser still has the stored seat details for this live room.';
}

function canResumeRecoveryEntry(entry: MultiplayerRecoveryEntry | null | undefined): boolean {
  if (!entry) return false;
  if (entry.recoveryState === 'expired' || entry.recoveryState === 'room_closed') return false;
  return Boolean((entry.seatId ?? entry.playerId) && (entry.resumeToken ?? entry.sessionToken));
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy copy path.
    }
  }
  if (typeof document === 'undefined') return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  textarea.setSelectionRange(0, textarea.value.length);
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  } finally {
    document.body.removeChild(textarea);
  }
  return copied;
}

export function MultiplayerScreen({
  playerName,
  joinCode,
  session,
  roomView,
  loading,
  healthOk,
  apiBase,
  isLocalDevApi,
  error,
  errorCode = null,
  recoveryNotice = null,
  recoveryEntry = null,
  connectionState,
  connectionUiState = 'connected',
  reconnectDebugEnabled = false,
  showDevStatusChip = false,
  reconnectDiagnostics = null,
  pushState,
  isHost,
  onPlayerNameChange,
  onJoinCodeChange,
  onHostRoom,
  onHostTurnRoom,
  onWatchRoom,
  onOpenTurnRoom,
  onSetRoomOptions,
  onJoinRoom,
  onStartMatch,
  onManageBots,
  onRenameSelf,
  onRunAction,
  onSetReady,
  onSetRoomPreset,
  onSetRoomVariant,
  onCopyInviteLink,
  onRefresh,
  onLeaveRoom,
  onResumeStoredRoom,
  onForgetStoredRoom,
  onClearRecoveryNotice,
  onBack,
}: MultiplayerScreenProps) {
  const { friendsHub } = releaseExperience;
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error && !loading) errorRef.current?.focus();
  }, [error, loading]);
  const turnRecovery = recoveryEntry && isTurnRoomCode(recoveryEntry.roomCode);
  const wide = useWideCircuit();
  const landscapePhone = useLandscapePhone() || wide;
  const [roomDetail, setRoomDetail] = useState<string | null>(null);
  const unifiedEntry = friendsHub && !session;
  const roomIsTurnBased = roomView?.turnBased ?? (session ? isTurnRoomCode(session.roomCode) : false);
  const screenTitle = unifiedEntry ? 'Play with friends' : friendsHub ? (roomIsTurnBased ? 'Turn-by-turn room' : 'Live room') : 'Online';
  const [now, setNow] = useState(() => Date.now());
  const [copyNotice, setCopyNotice] = useState<string | null>(null);
  const [inviteResolution, setInviteResolution] = useState<{
    roomCode: string;
    lanOrigin: string | null;
    fallbackNotice: string | null;
  } | null>(null);
  const [narrowLayout, setNarrowLayout] = useState(() => (
    typeof window !== 'undefined' ? window.innerWidth <= 860 : false
  ));
  const [activityExpanded, setActivityExpanded] = useState(() => (
    typeof window !== 'undefined' ? window.innerWidth > 860 : false
  ));

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 450);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onResize = () => {
      const isNarrow = window.innerWidth <= 860;
      setNarrowLayout(isNarrow);
      if (!isNarrow) setActivityExpanded(true);
    };
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!copyNotice) return;
    const timer = window.setTimeout(() => {
      setCopyNotice(null);
    }, COPY_NOTICE_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [copyNotice]);

  const [legacyTurnRooms] = useState(() => loadTurnRooms());
  // Resume the most recently stored seats, including ones added since this screen opened.
  const savedTurnRooms = useMemo(() => session ? [] : loadTurnRooms(), [session]);
  const turnRooms = unifiedEntry ? savedTurnRooms : legacyTurnRooms;
  const [pushStatus, setPushStatus] = useState<TurnPushResult | null>(null);
  const enableNotifications = async () => {
    if (!session) return;
    setPushStatus(await enableTurnPush(session).catch((): TurnPushResult => 'unavailable'));
  };

  const copyRoomCode = () => {
    if (!session) return;
    void copyTextToClipboard(session.roomCode)
      .then((copied) => {
        setCopyNotice(copied ? 'Room code copied.' : 'Room code copy failed.');
      });
  };

  useEffect(() => {
    if (!session || typeof window === 'undefined') return;

    const currentUrl = new URL(window.location.origin);
    const currentPort = Number(currentUrl.port || (currentUrl.protocol === 'https:' ? 443 : 80));
    const isLocalhost = currentUrl.hostname === 'localhost' || currentUrl.hostname === '127.0.0.1' || currentUrl.hostname === '[::1]';
    if (!isLocalhost) return;

    let cancelled = false;
    listMultiplayerLanOrigins(apiBase, currentPort)
      .then((lanOrigins) => {
        if (cancelled) return;
        if (lanOrigins.length > 0) {
          setInviteResolution({
            roomCode: session.roomCode,
            lanOrigin: lanOrigins[0],
            fallbackNotice: null,
          });
          return;
        }
        setInviteResolution({
          roomCode: session.roomCode,
          lanOrigin: null,
          fallbackNotice: 'LAN invite unavailable. Room code copied instead.',
        });
      })
      .catch(() => {
        if (cancelled) return;
        setInviteResolution({
          roomCode: session.roomCode,
          lanOrigin: null,
          fallbackNotice: 'Could not resolve LAN invite. Room code copied instead.',
        });
      });

    return () => {
      cancelled = true;
    };
  }, [apiBase, session]);

  const activeInviteResolution = session && inviteResolution?.roomCode === session.roomCode
    ? inviteResolution
    : null;
  const canResumeRecovery = canResumeRecoveryEntry(recoveryEntry);

  const copyInviteLink = () => {
    if (!session) return;
    if (typeof window === 'undefined') return;
    const currentUrl = new URL(window.location.origin);
    const fallbackInviteLink = `${window.location.origin}/join/${session.roomCode}`;
    const currentHostname = currentUrl.hostname;
    const currentPort = Number(currentUrl.port || (currentUrl.protocol === 'https:' ? 443 : 80));
    const isLocalhost = currentHostname === 'localhost' || currentHostname === '127.0.0.1' || currentHostname === '[::1]';

    const runCopy = async () => {
      let resolvedInviteLink = activeInviteResolution?.lanOrigin
        ? `${activeInviteResolution.lanOrigin}/join/${session.roomCode}`
        : fallbackInviteLink;
      let fallbackNotice = activeInviteResolution?.fallbackNotice ?? 'Room code copied instead.';
      let hasShareableInvite = !isLocalhost || Boolean(activeInviteResolution?.lanOrigin);

      if (!hasShareableInvite && isLocalhost && !activeInviteResolution?.fallbackNotice && !activeInviteResolution?.lanOrigin) {
        try {
          const lanOrigins = await listMultiplayerLanOrigins(apiBase, currentPort);
          if (lanOrigins.length > 0) {
            resolvedInviteLink = `${lanOrigins[0]}/join/${session.roomCode}`;
            hasShareableInvite = true;
            setInviteResolution({
              roomCode: session.roomCode,
              lanOrigin: lanOrigins[0],
              fallbackNotice: null,
            });
          } else {
            fallbackNotice = 'LAN invite unavailable. Room code copied instead.';
            setInviteResolution({
              roomCode: session.roomCode,
              lanOrigin: null,
              fallbackNotice,
            });
          }
        } catch {
          fallbackNotice = 'Could not resolve LAN invite. Room code copied instead.';
          setInviteResolution({
            roomCode: session.roomCode,
            lanOrigin: null,
            fallbackNotice,
          });
        }
      }

      if (!hasShareableInvite) {
        const copied = await copyTextToClipboard(session.roomCode);
        setCopyNotice(copied ? fallbackNotice : 'Invite link copy failed. Room code copy failed.');
        return;
      }

      // A phone's share sheet reaches messages and other apps directly, as on iOS.
      if (typeof navigator.share === 'function') {
        try {
          await navigator.share({ title: 'Join my Monopoly Deal room', text: `${roomIsTurnBased ? 'Turn-by-turn' : 'Live'} room · Code ${session.roomCode}`, url: resolvedInviteLink });
          onCopyInviteLink();
          return;
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') return;
          // Sharing isn't available after all, so fall back to copying.
        }
      }

      const inviteCopied = await copyTextToClipboard(resolvedInviteLink);
      if (inviteCopied) {
        onCopyInviteLink();
        setCopyNotice('Invite link copied.');
        return;
      }
      const codeCopied = await copyTextToClipboard(session.roomCode);
      setCopyNotice(codeCopied ? 'Invite link copy failed. Room code copied instead.' : 'Invite link copy failed.');
    };

    void runCopy();
  };

  const startFromCheckpoint = () => {
    if (!roomView || roomView.checkpointSlots.length === 0) {
      onStartMatch();
      return;
    }
    if (typeof window === 'undefined') {
      onStartMatch(roomView.checkpointSlots[0].id);
      return;
    }
    const options = roomView.checkpointSlots.map((slot, index) => `${index + 1}. ${slot.name}`).join('\n');
    const chosen = window.prompt(`Resume from which checkpoint?\n${options}`, '1');
    const index = Number(chosen) - 1;
    if (!Number.isFinite(index) || index < 0 || index >= roomView.checkpointSlots.length) return;
    onStartMatch(roomView.checkpointSlots[index].id);
  };

  const you = session && roomView
    ? roomView.players.find((player) => player.id === session.playerId) ?? null
    : null;
  const staleRoomNotice = useMemo<{ roomCode: string; reason: 'room_not_found' | 'reconnect_expired' } | null>(() => {
    if (recoveryNotice) return recoveryNotice;
    if (!session) return null;
    if (errorCode === 'room_not_found' || errorCode === 'reconnect_expired') {
      return { roomCode: session.roomCode, reason: errorCode };
    }
    return null;
  }, [errorCode, recoveryNotice, session]);
  const recentReactionsByPlayerId = useMemo(() => {
    if (!roomView) return new Map<string, string>();
    const map = new Map<string, string>();
    roomView.activityFeed
      .filter((item) => item.kind === 'reaction' && item.playerId && now - item.createdAt <= 2_400)
      .sort((left, right) => right.createdAt - left.createdAt)
      .forEach((item) => {
        if (!item.playerId || map.has(item.playerId)) return;
        map.set(item.playerId, reactionEmoji(item.reaction));
      });
    return map;
  }, [now, roomView]);
  const lobbySnapshot = useMemo(() => {
    if (!roomView) return null;
    const totalPlayers = roomView.players.length;
    const connectedPlayers = roomView.players.filter((player) => player.connected).length;
    const readyPlayers = roomView.players.filter((player) => player.ready).length;
    return {
      totalPlayers,
      connectedPlayers,
      readyPlayers,
      checkpointCount: roomView.checkpointSlots.length,
      legalActionCount: roomView.legalActions.length,
    };
  }, [roomView]);
  const promptPlayerName = useMemo(() => {
    if (!roomView || !roomView.promptPlayerId) return null;
    return roomView.players.find((player) => player.id === roomView.promptPlayerId)?.name ?? roomView.promptPlayerId;
  }, [roomView]);
  const reconnectBlockingStates = useMemo(() => new Set<MultiplayerConnectionUiState>([
    'reconnecting_attempting',
    'reconnect_handshake_pending',
    'resync_pending',
    'resume_failed',
    'timed_out',
    'room_ended',
  ]), []);
  const reconnectUiBlocking = reconnectBlockingStates.has(connectionUiState);
  const runtimeBlocking = roomView?.roomRuntimeState === 'ended_timeout';
  const actionBlocked = reconnectUiBlocking || runtimeBlocking;
  const canShowOverview = landscapePhone && friendsHub && session && roomView && !roomView.started && you && !actionBlocked;
  const overview = canShowOverview && roomDetail !== session?.roomCode;
  const enteringRoom = landscapePhone && friendsHub && session && !roomView && !actionBlocked && !errorCode && healthOk !== false;
  const clubOnline = (landscapePhone && unifiedEntry) || enteringRoom || overview;
  const reconnectUiBannerText = useMemo(() => {
    if (connectionUiState === 'reconnecting_attempting') return 'Connection lost. Attempting automatic reconnect.';
    if (connectionUiState === 'reconnect_handshake_pending') return 'Checking your saved seat…';
    if (connectionUiState === 'resync_pending') return 'Seat restored. Syncing authoritative room state.';
    if (connectionUiState === 'recovered') return 'Your seat is restored.';
    if (connectionUiState === 'resume_failed') return 'Could not resume this seat automatically. Refresh or rejoin the room.';
    if (connectionUiState === 'timed_out') return 'Reconnect window expired. Rejoin with room code.';
    if (connectionUiState === 'room_ended') return 'Room is no longer available.';
    return null;
  }, [connectionUiState]);
  const runtimeStateBannerText = useMemo(() => {
    if (!roomView) return null;
    if (roomView.roomRuntimeState === 'paused_host_disconnect') {
      return 'Host disconnected. Room is paused until host reconnects or times out.';
    }
    if (roomView.roomRuntimeState === 'paused_disconnect') {
      return 'A player disconnected. Room is paused while reconnect is in progress.';
    }
    if (roomView.roomRuntimeState === 'ended_timeout') {
      if (roomView.endedReason === 'host_timeout') {
        return 'Host timed out. Room ended.';
      }
      return 'Room ended due to disconnect timeout.';
    }
    return null;
  }, [roomView]);
  const showSyncPlaceholder = loading && session && (
    connectionState === 'reconnecting'
    || reconnectUiBlocking
  );
  const selectedPreset = useMemo(
    () => roomView ? getMultiplayerSessionPresetDefinition(normalizeMultiplayerSessionPreset(roomView.presetId)) : null,
    [roomView],
  );
  const readyBlockingText = useMemo(() => {
    if (!roomView || roomView.started) return null;
    const connectedPlayers = roomView.players.filter((player) => player.connected);
    const connectedUnready = connectedPlayers.filter((player) => !player.ready);
    if (connectedUnready.length === 0) {
      if (connectedPlayers.length < 2) return isHost && roomView.status === 'lobby'
        ? 'Invite a friend or add a bot to start.' : 'Need at least two connected players to start.';
      if (!isHost) return 'Everyone here is ready. The host starts the match.';
      return roomView.canStart
        ? `Everyone is ready for ${selectedPreset?.label ?? 'the selected preset'}.`
        : 'Waiting for a player to reconnect before starting.';
    }
    const names = connectedUnready.map((player) => player.name).join(', ');
    const next = connectedPlayers.length < 2 && isHost && roomView.status === 'lobby' ? ' Invite a friend or add a bot.' : '';
    return `Waiting on ready check for ${names}.${next}`;
  }, [isHost, roomView, selectedPreset]);

  const nameEditor = you && roomView && !roomView.started && roomView.role !== 'spectator' && onRenameSelf
    ? <LobbyNameEditor key={roomView.roomCode} name={you.name} disabled={loading || actionBlocked} save={onRenameSelf} />
    : null;

  const roomStatus = (
    <>
      {session && reconnectUiBannerText ? <p className="setup-subtitle" role="status">{reconnectUiBannerText}</p> : null}
      {runtimeStateBannerText ? <p className="setup-subtitle">{runtimeStateBannerText}</p> : null}
      {showDevStatusChip && !clubOnline ? (
        <p className="setup-subtitle">
          Dev status: reconnect policy active | version guard active | disconnect pause policy active | transport {reconnectDiagnostics?.transportMode ?? 'http_fallback'} | live updates {pushState} | room runtime {roomView?.roomRuntimeState ?? 'n/a'}
        </p>
      ) : null}
    </>
  );

  return (
    <section className={`panel setup-screen multiplayer-screen card-enter${clubOnline ? ' club-online' : ''}`}>
      <header className="menu-nav">
        <button type="button" className="icon-button" onClick={onBack} aria-label="Back"><Icon name="back" /></button>
        <h2 aria-label={friendsHub ? undefined : 'Multiplayer Live Room'}>
          {screenTitle}
        </h2>
        {canShowOverview && session && <button type="button" className="club-more"
          onClick={() => setRoomDetail(overview ? session.roomCode : null)}>
          {overview ? 'Room options' : 'Overview'}
        </button>}
      </header>
      {!friendsHub ? <div className="multiplayer-screen-head">
        <div className="multiplayer-screen-copy">
          <p className="setup-kicker">Live Online</p>
          <p className="setup-subtitle">
            {isLocalDevApi
              ? 'Local testing uses a local multiplayer service for live room sessions.'
              : 'Create or join a private live room with a room code or invite link.'}
          </p>
          <p className="sr-only">Async online rooms and watch seats are planned separately; this screen stays focused on fast private live matches.</p>
          {roomStatus}
        </div>
        <aside className="multiplayer-screen-aside" aria-label="Live room overview">
          <p className="setup-stage-label">Room flow</p>
          <h3>Host, invite, ready up, deal.</h3>
          <p>Built for short private rooms with clear reconnect windows and one shared match state.</p>
          <div className="multiplayer-flow-track" aria-hidden="true">
            <span>1 Host</span>
            <span>2 Invite</span>
            <span>3 Ready</span>
            <span>4 Deal</span>
          </div>
        </aside>
      </div> : roomStatus}
      {reconnectDebugEnabled && reconnectDiagnostics ? (
        <section className="multiplayer-debug-panel" aria-label="Reconnect diagnostics">
          <h3>Reconnect Debug</h3>
          <p>
            room={reconnectDiagnostics.roomCode ?? 'n/a'} seat={reconnectDiagnostics.seatId ?? 'n/a'} push={reconnectDiagnostics.pushState}
          </p>
          <p>transport={reconnectDiagnostics.transportMode}</p>
          <p>
            attempt={reconnectDiagnostics.reconnectAttempt} clientVersion={reconnectDiagnostics.lastClientVersion ?? 'n/a'} serverVersion={reconnectDiagnostics.lastServerVersion ?? 'n/a'}
          </p>
          <p>
            runtime={reconnectDiagnostics.roomRuntimeState ?? 'n/a'} pausedReason={reconnectDiagnostics.pausedReason ?? 'n/a'} endedReason={reconnectDiagnostics.endedReason ?? 'n/a'}
          </p>
          <p>lastReconnectError={reconnectDiagnostics.lastReconnectError ?? 'none'}</p>
        </section>
      ) : null}

      {error ? <p ref={errorRef} className="error" role="alert" tabIndex={-1}>{error}</p> : null}
      {healthOk === false && !error ? (
        <p className="error">
          {isLocalDevApi
            ? `Multiplayer server not reachable at ${apiBase}. For two-device LAN play run npm run dev:lan:all.`
            : 'Multiplayer service is currently unreachable. Please try again in a moment.'}
        </p>
      ) : null}
      {loading && !session ? (
        <p className="setup-subtitle" role="status">Connecting. A sleeping server can take about 20 seconds to wake.</p>
      ) : null}
      {import.meta.env.DEV && !clubOnline ? <p className="setup-subtitle">Multiplayer API: {apiBase}</p> : null}

      {!session ? (
        <>
          {recoveryEntry ? (
            <section className="multiplayer-recovery-shell" aria-label="Resume your room">
              <h3>Resume Your Room</h3>
              <p>
                {turnRecovery ? 'Turn-by-turn' : 'Live'} · Room <strong>{recoveryEntry.roomCode}</strong> as <strong>{recoveryEntry.playerName}</strong>.
              </p>
              <p>Status: {recoveryStateLabel(recoveryEntry)}.</p>
              <p>{recoveryStateDescription(recoveryEntry)}</p>
              {typeof recoveryEntry.reconnectDeadlineMs === 'number' ? (
                <p>{turnRecovery ? 'Seat held for' : 'Reconnect window'}: {deadlineLabel(recoveryEntry.reconnectDeadlineMs)}</p>
              ) : null}
              {recoveryEntry.lastKnownStatus ? (
                <p>Last seen: {recoveryEntry.lastKnownStatus === 'lobby' ? 'In the lobby'
                  : recoveryEntry.lastKnownStatus === 'finished' ? 'Game finished'
                    : recoveryEntry.lastKnownRuntimeState?.startsWith('paused') ? 'Game paused' : 'Game in progress'}</p>
              ) : null}
              <div className="actions multiplayer-primary-actions">
                <button
                  type="button"
                  className="cta-primary"
                  onClick={onResumeStoredRoom}
                  disabled={loading || !canResumeRecovery || !onResumeStoredRoom}
                >
                  Resume Room
                </button>
                <button type="button" onClick={onForgetStoredRoom} disabled={loading || !onForgetStoredRoom}>
                  Forget This Room
                </button>
              </div>
            </section>
          ) : null}

          {!recoveryEntry && staleRoomNotice ? (
            <section className="multiplayer-recovery-shell" aria-label="Previous room recovery">
              <h3>Previous Room Unavailable</h3>
              <p>
                Room <strong>{staleRoomNotice.roomCode}</strong> is no longer active. {recoveryReasonText(staleRoomNotice.reason)}
              </p>
              <p>You can host a new room or rejoin with another room code below.</p>
              {onClearRecoveryNotice ? (
                <div className="actions multiplayer-primary-actions">
                  <button type="button" onClick={onClearRecoveryNotice}>
                    Dismiss Notice
                  </button>
                </div>
              ) : null}
            </section>
          ) : null}

          {unifiedEntry ? (
            <PlayWithFriendsEntry
              playerName={playerName}
              joinCode={joinCode}
              loading={loading}
              savedRooms={turnRooms.filter((room) => !(onResumeStoredRoom && canResumeRecovery && room.roomCode === recoveryEntry?.roomCode))}
              onPlayerNameChange={onPlayerNameChange}
              onJoinCodeChange={onJoinCodeChange}
              onJoinRoom={onJoinRoom}
              onWatchRoom={onWatchRoom}
              onHostRoom={onHostRoom}
              onHostTurnRoom={onHostTurnRoom}
              onOpenTurnRoom={onOpenTurnRoom}
            />
          ) : <div className="multiplayer-entry-grid">
            <section className="multiplayer-entry-card" aria-label="Host room">
              <p className="setup-stage-label">Start a room</p>
              <h3>Host Live Room</h3>
              <p>Create a private table and share the invite link with your group.</p>
              <label>
                Your Name
                <input value={playerName} onChange={(event) => onPlayerNameChange(event.target.value)} />
              </label>
              <div className="actions multiplayer-primary-actions">
                <button type="button" className="cta-primary" onClick={onHostRoom} disabled={loading} aria-label="Host Multiplayer Game (Live Online)">
                  Host a Room
                </button>
                {onHostTurnRoom ? (
                  <button type="button" onClick={onHostTurnRoom} disabled={loading}>
                    Host a Turn-by-Turn Room
                  </button>
                ) : null}
              </div>
              {onHostTurnRoom ? <p className="menu-note">A turn-by-turn room stays open for days, and everyone plays when they&apos;re free.</p> : null}
            </section>

            <section className="multiplayer-entry-card" aria-label="Join room">
              <p className="setup-stage-label">Use a room code</p>
              <h3>Join Live Room</h3>
              <p>Use a room code or invite URL to jump straight into the lobby.</p>
              <label>
                Join Code
                <input
                  value={joinCode}
                  onChange={(event) => onJoinCodeChange(event.target.value)}
                  placeholder="Enter room code"
                />
              </label>
              <div className="actions multiplayer-primary-actions">
                <button type="button" className="cta-primary" onClick={onJoinRoom} disabled={loading || joinCode.trim().length < 4} aria-label="Join Multiplayer Game (Live Online)">
                  Join
                </button>
                {onWatchRoom ? (
                  <button type="button" onClick={onWatchRoom} disabled={loading || joinCode.trim().length < 4} aria-label="Watch this room as a spectator">
                    Watch
                  </button>
                ) : null}
              </div>
            </section>

            {turnRooms.length > 0 && onOpenTurnRoom ? (
              <section className="multiplayer-entry-card" aria-label="Your turn-by-turn rooms">
                <p className="setup-stage-label">Your turn-by-turn rooms</p>
                <div className="turn-room-list">
                  {turnRooms.map((entry) => (
                    <button key={entry.roomCode} type="button" onClick={() => onOpenTurnRoom(entry)} disabled={loading}>
                      Room {entry.roomCode}
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
          </div>}
        </>
      ) : enteringRoom ? (
        <section className="club-ticket" aria-label="Room session">
          <h3 role="status">Connecting to room {session.roomCode}…</h3>
          <button type="button" onClick={onRefresh} disabled={loading}>Refresh</button>
        </section>
      ) : overview && roomView && you ? (
        <div className="club-room">
          <section className="club-ticket" aria-label="Room session">
            <small>{roomIsTurnBased ? 'Turn-by-turn' : 'Live Online'} · {connectionLabel(connectionState)}</small>
            <h3>Room code</h3>
            <strong className="club-code">{session.roomCode}</strong>
            <div>
              <button type="button" onClick={copyRoomCode} disabled={loading} aria-label="Copy Room Code">Copy code</button>
              <button type="button" className="cta-primary" onClick={copyInviteLink} disabled={loading} aria-label="Copy Invite Link">Invite friends</button>
            </div>
            {nameEditor}
            <span aria-live="polite">{copyNotice ?? (roomIsTurnBased ? 'Back saves your seat between turns.' : 'Share the link or code. Back keeps your seat until it expires.')}</span>
          </section>
          <section className="club-ready" aria-label="Ready to play">
            <h3>{roomView.variant === 'no_mercy' ? 'No Mercy' : 'Classic'}{selectedPreset ? ` · ${selectedPreset.label}` : ''}</h3>
            <ul>{roomView.players.map(player => (
              <li key={player.id}>
                <i aria-hidden="true">{player.name.slice(0, 1).toUpperCase()}</i>
                <strong>{player.name}{player.id === session.playerId ? ' (you)' : ''}</strong>
                <small>{player.isHost ? 'Host' : player.isBot ? 'Bot' : ''}</small>
                <b>{!player.connected ? 'Offline' : player.ready ? '✓ Ready' : 'Not ready'}</b>
              </li>
            ))}</ul>
            <p role="status">{readyBlockingText}</p>
            <div>
              <button type="button" className={you.ready ? undefined : 'cta-primary'} onClick={() => onSetReady(!you.ready)} disabled={loading} aria-label={you.ready ? 'Mark Not Ready' : 'Mark Ready'}>
                {you.ready ? 'Undo ready' : "I'm Ready"}
              </button>
              {isHost && <button type="button" className={roomView.canStart ? 'cta-primary' : undefined} onClick={() => onStartMatch()} disabled={loading || !roomView.canStart}>Start Match</button>}
            </div>
          </section>
        </div>
      ) : (
        <div className="multiplayer-room-shell">
          <section className="multiplayer-room-hero" aria-label="Room session">
            <div className="multiplayer-room-hero-main">
              <div className="multiplayer-room-heading">
                <h3>Room {session.roomCode}</h3>
                {roomView?.turnBased ? <p className="room-kind-note">Play when you’re free. The room checks for moves every 30 seconds while open; you can also refresh manually.</p> : null}
                {roomView?.role === 'spectator' ? <p className="room-kind-note">You&apos;re watching. Every hand stays hidden.</p> : null}
                <div className="multiplayer-status-strip" aria-label="Room connection status">
                  {connectionUiState === 'connected' ? (
                    <span className={`multiplayer-status-pill ${connectionTone(connectionState)}`}>
                      {connectionLabel(connectionState)}
                    </span>
                  ) : (
                    <span className={`multiplayer-status-pill ${connectionUiTone(connectionUiState)}`}>
                      {connectionUiLabel(connectionUiState)}
                    </span>
                  )}
                  {!roomIsTurnBased && pushState !== 'disabled' && (
                    <span className={`multiplayer-status-pill ${pushTone(pushState)}`}>{pushLabel(pushState)}</span>
                  )}
                </div>
              </div>
              {roomView && !roomView.started && (you || isHost) ? (
                <section className="multiplayer-lobby-ready" aria-label="Ready to play">
                  <h4>{you?.ready ? 'You’re ready' : 'Ready to play?'}</h4>
                  {readyBlockingText ? <p className="multiplayer-lobby-waiting" role="status">{readyBlockingText}</p> : null}
                  <div className="actions multiplayer-ready-actions">
                    {you ? (
                      <button type="button" className={you.ready ? undefined : 'cta-primary'} onClick={() => onSetReady(!you.ready)} disabled={loading || actionBlocked} aria-label={you.ready ? 'Mark Not Ready' : 'Mark Ready'}>
                        {you.ready ? 'Undo ready' : "I'm Ready"}
                      </button>
                    ) : null}
                    {isHost ? (
                      <button type="button" className={roomView.canStart ? 'cta-primary' : undefined} onClick={() => onStartMatch()} disabled={loading || actionBlocked || !roomView.canStart}>
                        Start Match
                      </button>
                    ) : null}
                  </div>
                </section>
              ) : null}
              <div className="multiplayer-room-summary">
                <article className="multiplayer-room-summary-item">
                  <p className="multiplayer-room-summary-label">Session</p>
                  <p className="multiplayer-room-summary-value">Session: {roomIsTurnBased ? 'Turn-by-turn' : 'Live Online'}{selectedPreset ? ` · ${selectedPreset.label}` : ''}</p>
                </article>
                <article className="multiplayer-room-summary-item">
                  <p className="multiplayer-room-summary-label">{roomIsTurnBased ? 'Seat held for' : 'Rejoin window'}</p>
                  <p className="multiplayer-room-summary-value">{roomIsTurnBased ? 'Seat held for' : 'Rejoin window'}: {deadlineLabel(roomView?.reconnectDeadlineMs ?? session.reconnectDeadlineMs)}</p>
                </article>
                <article className="multiplayer-room-summary-item">
                  <p className="multiplayer-room-summary-label">Seat</p>
                  <p className="multiplayer-room-summary-value">{you?.name ?? session.playerName}</p>
                  {nameEditor}
                </article>
              </div>
            </div>
            <div className="multiplayer-room-actions-grid">
              <div className="multiplayer-room-action-group">
                <p className="multiplayer-room-action-label">Invite</p>
                <div className="actions multiplayer-room-actions">
                  <button type="button" onClick={copyRoomCode} disabled={loading || actionBlocked}>
                    Copy Room Code
                  </button>
                  <button type="button" className="cta-primary" onClick={copyInviteLink} disabled={loading || actionBlocked} aria-label="Copy Invite Link">
                    Invite Friends
                  </button>
                </div>
              </div>
              <div className="multiplayer-room-action-group">
                <p className="multiplayer-room-action-label">Room Session</p>
                {roomView?.role !== 'spectator' && (
                  <p className="room-kind-note">Back keeps your seat until it expires. Forget Room gives it up permanently.</p>
                )}
                <div className="actions multiplayer-room-actions">
                  <button type="button" onClick={onRefresh} disabled={loading || runtimeBlocking || (reconnectUiBlocking && connectionUiState !== 'resume_failed')}>
                    Refresh
                  </button>
                  <button type="button" onClick={onLeaveRoom} disabled={loading || actionBlocked}>
                    {roomView?.role === 'spectator' ? 'Stop Watching' : 'Forget Room'}
                  </button>
                </div>
              </div>
              {roomView && !roomView.started && isHost && roomView.checkpointSlots.length > 0 ? (
                <div className="multiplayer-room-action-group">
                  <p className="multiplayer-room-action-label">Host Match</p>
                  <div className="actions multiplayer-room-actions">
                    <button type="button" onClick={startFromCheckpoint} disabled={loading || actionBlocked || !roomView.canStart}>
                      Start From Checkpoint
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
            {copyNotice ? <p className="setup-subtitle" aria-live="polite">{copyNotice}</p> : null}
          </section>

          {roomView ? (
            <section className="multiplayer-lobby-shell" aria-label="Room state">
              <header className="multiplayer-lobby-header">
                <h3>{roomView.started ? 'Match Live' : 'Lobby'}</h3>
                <p className="multiplayer-lobby-status">
                  {roomView.winnerId
                    ? `Winner: ${roomView.players.find((player) => player.id === roomView.winnerId)?.name ?? roomView.winnerId}`
                    : promptPlayerName
                      ? (roomView.promptPlayerId === roomView.yourPlayerId && !roomView.botSeatIds?.includes(roomView.yourPlayerId)
                        ? 'Your move' : `Turn: ${promptPlayerName}`)
                      : `${roomView.players.length} of 5 seats filled`}
                </p>
              </header>
              <div className="multiplayer-lobby-top">
                {selectedPreset ? (
                  <section className="multiplayer-entry-card multiplayer-preset-card" aria-label="Room preset">
                    {!roomView.started ? (
                      <label>
                        Variant
                        <select value={roomView.variant ?? 'classic'} onChange={(event) => onSetRoomVariant?.(event.target.value as GameVariant)} disabled={loading || !isHost || !onSetRoomVariant}>
                          <option value="classic">Classic</option>
                          <option value="no_mercy">No Mercy</option>
                        </select>
                      </label>
                    ) : <p>Variant: {(roomView.variant ?? 'classic') === 'no_mercy' ? 'No Mercy' : 'Classic'}</p>}
                    <p className="setup-stage-label">Preset</p>
                    <h4>{selectedPreset.label}</h4>
                    <p>{selectedPreset.shortDescription}</p>
                    <p className="multiplayer-lobby-status">{selectedPreset.readySummary}</p>
                    {(roomView.variant ?? 'classic') === 'classic' ? <div className="actions multiplayer-primary-actions">
                      {MULTIPLAYER_SESSION_PRESET_OPTIONS.map((option) => {
                        const definition = getMultiplayerSessionPresetDefinition(option.value);
                        return (
                          <button
                            key={option.value}
                            type="button"
                            className={roomView.presetId === option.value ? 'cta-primary' : undefined}
                            onClick={() => onSetRoomPreset?.(option.value)}
                            disabled={loading || actionBlocked || !isHost || roomView.started || !onSetRoomPreset}
                          >
                            {definition.label}
                          </button>
                        );
                      })}
                    </div> : <p className="multiplayer-lobby-status">Official No Mercy rules · 2–5 players</p>}
                  </section>
                ) : null}
                {!roomView.started && isHost && onManageBots ? (
                  <section className="multiplayer-entry-card room-bots-card" aria-label="Bots">
                    <p className="setup-stage-label">Bots</p>
                    {roomView.players.filter((player) => player.isBot).map((player) => (
                      <div key={player.id} className="room-bot-row">
                        <BotNameField
                          name={player.name}
                          disabled={loading}
                          onRename={(name) => onManageBots({ op: 'rename', targetSeatId: player.id, name })}
                        />
                        <DifficultyPicker
                          label={`${player.name} plays`}
                          value={player.botDifficulty ?? 'easy'}
                          disabled={loading}
                          onChange={(difficulty) => onManageBots({ op: 'difficulty', targetSeatId: player.id, difficulty })}
                        />
                        <button type="button" className="glass-button" disabled={loading} onClick={() => onManageBots({ op: 'remove', targetSeatId: player.id })}>
                          Remove
                        </button>
                      </div>
                    ))}
                    <div className="actions">
                      <button type="button" disabled={loading || roomView.players.length >= 5} onClick={() => onManageBots({ op: 'add', difficulty: 'easy' })}>
                        Add a Bot
                      </button>
                    </div>
                    {roomView.players.length >= 5 ? <p className="menu-note">The table is full.</p> : null}
                  </section>
                ) : null}
                {!roomView.started && isHost && onManageBots ? (
                  <TurnOrderCard
                    seats={roomView.players}
                    disabled={loading}
                    onReorder={(seatOrder) => onManageBots({ op: 'order', seatOrder })}
                  />
                ) : null}
                {!roomView.started && roomView.role !== 'spectator' ? (
                  <section className="multiplayer-entry-card room-options-card" aria-label="Room options">
                    <p className="setup-stage-label">Room Options</p>
                    {!roomView.turnBased ? (
                      <>
                        <label className="room-option-toggle">
                          <span>Bots fill empty seats<small>A dropped player&apos;s seat plays on until they come back.</small></span>
                          <input
                            type="checkbox"
                            checked={roomView.options?.botFill ?? false}
                            disabled={loading || !isHost || !onSetRoomOptions}
                            onChange={(event) => onSetRoomOptions?.({ botFill: event.target.checked })}
                          />
                        </label>
                        {roomView.options?.botFill ? (
                          <DifficultyPicker
                            label="Those bots play"
                            value={roomView.options.botDifficulty ?? 'easy'}
                            disabled={loading || !isHost || !onSetRoomOptions}
                            onChange={(botDifficulty) => onSetRoomOptions?.({ botDifficulty })}
                          />
                        ) : null}
                        <label className="room-option-toggle">
                          <span>Speed mode<small>When time runs out, a bot moves for you.</small></span>
                          <input
                            type="checkbox"
                            checked={roomView.options?.turnTimerSeconds != null}
                            disabled={loading || !isHost || !onSetRoomOptions}
                            onChange={(event) => onSetRoomOptions?.({ turnTimerSeconds: event.target.checked ? DEFAULT_SPEED_SECONDS : null })}
                          />
                        </label>
                        {roomView.options?.turnTimerSeconds != null ? (
                          <TurnTimerSlider
                            seconds={roomView.options.turnTimerSeconds}
                            disabled={loading || !isHost || !onSetRoomOptions}
                            onChange={(turnTimerSeconds) => onSetRoomOptions?.({ turnTimerSeconds })}
                          />
                        ) : null}
                      </>
                    ) : null}
                    <label className="room-option-toggle">
                      <span>Best of three<small>First to win two games takes the series.</small></span>
                      <input
                        type="checkbox"
                        checked={(roomView.options?.bestOf ?? 1) === 3}
                        disabled={loading || !isHost || !onSetRoomOptions}
                        onChange={(event) => onSetRoomOptions?.({ bestOf: event.target.checked ? 3 : 1 })}
                      />
                    </label>
                    {roomView.turnBased && session && canUseTurnPush() ? (
                      <div className="actions">
                        <button type="button" onClick={() => void enableNotifications()} disabled={pushStatus === 'enabled'}>
                          {pushStatus === 'enabled' ? 'Notifications On' : "Notify Me When It's My Turn"}
                        </button>
                      </div>
                    ) : null}
                    {pushStatus === 'denied' ? <p className="menu-note">Notifications are blocked for this site in your browser settings.</p> : null}
                    {pushStatus === 'unavailable' ? <p className="menu-note">Notifications aren&apos;t set up on this server yet.</p> : null}
                  </section>
                ) : null}
                {lobbySnapshot ? (
                  <section className="multiplayer-lobby-snapshot" aria-label="Lobby snapshot">
                    <article className="multiplayer-lobby-snapshot-item">
                      <p className="multiplayer-lobby-snapshot-label">Players</p>
                      <p className="multiplayer-lobby-snapshot-value">{lobbySnapshot.totalPlayers}</p>
                    </article>
                    <article className="multiplayer-lobby-snapshot-item">
                      <p className="multiplayer-lobby-snapshot-label">Players ready</p>
                      <p className="multiplayer-lobby-snapshot-value">{lobbySnapshot.readyPlayers}/{lobbySnapshot.totalPlayers}</p>
                    </article>
                    <article className="multiplayer-lobby-snapshot-item">
                      <p className="multiplayer-lobby-snapshot-label">Players online</p>
                      <p className="multiplayer-lobby-snapshot-value">{lobbySnapshot.connectedPlayers}/{lobbySnapshot.totalPlayers}</p>
                    </article>
                    <article className="multiplayer-lobby-snapshot-item">
                      <p className="multiplayer-lobby-snapshot-label">Checkpoints</p>
                      <p className="multiplayer-lobby-snapshot-value">{lobbySnapshot.checkpointCount}</p>
                    </article>
                    <article className="multiplayer-lobby-snapshot-item">
                      <p className="multiplayer-lobby-snapshot-label">Your Actions</p>
                      <p className="multiplayer-lobby-snapshot-value">{lobbySnapshot.legalActionCount}</p>
                    </article>
                  </section>
                ) : null}
              </div>

              <div className="multiplayer-roster-wrap">
                <div className="multiplayer-roster-head">
                  <div className="multiplayer-roster-copy">
                    <p className="setup-stage-label">Room roster</p>
                    <h4>Players at the table</h4>
                  </div>
                  <p className="multiplayer-roster-note">Ready state, connection health, and turn priority update live.</p>
                </div>
                <table className="multiplayer-roster-table">
                  <caption className="sr-only">Room roster</caption>
                  <thead>
                    <tr>
                      <th scope="col">Player</th>
                      <th scope="col">Status</th>
                      <th scope="col">Hand</th>
                      <th scope="col">Bank</th>
                      <th scope="col">Sets</th>
                    </tr>
                  </thead>
                  <tbody>
                    {roomView.players.map((player) => (
                      <tr
                        key={player.id}
                        className={[
                          player.id === session.playerId ? 'is-self' : '',
                          roomView.promptPlayerId === player.id ? 'is-turn' : '',
                        ].filter(Boolean).join(' ') || undefined}
                      >
                        <td className="multiplayer-player-cell">
                          <span className="multiplayer-player-name">{player.name}</span>
                          <span className="multiplayer-player-tags">
                            {player.id === session.playerId ? <span className="multiplayer-player-tag is-self">You</span> : null}
                            {player.isHost ? <span className="multiplayer-player-tag">Host</span> : null}
                            {player.isBot ? <span className="multiplayer-player-tag">{player.botDifficulty === 'hard' ? 'Hard Bot' : 'Easy Bot'}</span> : null}
                            {player.ready ? <span className="multiplayer-player-tag is-ready">Ready</span> : null}
                            {roomView.promptPlayerId === player.id ? <span className="multiplayer-player-tag is-turn">Turn</span> : null}
                          </span>
                          {recentReactionsByPlayerId.get(player.id) ? (
                            <span className="multiplayer-reaction-burst" aria-label={`${player.name} sent a reaction`}>
                              {recentReactionsByPlayerId.get(player.id)}
                            </span>
                          ) : null}
                        </td>
                        <td>
                          <span className={`multiplayer-connection-chip ${player.connected ? 'is-online' : 'is-offline'}`}>
                            {roomIsTurnBased ? 'Seat saved' : playerConnectionLabel(player.connected, player.lastSeenAt)}
                          </span>
                        </td>
                        <td>{player.handCount}</td>
                        <td>{player.bankCount}</td>
                        <td>{player.completeSets}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {roomView.legalActions.length > 0 ? (
                <div className="actions multiplayer-lobby-legal-actions">
                  {roomView.legalActions.map((item, index) => (
                    <button
                      key={`multiplayer-action-${index}`}
                      type="button"
                      onClick={() => onRunAction(index)}
                      disabled={loading || actionBlocked}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              ) : null}

              {roomView.activityFeed.length > 0 ? (
                <section className="multiplayer-activity-panel" aria-label="Recent room activity">
                  <div className="multiplayer-activity-head">
                    <h4>Recent Activity</h4>
                    <button
                      type="button"
                      className="multiplayer-activity-toggle"
                      aria-expanded={activityExpanded}
                      onClick={() => setActivityExpanded((open) => !open)}
                    >
                      {activityExpanded ? 'Hide' : 'Show'}
                    </button>
                  </div>
                  {activityExpanded ? (
                    <ul className="multiplayer-activity-feed">
                      {roomView.activityFeed.slice(0, 8).map((item) => (
                        <li key={item.id} className={item.kind === 'reaction' ? 'is-reaction' : undefined}>
                          {item.kind === 'reaction' ? <span className="multiplayer-activity-emoji">{reactionEmoji(item.reaction)}</span> : null}
                          <span>{item.message}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="multiplayer-lobby-waiting">
                      {narrowLayout ? 'Activity collapsed to keep controls in focus.' : 'Expand activity to review recent room events.'}
                    </p>
                  )}
                </section>
              ) : null}
            </section>
          ) : (
            staleRoomNotice ? (
              <section className="multiplayer-lobby-shell multiplayer-recovery-shell" aria-label="Room recovery">
                <header className="multiplayer-lobby-header">
                  <h3>Room Session Ended</h3>
                  <p className="multiplayer-lobby-status">Could not restore room {staleRoomNotice.roomCode}.</p>
                </header>
                <p>{recoveryReasonText(staleRoomNotice.reason)} Use host/join to continue.</p>
                {onClearRecoveryNotice ? (
                  <div className="actions multiplayer-primary-actions">
                    <button type="button" onClick={onClearRecoveryNotice}>Dismiss Notice</button>
                  </div>
                ) : null}
              </section>
            ) : showSyncPlaceholder ? (
              <section className="multiplayer-lobby-shell is-loading" aria-label="Loading room state">
                <header className="multiplayer-lobby-header">
                  <h3>Syncing Room...</h3>
                  <p className="multiplayer-lobby-status">Fetching latest players and state.</p>
                </header>
                <div className="multiplayer-skeleton-row" />
                <div className="multiplayer-skeleton-row" />
                <div className="multiplayer-skeleton-row is-wide" />
                <div className="multiplayer-skeleton-grid">
                  <div className="multiplayer-skeleton-cell" />
                  <div className="multiplayer-skeleton-cell" />
                  <div className="multiplayer-skeleton-cell" />
                  <div className="multiplayer-skeleton-cell" />
                </div>
              </section>
            ) : (
              <section className="multiplayer-lobby-shell multiplayer-recovery-shell" aria-label="Room sync state">
                <header className="multiplayer-lobby-header">
                  <h3>Waiting For Room State</h3>
                  <p className="multiplayer-lobby-status">Refresh room state to continue.</p>
                </header>
              </section>
            )
          )}
        </div>
      )}
    </section>
  );
}
