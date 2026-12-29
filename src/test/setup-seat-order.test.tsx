import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SetupScreen } from '../ui/screens/SetupScreen';
import { reorderSetupSeats } from '../ui/screens/setupSeats';
import type { SetupViewModel } from '../ui/types';

const setup: SetupViewModel = {
  playerCount: 3,
  playerNames: ['Eric', 'Hugo', 'Nora', 'Player 4', 'Player 5'],
  playerControllers: ['human', 'bot', 'bot', 'human', 'human'],
  botDifficulties: ['easy', 'easy', 'hard', 'easy', 'easy'],
  customRules: { winCompleteSets: 3, maxHandAtEndTurn: 7, maxPlaysPerTurn: 3 },
};

describe('Turn order in local setup', () => {
  it('moves each seat with its name, controller and bot level, and leaves unused seats alone', () => {
    const next = reorderSetupSeats(setup, ['s3', 's1', 's2']);
    expect(next?.seatKeys).toEqual(['s3', 's1', 's2', 's4', 's5']);
    expect(next?.playerNames).toEqual(['Nora', 'Eric', 'Hugo', 'Player 4', 'Player 5']);
    expect(next?.playerControllers).toEqual(['bot', 'human', 'bot', 'human', 'human']);
    expect(next?.botDifficulties).toEqual(['hard', 'easy', 'easy', 'easy', 'easy']);
    // A second move starts from the first one.
    expect(reorderSetupSeats(next!, ['s1', 's3', 's2'])?.playerNames.slice(0, 3)).toEqual(['Eric', 'Nora', 'Hugo']);
  });

  it('refuses an order that misses, repeats or adds a seat, or changes nothing', () => {
    expect(reorderSetupSeats(setup, ['s2', 's1'])).toBeNull();
    expect(reorderSetupSeats(setup, ['s2', 's2', 's1'])).toBeNull();
    expect(reorderSetupSeats(setup, ['s2', 's1', 's4'])).toBeNull();
    expect(reorderSetupSeats(setup, ['s1', 's2', 's3'])).toBeNull();
  });

  it('shows a Turn Order card on the Pass and Play screen that reports the new order', () => {
    const onReorderSeats = vi.fn();
    render(
      <SetupScreen
        setup={setup}
        allowAiOpponents
        allowCustomRules={false}
        onPlayerCountChange={vi.fn()}
        onPlayerNameChange={vi.fn()}
        onPlayerControllerChange={vi.fn()}
        onPlayerDifficultyChange={vi.fn()}
        onReorderSeats={onReorderSeats}
        onChangeCustomRule={vi.fn()}
        onStartMatch={vi.fn()}
        onBack={vi.fn()}
      />,
    );
    const card = screen.getByRole('region', { name: /turn order/i });
    expect(within(card).getAllByRole('listitem').map((row) => row.querySelector('strong')?.textContent)).toEqual(['Eric', 'Hugo', 'Nora']);
    fireEvent.click(within(card).getByRole('button', { name: /move nora earlier/i }));
    expect(onReorderSeats).toHaveBeenCalledWith(['s1', 's3', 's2']);
  });
});
