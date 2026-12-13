import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import App from '../App';
import { chooseHeuristicAction } from '../ai';
import { applyAction, createGame, getLegalActions, getNextPrompt, isGameOver, type Action } from '../engine';
import { loadPracticeResults, saveActiveReplay, savePracticeResult, saveReplay } from '../persistence/replays';
import { saveActiveGame, saveMatchHistory } from '../persistence/storage';
import { replayPositions } from '../replay/positions';
import { practiceDecisions, suggestedDecision } from '../replay/practice';
import { buildMatchRecord } from '../stats';

const players = [
  { id: 'p1', name: 'You', controller: 'human' as const },
  { id: 'p2', name: 'Ada', controller: 'bot' as const },
];

// Also played on the iOS simulator. This is a real deal, not a patched mid-game snapshot.
function play() {
  const initial = createGame({ seed: 3446, players, ruleset: { winCompleteSets: 1 } });
  const actions: Action[] = [];
  let state = initial;
  while (!isGameOver(state).done && actions.length < 100) {
    const actor = getNextPrompt(state).playerId;
    const legal = getLegalActions(state, actor);
    const action = chooseHeuristicAction(state, actor, legal)?.action ?? legal[0].action;
    state = applyAction(state, action).state;
    actions.push(action);
  }
  expect(state.winnerId).toBe('p1');
  const record = buildMatchRecord(state, { mode: 'practice', surface: 'local' });
  const log = { initial, actions };
  const positions = replayPositions(log);
  return { record, log, positions };
}

function regularStorage() {
  return Object.fromEntries(Object.entries(localStorage).filter(([key]) => !key.includes('practiceResults')));
}

describe('Play It Again', () => {
  beforeEach(() => localStorage.clear());

  it('finds the payment before it is applied on the bot’s turn, and refuses unsafe forks', () => {
    const { record, log, positions } = play();
    const choices = practiceDecisions(log, positions, record);
    expect(choices.every((item) => getNextPrompt(positions[item.index]).playerId === 'p1')).toBe(true);
    expect(suggestedDecision(choices)).toMatchObject({ index: 27, turn: 4, title: 'Double Rent · $2' });
    expect(suggestedDecision(choices, 0)?.index).toBe(0);
    expect(positions[27].players[positions[27].currentPlayerIndex].id).toBe('p2');
    for (const invalid of [
      undefined, { ...record, mode: 'daily_challenge' as const }, { ...record, mode: 'live_online' as const },
      { ...record, roomCode: 'ABCD' }, { ...record, surface: 'multiplayer' as const },
      { ...record, viewerWon: false }, { ...record, startedAt: record.startedAt + 1 },
    ]) expect(practiceDecisions(log, positions, invalid)).toEqual([]);
    expect(practiceDecisions(log, positions.slice(0, -1), record)).toEqual([]);
    const truncated = { ...log, actions: log.actions.slice(0, -1) };
    expect(practiceDecisions(truncated, replayPositions(truncated), record)).toEqual([]);
    const shared = structuredClone(log);
    shared.initial.players[1].controller = 'human';
    expect(practiceDecisions(shared, replayPositions(shared), record)).toEqual([]);
    const missingCard = structuredClone(log);
    missingCard.initial.drawPile.pop();
    expect(practiceDecisions(missingCard, replayPositions(missingCard), record)).toEqual([]);
  });

  it('plays another payment, keeps only the latest finished attempt and returns to one unchanged result', async () => {
    const { record, log } = play();
    saveMatchHistory([record]);
    saveReplay({ ...log, id: record.id, endedAt: record.endedAt, title: 'You won', mode: 'practice' });
    const active = createGame({ seed: 42, players });
    saveActiveGame(active, 'practice');
    saveActiveReplay({ initial: active, actions: [] });
    savePracticeResult({ matchId: record.id, decision: 'Previous attempt', won: true });
    render(<App />);
    const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
    click('Stats & History');
    fireEvent.click(await screen.findByRole('button', { name: 'Open' }, { timeout: 5000 }));
    const before = regularStorage();
    click('Watch Replay');
    click('Play It Again');
    const picker = screen.getByRole('dialog', { name: 'Play It Again' });
    expect(within(picker).getByRole('button', { name: 'Turn 4 · Double Rent · $2' })).toHaveAttribute('aria-pressed', 'true');
    click('Try another move');
    expect(screen.getByRole('button', { name: 'Confirm Payment of $0' })).toBeDisabled();
    click(/Pay with Utility/i);
    click('Confirm Payment of $2');
    const result = screen.getByRole('dialog', { name: 'Retry complete' });
    expect(within(result).getByText('You lost')).toBeInTheDocument();
    expect(loadPracticeResults()).toEqual([{ matchId: record.id, decision: 'Turn 4 · Double Rent · $2', won: false }]);
    click('Try again');
    expect(screen.getByRole('button', { name: 'Confirm Payment of $0' })).toBeDisabled();
    click('Game menu');
    click('Back to Replay');
    expect(screen.getByText(`Move 27 of ${log.actions.length}`)).toBeInTheDocument();
    click('Close replay');
    expect(screen.getByText('Last practice · You lost')).toBeInTheDocument();
    expect(regularStorage()).toEqual(before);
  });
});
