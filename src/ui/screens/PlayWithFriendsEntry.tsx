import type { MultiplayerSession } from '../../network/multiplayerTypes';
import { Icon } from '../components/icons';
import './playWithFriends.css';

interface PlayWithFriendsEntryProps {
  playerName: string;
  joinCode: string;
  loading: boolean;
  savedRooms: MultiplayerSession[];
  onPlayerNameChange: (value: string) => void;
  onJoinCodeChange: (value: string) => void;
  onJoinRoom: () => void;
  onWatchRoom?: () => void;
  onHostRoom: () => void;
  onHostTurnRoom?: () => void;
  onOpenTurnRoom?: (session: MultiplayerSession) => void;
}

/** All entry points use the existing room client. Room-code routing stays in that client. */
export function PlayWithFriendsEntry({
  playerName, joinCode, loading, savedRooms, onPlayerNameChange, onJoinCodeChange,
  onJoinRoom, onWatchRoom, onHostRoom, onHostTurnRoom, onOpenTurnRoom,
}: PlayWithFriendsEntryProps) {
  const canSubmit = !loading && joinCode.trim().length >= 4;
  return (
    <div className="friends-entry">
      {savedRooms.length && onOpenTurnRoom ? (
        <section className="multiplayer-entry-card friends-resume" aria-label="Saved turn-by-turn games">
          <h3>Resume a turn-by-turn game</h3>
          <div className="turn-room-list">
            {savedRooms.map((room) => (
              <button key={room.roomCode} type="button" onClick={() => onOpenTurnRoom(room)} disabled={loading}>
                <Icon name="playFill" /> Room {room.roomCode}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <label className="friends-name">
        Your name
        <input value={playerName} onChange={(event) => onPlayerNameChange(event.target.value)} maxLength={28} disabled={loading} />
      </label>

      <div className="friends-entry-grid">
        <section className="multiplayer-entry-card" aria-label="Join a friend's game">
          <h3>Join a game</h3>
          <p>Enter the room code for a live or turn-by-turn game. You can also open the invite link from your friend.</p>
          <form className="friends-join" onSubmit={(event) => {
            event.preventDefault();
            if (canSubmit) onJoinRoom();
          }}>
            <label>
              Join code
              <input
                value={joinCode}
                onChange={(event) => onJoinCodeChange(event.target.value)}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                placeholder="Enter room code"
                disabled={loading}
              />
            </label>
            <div className="actions multiplayer-primary-actions">
              <button type="submit" className="cta-primary" disabled={!canSubmit}>Join game</button>
              {onWatchRoom ? (
                <button type="button" onClick={onWatchRoom} disabled={!canSubmit} aria-label="Watch this room as a spectator">Watch</button>
              ) : null}
            </div>
          </form>
        </section>

        <section className="multiplayer-entry-card" aria-label="Host a game">
          <h3>Host a game</h3>
          <div className="friends-host">
            <button type="button" onClick={onHostRoom} disabled={loading}>
              <Icon name="playFill" />
              <span><strong>Play now</strong><small>Share a live room and play together in real time.</small></span>
            </button>
            {onHostTurnRoom ? (
              <button type="button" onClick={onHostTurnRoom} disabled={loading}>
                <Icon name="calendar" />
                <span><strong>Take turns later</strong><small>Share a room and come back when it’s your turn.</small></span>
              </button>
            ) : null}
          </div>
        </section>
      </div>
      <p className="menu-note">Sharing one screen? Use New Game for pass and play.</p>
    </div>
  );
}
