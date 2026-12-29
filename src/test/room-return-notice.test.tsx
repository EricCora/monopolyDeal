import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGame } from '../engine';
import type { MultiplayerRoomView } from '../network/multiplayerTypes';
import { RoomReturnNotice } from '../ui/components/RoomReturnNotice';

function snapshot(messages: string[], createdAt = 123): MultiplayerRoomView {
  const gameState = createGame({ seed: 5, players: [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'Bo' }] });
  gameState.createdAt = createdAt;
  gameState.history = messages.map((message, timestamp) => ({ timestamp, type: 'action', message }));
  return {
    gameState, roomCode: 'TURN42', status: 'active', started: true, presetId: 'standard',
    hostPlayerId: 'p1', yourPlayerId: 'p1', promptPlayerId: 'p1',
    players: gameState.players.map(({ id, name }) => ({
      id, name, handCount: 0, bankCount: 0, completeSets: 0, connected: true,
      lastSeenAt: 1, reconnectDeadlineMs: 2, isHost: id === 'p1', ready: true,
    })),
    paused: false, revision: 5, turnSnapshotCount: 0, legalActions: [], checkpointSlots: [],
    canStart: false, canRematch: false, reconnectDeadlineMs: 2, serverTime: 1, activityFeed: [],
    chatMessages: [], typingPlayerIds: [], lastEventId: 0,
  };
}

describe('room return summary', () => {
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('shows only the last two new events on return and keeps the current prompt accurate', () => {
    const first = render(<RoomReturnNotice room={snapshot(['Earlier'])} />);
    expect(screen.queryByRole('status')).toBeNull();
    first.unmount();
    const room = snapshot(['Earlier', 'New', 'Bo drew', 'Bo passed']);
    const next = render(<RoomReturnNotice room={room} />);
    expect(screen.getByRole('status')).toHaveTextContent('Your move');
    expect(screen.getByRole('status')).toHaveTextContent('Bo drew Bo passed');
    expect(screen.getByRole('status')).not.toHaveTextContent(/Earlier|New/);
    expect(JSON.stringify(localStorage)).not.toContain('Bo drew');
    next.rerender(<RoomReturnNotice room={{ ...room, promptPlayerId: 'p2' }} />);
    expect(screen.getByRole('status')).toHaveTextContent('Waiting for Bo');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('status')).toBeNull();
    next.unmount();
    render(<RoomReturnNotice room={room} />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('waits for the next room snapshot when the tab returns between polls', () => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const table = render(<RoomReturnNotice room={snapshot(['Earlier'])} />);
    hidden.mockReturnValue(true);
    fireEvent(document, new Event('visibilitychange'));
    hidden.mockReturnValue(false);
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.queryByRole('status')).toBeNull();
    table.rerender(<RoomReturnNotice room={{ ...snapshot(['Earlier', 'Bo passed']), serverTime: 2 }} />);
    expect(screen.getByRole('status')).toHaveTextContent('Bo passed');
  });

  it('does not carry a summary into spectator mode or a rematch', () => {
    render(<RoomReturnNotice room={snapshot([])} />).unmount();
    const spectator = render(<RoomReturnNotice room={{ ...snapshot(['Move']), role: 'spectator' }} />);
    expect(screen.queryByRole('status')).toBeNull();
    spectator.unmount();
    render(<RoomReturnNotice room={snapshot(['Other match'], 456)} />);
    expect(screen.queryByRole('status')).toBeNull();
  });
});
