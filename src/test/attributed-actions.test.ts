import { describe, expect, it } from 'vitest';
import { applyAction, createGame, type Action, type GameState } from '../engine';
import { loadActiveGame, loadMatchHistory, saveActiveGame, saveMatchHistory } from '../persistence/storage';
import { applyMatchToAchievementState, applyMatchToLifetime, buildMatchRecord, defaultAchievementState } from '../stats';
import { recordMatchAction } from '../stats/matchActions';

function game() {
  return createGame({
    players: [
      { id: 'p1', name: 'Viewer' },
      { id: 'p2', name: 'Friend' },
      { id: 'p3', name: 'Bot', controller: 'bot' },
    ],
    seed: 123,
  });
}

describe('attributed match actions', () => {
  it('credits viewer actions once, not an automated move or another remote seat', () => {
    const s = game();
    recordMatchAction(s, { type: 'draw_cards', playerId: 'p1' }, []);
    recordMatchAction(s, { type: 'pass_turn', playerId: 'p1' }, [], true);
    recordMatchAction(s, { type: 'draw_cards', playerId: 'p2' }, []);
    for (let i = 0; i < 100; i += 1) recordMatchAction(s, { type: 'pass_turn', playerId: 'p3' }, []);
    const online = buildMatchRecord(s, { mode: 'live_online', surface: 'multiplayer', viewerId: 'p1' });
    expect(online.viewerActionCount).toBe(1);
    expect(buildMatchRecord(s, { mode: 'hot_seat', surface: 'local' }).viewerActionCount).toBe(2);
    const life = applyMatchToLifetime({ version: 1, players: {} }, online);
    expect(life.players.Viewer.actionsByType).toEqual({ draw_cards: 1 });
    expect(life.players.Friend.actionsByType).toEqual({ draw_cards: 1 });
    expect(life.players.Bot.actionsByType).toEqual({ pass_turn: 100 });
    const achievements = applyMatchToAchievementState(defaultAchievementState(), online);
    expect(achievements.counters.actions).toBe(1);
    expect(achievements.unlockedAt.action_century).toBeUndefined();
    saveMatchHistory([online]);
    expect(loadMatchHistory()[0].viewerActionCount).toBe(1);
    expect(loadMatchHistory()[0].playerActions).toEqual(online.playerActions);
  });

  it('carries action counts in saved state and restores counts from an undo snapshot', () => {
    const initial = game();
    const apply = (s: GameState, action: Action) => {
      const result = applyAction(s, action);
      expect(result.error).toBeUndefined();
      recordMatchAction(result.state, action, result.events);
      return result.state;
    };
    const drawn = apply(initial, { type: 'draw_cards', playerId: 'p1' });
    const snapshot = structuredClone(drawn);
    const passed = apply(drawn, { type: 'pass_turn', playerId: 'p1' });
    expect(passed.statsActions?.p1.manual).toEqual({ draw_cards: 1, pass_turn: 1 });
    expect(snapshot.statsActions?.p1.manual).toEqual({ draw_cards: 1 });
    saveActiveGame(snapshot, 'hot_seat');
    expect(loadActiveGame()?.gameState.statsActions).toEqual(snapshot.statsActions);
  });

  it('does not invent a per-seat total for old aggregate-only history', () => {
    const { playerActions: _seats, viewerActionCount: _count, ...record } = buildMatchRecord(game(), { mode: 'hot_seat', surface: 'local' });
    void _seats; void _count;
    record.actionsByType = { draw: 120 };
    expect(applyMatchToAchievementState(defaultAchievementState(), record).counters.actions).toBe(0);
    const lifetime = applyMatchToLifetime({ version: 1, players: {} }, record);
    expect(lifetime.players.Viewer.actionsByType).toEqual({});
  });
});
