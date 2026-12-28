import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import App from '../App';
import { createGame } from '../engine';
import { saveActiveGame } from '../persistence/storage';
import { defaultDailyChallenge, todayDay } from '../stats';
import type { DailyChallengeV1 } from '../stats';
import { HomePanel } from '../ui/screens/HomePanel';
import { HomeScreen } from '../ui/screens/HomeScreen';

function savedDailyAtTurn(turnCount: number, createdAt = Date.now()) {
  const challenge = defaultDailyChallenge(todayDay(createdAt));
  const game = createGame({
    seed: challenge.seed,
    players: [{ id: 'p1', name: 'You', controller: 'human' }, { id: 'p2', name: 'Daily Rival', controller: 'bot' }],
  });
  saveActiveGame({ ...game, turnCount, createdAt, updatedAt: createdAt }, 'daily_challenge');
  return challenge;
}

const noop = () => {};

const resume = () => {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: /Resume saved game/i }));
};

describe('The daily goal once it is gone', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/');
    localStorage.clear();
  });

  it('still names the target on its last turn', () => {
    const { targetTurns } = defaultDailyChallenge();
    savedDailyAtTurn(targetTurns);
    resume();
    expect(screen.getByText(`Daily goal: win by turn ${targetTurns}`)).toBeVisible();
  });

  it('says it was missed after that turn', () => {
    savedDailyAtTurn(defaultDailyChallenge().targetTurns + 1);
    resume();
    expect(screen.getByText('Daily goal missed')).toBeVisible();
    expect(screen.queryByText(/Daily goal: win by turn/)).not.toBeInTheDocument();
  });

  it('judges a deal kept from yesterday by yesterday’s target', () => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const { targetTurns } = defaultDailyChallenge(todayDay(yesterday.getTime()));
    savedDailyAtTurn(targetTurns + 1, yesterday.getTime());
    resume();
    expect(screen.getByText('Daily goal missed')).toBeVisible();
  });
});

describe('Home after today’s attempt', () => {
  const home = (daily: Partial<DailyChallengeV1>) => render(
    <HomeScreen
      error={null}
      showDailyChallenge
      dailyChallenge={{ ...defaultDailyChallenge(), ...daily }}
      showAchievements={false}
      achievementSummary={{ unlocked: 0, total: 4 }}
      showMultiplayer
      onNewGame={noop}
      onStartPracticeGame={noop}
      onStartDailyChallenge={noop}
      onResumeGame={noop}
      onOpenSavedGames={noop}
      onOpenStats={noop}
      onOpenSettings={noop}
      onOpenMultiplayer={noop}
    />,
  );
  const row = () => screen.getByRole('button', { name: /Start Daily Challenge/i });

  it('says it on the large opening-hand card too', () => {
    const daily = { ...defaultDailyChallenge(), attempts: 1 };
    render(
      <HomePanel panel={{ kind: 'deal', day: daily.day, hand: [], targetTurns: daily.targetTurns }} triedToday onPlayDaily={noop} onOpenStats={noop} singleDailyEntry />,
    );
    expect(screen.getByText(`Tried today · win within ${daily.targetTurns} turns`)).toBeVisible();
    expect(screen.getByRole('button', { name: /Tried today/ })).toBeVisible();
  });

  it('says "Tried today" when the goal was not reached', () => {
    home({ attempts: 1, bestTurnCount: 22 });
    expect(row()).toHaveTextContent('Tried today');
    expect(row()).toHaveAccessibleName(/Tried today/);
  });

  it('keeps saying it after a win that came too late', () => {
    home({ attempts: 2, bestTurnCount: 20, bestWinTurnCount: 20 });
    expect(row()).toHaveTextContent('Tried today');
    expect(row()).toHaveAccessibleName(/Best win: 20 turns/);
  });

  it('does not say it before any attempt, or once the day is won', () => {
    const { unmount } = home({});
    expect(row()).not.toHaveTextContent('Tried today');
    unmount();
    home({ attempts: 1, completed: true, bestWinTurnCount: 9 });
    expect(row()).not.toHaveTextContent('Tried today');
    expect(row()).toHaveTextContent('Beaten in 9 turns');
  });

  it('does not carry yesterday’s attempts past midnight', () => {
    home({ day: '2000-01-01', attempts: 3 });
    expect(row()).not.toHaveTextContent('Tried today');
  });
});
