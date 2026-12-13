import { describe, expect, it } from 'vitest';
import { chooseHeuristicAction } from '../ai';
import { applyAction, createGame, getLegalActions, getNextPrompt, isGameOver, type Action } from '../engine';
import { loadActiveReplay, loadReplays, saveActiveReplay, saveReplay } from '../persistence/replays';
import { replayStateFingerprint } from '../replay/serialize';
import { replayPositions } from '../replay/positions';
import { formatClock } from '../ui/table/boardModel';
import { cardBackOptions, newlyUnlocked, tableStyleOptions } from '../ui/unlockables';

const NEW_PLAYER = { wins: 0, actions: 0, quickWins: 0 };

describe('appearance is independent of gameplay progress', () => {
  it('offers all ten tables and five backs on first launch', () => {
    expect(tableStyleOptions(NEW_PLAYER).filter(item => item.unlocked).map(item => item.value)).toEqual([
      'carbon', 'harbor', 'christmas', 'christmas_pink', 'premium_tabletop', 'classic_green', 'neon_arcade', 'sunset_lounge', 'royal_velvet', 'midnight_vault',
    ]);
    expect(cardBackOptions(NEW_PLAYER).filter(item => item.unlocked).map(item => item.value)).toEqual([
      'classic_red', 'ocean_blue', 'forest_green', 'midnight_gold', 'neon_grid',
    ]);
  });

  it('never asks for a milestone to preview or change a cosmetic', () => {
    const next = { wins: 10, actions: 100, quickWins: 1 };
    expect(tableStyleOptions(NEW_PLAYER)).toEqual(tableStyleOptions(next));
    expect(cardBackOptions(NEW_PLAYER)).toEqual(cardBackOptions(next));
    expect([...tableStyleOptions(next), ...cardBackOptions(next)].every(item => !item.needs)).toBe(true);
  });

  it('does not announce existing styles as newly earned', () => {
    expect(newlyUnlocked(NEW_PLAYER, { wins: 1, actions: 3, quickWins: 0 })).toEqual([]);
    expect(newlyUnlocked(NEW_PLAYER, { wins: 10, actions: 100, quickWins: 1 })).toEqual([]);
  });
});

describe('replays', () => {
  function playGame() {
    const initial = createGame({ seed: 11, players: [{ id: 'p1', name: 'Ann' }, { id: 'p2', name: 'Bob' }] });
    let state = initial;
    const actions: Action[] = [];
    for (let step = 0; step < 3000 && !isGameOver(state).done; step += 1) {
      const actorId = getNextPrompt(state).playerId;
      const legal = getLegalActions(state, actorId);
      const action = chooseHeuristicAction(state, actorId, legal)?.action ?? legal[0].action;
      const result = applyAction(state, action);
      state = result.state;
      actions.push(action);
    }
    return { initial, actions, final: state };
  }

  it('rebuilds every position up to the exact end of the game, across a save', () => {
    const { initial, actions, final } = playGame();
    expect(isGameOver(final).done).toBe(true);
    const stored = JSON.parse(JSON.stringify({ initial, actions }));
    const positions = replayPositions(stored);
    expect(positions).toHaveLength(actions.length + 1);
    expect(replayStateFingerprint(positions[positions.length - 1])).toBe(replayStateFingerprint(final));
  });

  it('stops at a move that does not apply, instead of crashing the screen', () => {
    const { initial } = playGame();
    const positions = replayPositions({ initial, actions: [{ type: 'pass_turn', playerId: 'nobody' }] });
    expect(positions).toHaveLength(1);
  });

  it('keeps only the newest', () => {
    const { initial } = playGame();
    for (let index = 0; index < 22; index += 1) saveReplay({ id: `g${index}`, endedAt: index, title: `Game ${index}`, initial, actions: [] });
    const kept = loadReplays().map((entry) => entry.id);
    expect(kept).toHaveLength(20);
    expect(kept[0]).toBe('g21');
    expect(kept).not.toContain('g1');
  });

  it('only resumes a log that belongs to the same game', () => {
    const { initial } = playGame();
    saveActiveReplay({ initial, actions: [] });
    expect(loadActiveReplay(initial)?.actions).toEqual([]);
    expect(loadActiveReplay({ ...initial, createdAt: initial.createdAt + 1 })).toBeNull();
  });
});

describe('formatClock', () => {
  it('reads as minutes, then hours, then days', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(45_000)).toBe('0:45');
    expect(formatClock(125_000)).toBe('2:05');
    expect(formatClock(3 * 3_600_000 + 60_000)).toBe('3h 1m');
    expect(formatClock(50 * 3_600_000)).toBe('2d 2h');
    expect(formatClock(-5)).toBe('0:00');
  });
});
