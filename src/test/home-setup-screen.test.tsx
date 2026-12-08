import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setPolishFlag } from '../ui/polishFlags';
import { HomeScreen } from '../ui/screens/HomeScreen';
import { SetupScreen } from '../ui/screens/SetupScreen';

afterEach(() => {
  act(() => setPolishFlag('homeHierarchy', true));
});

describe('Home and setup screens', () => {
  it('restores the original home when Simpler Home is switched off', () => {
    setPolishFlag('homeHierarchy', false);
    render(
      <HomeScreen
        error={null}
        showDailyChallenge
        dailyChallenge={{
          targetTurns: 5,
          completed: false,
          attempts: 2,
          bestTurnCount: 6,
        }}
        showAchievements
        achievementSummary={{ unlocked: 4, total: 10 }}
        showMultiplayer
        onNewGame={vi.fn()}
        onStartPracticeGame={vi.fn()}
        onStartDailyChallenge={vi.fn()}
        onResumeGame={vi.fn()}
        onOpenSavedGames={vi.fn()}
        onOpenStats={vi.fn()}
        onOpenSettings={vi.fn()}
        onOpenMultiplayer={vi.fn()}
      />,
    );

    expect(screen.getByText(/premium tabletop match night/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /start hot seat/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play with friends' })).toBeInTheDocument();
    expect(screen.getByLabelText(/quick match facts/i)).toBeInTheDocument();
    expect(screen.getByText(/2-5/i)).toBeInTheDocument();
    expect(screen.getByText(/jump back into active tables/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /resume saved game/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/daily challenge summary/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/achievements summary/i)).toBeInTheDocument();
  });

  it('shows the setup snapshot and preserves start flow controls', () => {
    const onPlayerCountChange = vi.fn();
    const onStartMatch = vi.fn();

    render(
      <SetupScreen
        setup={{
          playerCount: 3,
          playerNames: ['Player 1', 'Player 2', 'Player 3', 'Player 4'],
          playerControllers: ['human', 'human', 'bot', 'human'],
          botDifficulties: ['easy', 'easy', 'hard', 'easy'],
          customRules: {
            winCompleteSets: 3,
            maxHandAtEndTurn: 7,
            maxPlaysPerTurn: 3,
          },
        }}
        allowAiOpponents
        allowCustomRules
        onPlayerCountChange={onPlayerCountChange}
        onPlayerNameChange={vi.fn()}
        onPlayerControllerChange={vi.fn()}
        onPlayerDifficultyChange={vi.fn()}
        onChangeCustomRule={vi.fn()}
        onStartMatch={onStartMatch}
        onBack={vi.fn()}
      />,
    );

    expect(screen.getByText(/set the table/i)).toBeInTheDocument();
    expect(screen.getByText(/3 seats · 3 sets to win/i)).toBeInTheDocument();
    expect(screen.getByText(/house rules/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/total players/i), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: /start match/i }));

    expect(onPlayerCountChange).toHaveBeenCalledWith(5);
    expect(onStartMatch).toHaveBeenCalledTimes(1);
  });
});

describe('The home screen', () => {
  const props = {
    error: null,
    showDailyChallenge: true,
    dailyChallenge: { targetTurns: 12, completed: false, attempts: 0, bestTurnCount: null },
    showAchievements: false,
    achievementSummary: { unlocked: 0, total: 4 },
    showMultiplayer: true,
    onNewGame: vi.fn(),
    onStartPracticeGame: vi.fn(),
    onStartDailyChallenge: vi.fn(),
    onResumeGame: vi.fn(),
    onOpenSavedGames: vi.fn(),
    onOpenStats: vi.fn(),
    onOpenSettings: vi.fn(),
    onOpenMultiplayer: vi.fn(),
  };

  it('asks which practice game before starting one', () => {
    const onStartPracticeGame = vi.fn();
    render(<HomeScreen {...props} onStartPracticeGame={onStartPracticeGame} />);

    fireEvent.click(screen.getByRole('button', { name: 'Practice vs Bots' }));
    expect(onStartPracticeGame).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'No Mercy, Hard' }));
    expect(onStartPracticeGame).toHaveBeenCalledWith('no_mercy', 'hard');
  });

  it("deals today's hand and plays it", () => {
    const onStartDailyChallenge = vi.fn();
    render(<HomeScreen {...props} onStartDailyChallenge={onStartDailyChallenge} panel={{ kind: 'deal', day: '2026-12-03', hand: ['money_1#5', 'sly_deal#1'], targetTurns: 12 }} />);

    const deal = screen.getByRole('region', { name: "Today's deal" });
    expect(deal).toHaveTextContent('Thu, Dec 3');
    expect(screen.getByRole('img', { name: /sly deal/i })).toBeInTheDocument();
    const start = screen.getByRole('button', { name: /new game/i });
    expect(start.compareDocumentPosition(deal) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('button', { name: /resume saved game/i })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /daily challenge/i })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /play this hand/i }));
    expect(onStartDailyChallenge).toHaveBeenCalledTimes(1);

    act(() => setPolishFlag('homeHierarchy', false));
    expect(deal.compareDocumentPosition(screen.getByRole('button', { name: /new game/i })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('button', { name: /start daily challenge/i })).toBeInTheDocument();
  });

  it('shows the table and makes Resume the main button while a game is in progress', () => {
    const onResumeGame = vi.fn();
    render(
      <HomeScreen
        {...props}
        onResumeGame={onResumeGame}
        activeGame={{ players: ['You', 'House Bot'], turn: 7, variant: 'classic' }}
        panel={{ kind: 'table', table: { headline: 'Your turn', setsToWin: 3, seats: [
          { id: 'p1', name: 'You', handCount: 1, bank: 7, colors: ['red'], completeSets: 1, isTurn: true },
          { id: 'p2', name: 'House Bot', handCount: 6, bank: 0, colors: [], completeSets: 0, isTurn: false },
        ] } }}
      />,
    );

    expect(screen.getByRole('listitem', { name: 'You: 1 card, $7 bank, properties in Red, 1 of 3 sets' })).toBeInTheDocument();
    const resume = screen.getByRole('button', { name: /resume saved game/i });
    expect(resume).toHaveTextContent('Continue game');
    expect(resume).toHaveTextContent('Classic · 2 players · Turn 7');
    const table = screen.getByRole('region', { name: 'Your table' });
    expect(resume.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('button', { name: /start daily challenge/i })).toBeInTheDocument();
    fireEvent.click(resume);
    expect(onResumeGame).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /new game/i })).toBeInTheDocument();
  });

  it('recaps the last game and opens the stats', () => {
    const onOpenStats = vi.fn();
    render(<HomeScreen {...props} onOpenStats={onOpenStats} panel={{ kind: 'recap', recap: { headline: 'Ava wins!', beat: 'Beat you', meta: 'Classic · 11 turns', when: 'Today', sets: ['dark_blue'] } }} />);

    expect(screen.getByRole('region', { name: 'Last game' })).toHaveTextContent('Ava wins!');
    expect(screen.getByRole('list', { name: 'Winning sets' })).toHaveTextContent('Dark Blue');
    fireEvent.click(screen.getByRole('button', { name: /see stats/i }));
    expect(onOpenStats).toHaveBeenCalledTimes(1);
  });
});
