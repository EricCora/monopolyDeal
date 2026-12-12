import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createGame } from '../engine';
import { canResumeFromHome, type MultiplayerRecoveryEntry } from '../persistence/multiplayerRecovery';
import { loadDailyChallenge, saveDailyChallenge } from '../persistence/storage';
import { applyMatchToDailyChallenge, bestDailyWin, buildMatchRecord, buildPostGameSummary, defaultDailyChallenge } from '../stats';
import { PostGameScreen } from '../ui/screens/PostGameScreen';
import { ReplayScreen } from '../ui/screens/ReplayScreen';
import { buildPostGameShareModel, buildPostGameShareSvg } from '../ui/share/postGameShare';

function match(winnerId?: string, turnCount = 14) {
  const game = createGame({
    seed: 18,
    players: [{ id: 'p1', name: 'You' }, { id: 'p2', name: 'Daily Rival', controller: 'bot' }],
  });
  return { ...game, winnerId, turnCount };
}

describe('playtest results polish', () => {
  it('does not let a faster loss replace the best win or contaminate legacy values', () => {
    const initial = defaultDailyChallenge();
    const loss = buildMatchRecord(match('p2', 7), { mode: 'daily_challenge', surface: 'local' });
    const win = buildMatchRecord(match('p1', 17), { mode: 'daily_challenge', surface: 'local' });
    const afterLoss = applyMatchToDailyChallenge(initial, loss);
    expect(afterLoss.attempts).toBe(1);
    expect(bestDailyWin(afterLoss, [loss])).toBeUndefined();
    const afterWin = applyMatchToDailyChallenge(afterLoss, win);
    expect(afterWin.bestWinTurnCount).toBe(17);
    expect(afterWin.attempts).toBe(2);
    expect(afterWin.completed).toBe(false);
    saveDailyChallenge(afterWin);
    expect(loadDailyChallenge().bestWinTurnCount).toBe(17);
    localStorage.removeItem('monopolyDeal.dailyChallenge.v1');
    expect(bestDailyWin({ ...afterLoss, bestTurnCount: 7 }, [loss, win])).toBe(17);
  });

  it('shows the Daily goal verdict and a quiet defeat without losing recap and retry', () => {
    const game = match('p2');
    game.players[1].properties.dark_blue = [
      { cardId: 'dark_blue_1#1', assignedColor: 'dark_blue' },
      { cardId: 'dark_blue_1#2', assignedColor: 'dark_blue' },
    ];
    const summary = buildPostGameSummary(game, { version: 1, players: {} });
    summary.momentumShift = summary.winningMove;
    const onStartRematch = vi.fn();
    const noop = () => undefined;
    const { container } = render(<PostGameScreen
      game={game} postGameSummary={summary} celebrationEnabled reduceCelebrationEffects={false}
      prefersReducedMotion={false} isSharing={false} shareStatus={null} replayEvents={[]}
      showReplayTimeline={false} showAchievements={false} recentAchievementUnlockLabels={[]}
      titleRef={{ current: null }} formatDuration={(seconds) => `${seconds}s`}
      onToggleReduceEffects={noop} onStartRematch={onStartRematch}
      dailyOutcome={{ reachedGoal: false, targetTurns: 12, attempts: 1, isToday: true }}
      onWatchReplay={noop} onShareImage={noop} onOpenSetup={noop} onOpenStats={noop} onGoHome={noop}
    />);
    expect(screen.getByRole('heading', { name: 'Defeat' })).toBeVisible();
    expect(screen.getByText('Daily Rival won the match.')).toBeVisible();
    expect(screen.getByRole('img', { name: 'Winning sets: Dark Blue' })).toBeVisible();
    expect(screen.queryByText('Momentum Shift')).toBeNull();
    expect(container.querySelector('.postgame-trophy, .has-celebration')).toBeNull();
    const outcome = screen.getByRole('region', { name: 'Daily Deal outcome' });
    expect(within(outcome).getByRole('heading', { name: 'Daily goal missed' })).toBeVisible();
    expect(outcome).toHaveTextContent('14 turns played · Goal: win by turn 12');
    expect(outcome).toHaveTextContent('1 attempt today · Best win: none recorded');
    expect(screen.getByRole('region', { name: 'Final Standings' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Watch Replay' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(onStartRematch).toHaveBeenCalledOnce();
  });

  it('labels the source replay mode and never describes playback as waiting for you', () => {
    render(<ReplayScreen log={{ initial: match(undefined, 1), actions: [] }} matchMode="practice" reducedMotion onClose={() => undefined} />);
    expect(screen.getByText('Practice Replay')).toBeVisible();
    expect(screen.getByText('Your turn')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Draw Step Open game log' })).toBeVisible();
    expect(screen.queryByText(/You’s turn|You's turn|Waiting for You|Hot Seat/)).not.toBeInTheDocument();
  });

  it('does not offer expired, finished, forgotten, or spectator seats on Home', () => {
    const entry: MultiplayerRecoveryEntry = {
      roomCode: 'ABCDF', playerName: 'You', playerId: 'p1', sessionToken: 'test-seat-token',
      recoveryState: 'resumable', lastSeenAt: 500, lastKnownStatus: 'active',
      reconnectDeadlineMs: 1_000, userExited: true,
    };
    expect(canResumeFromHome(entry, 999)).toBe(true);
    expect(canResumeFromHome(entry, 1_000)).toBe(false);
    expect(canResumeFromHome({ ...entry, lastKnownStatus: 'finished' }, 999)).toBe(false);
    expect(canResumeFromHome({ ...entry, sessionToken: undefined }, 999)).toBe(false);
    expect(canResumeFromHome({ ...entry, playerId: 's1' }, 999)).toBe(false);
    expect(canResumeFromHome({ ...entry, recoveryState: 'room_closed' }, 999)).toBe(false);
  });

  it('keeps Monopoly Deal on its own SVG title line independently of the winner', () => {
    const summary = buildPostGameSummary(match('p2'), { version: 1, players: {} });
    const svg = buildPostGameShareSvg(buildPostGameShareModel(summary));
    const document = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const rows = Array.from(document.querySelectorAll('text'), (element) => element.textContent);
    expect(rows).toContain('Monopoly Deal');
    expect(rows).toContain('Daily Rival won!');
    expect(rows).not.toContain('Daily Rival won Monopoly…');
  });
});
