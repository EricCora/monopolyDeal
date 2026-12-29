import { useEffect, useState } from 'react';
import type { MultiplayerRoomView } from '../../network/multiplayerTypes';
import './roomReturnNotice.css';

// A local cursor into the same log the player can see at the table.
// Keep one position per room, with no card data, log text or credentials.
function logPosition(room: MultiplayerRoomView) {
  const game = room.gameState;
  if (!game || room.role === 'spectator') return null;
  return {
    key: `monopolyDeal.roomLog.${room.roomCode}`,
    seat: `${room.yourPlayerId}.${game.createdAt}`,
    length: game.history.length,
  };
}

function newEntries(room: MultiplayerRoomView) {
  const position = logPosition(room);
  if (!position || !room.gameState) return '';
  try {
    const saved = JSON.parse(localStorage.getItem(position.key) ?? 'null');
    if (saved?.seat !== position.seat || !Number.isSafeInteger(saved.length) || saved.length < 0) return '';
    return room.gameState.history.slice(saved.length).slice(-2).map(event => event.message).join(' ');
  } catch {
    return '';
  }
}

export function RoomReturnNotice({ room }: { room: MultiplayerRoomView }) {
  // A turn room stops polling in a hidden tab. Wait for a newer snapshot before
  // reading the cursor again, without scheduling an extra request.
  const [hidden, setHidden] = useState(document.hidden);
  const [lastVisibleTime, setLastVisibleTime] = useState<number | null>(null);
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) setLastVisibleTime(room.serverTime);
      setHidden(document.hidden);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [room.serverTime]);
  return hidden || room.serverTime === lastVisibleTime ? null : <VisibleVisit room={room} />;
}

function VisibleVisit({ room }: { room: MultiplayerRoomView }) {
  const [summary, setSummary] = useState(() => newEntries(room));
  const position = logPosition(room);
  const key = position?.key;
  const seat = position?.seat;
  const length = position?.length;
  useEffect(() => {
    if (!key || !seat || length === undefined || document.hidden) return;
    try {
      localStorage.setItem(key, JSON.stringify({ seat, length }));
    } catch {
      // Private browsing may prevent saving a position.
    }
  }, [key, seat, length]);
  useEffect(() => {
    if (!summary) return;
    const timer = window.setTimeout(() => setSummary(''), 10_000);
    return () => window.clearTimeout(timer);
  }, [summary]);

  if (!summary || !position || room.winnerId) return null;
  const next = room.players.find(player => player.id === room.promptPlayerId);
  const move = room.paused ? 'Paused' : !next ? '' :
    next.id === room.yourPlayerId && !room.botSeatIds?.includes(next.id) ? 'Your move' : `Waiting for ${next.name}`;
  return (
    <aside className="room-return-notice" aria-label="While you were away">
      <div role="status">
        <strong>While you were away{move && ` · ${move}`}</strong>
        <p>{summary}</p>
      </div>
      <button type="button" onClick={() => setSummary('')}>Dismiss</button>
    </aside>
  );
}
