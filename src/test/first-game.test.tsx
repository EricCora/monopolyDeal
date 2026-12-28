/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import App from '../App';
import { createGame, getNextPrompt } from '../engine';
import { saveRecoveryEntry } from '../persistence/multiplayerRecovery';
import { clearActiveGame, saveActiveGame, upsertSavedGameSlot } from '../persistence/storage';
import { FIRST_GAME_TIPS, firstGameTip, shouldOfferFirstGame } from '../walkthrough/firstGame';

const offer = () => screen.queryByRole('button', { name: 'Guided first game' });

describe('The guided first game', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/');
    localStorage.clear();
  });

  it('is offered to a brand-new player, and only once', () => {
    const first = render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(offer()).not.toBeInTheDocument();
    first.unmount();
    render(<App />);
    expect(offer()).not.toBeInTheDocument();
  });

  it('is not offered to someone with a game already', () => {
    saveActiveGame(createGame({ seed: 1, players: [{ id: 'p1', name: 'You' }, { id: 'p2', name: 'Bot', controller: 'bot' }] }));
    render(<App />);
    expect(offer()).not.toBeInTheDocument();
  });

  it('is not offered after saved games or finished ones', () => {
    const none = { offered: false, activeGame: false, savedGames: 0, finishedGames: 0 };
    expect(shouldOfferFirstGame(none)).toBe(true);
    expect(shouldOfferFirstGame({ ...none, savedGames: 1 })).toBe(false);
    expect(shouldOfferFirstGame({ ...none, finishedGames: 1 })).toBe(false);
  });

  it('runs tips over an easy practice game, which can be stopped', () => {
    render(<App />);
    fireEvent.click(offer()!);
    expect(screen.getByText(FIRST_GAME_TIPS.draw)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Draw cards' }));
    expect(screen.queryByText(FIRST_GAME_TIPS.draw)).not.toBeInTheDocument();
    expect(screen.getByText(FIRST_GAME_TIPS.play)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Stop tips' }));
    expect(screen.queryByRole('complementary', { name: 'First game tip' })).not.toBeInTheDocument();
  });

  it('can be reopened from the Rules', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rules' }));
    fireEvent.click(screen.getByRole('button', { name: 'Play a guided first game' }));
    expect(screen.getByText(FIRST_GAME_TIPS.draw)).toBeVisible();
  });

  it('is gone for good once any game has opened, even with that game deleted', () => {
    const first = render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Practice vs Bots' }));
    fireEvent.click(screen.getByRole('button', { name: 'Classic, Easy' }));
    first.unmount();
    clearActiveGame();
    render(<App />);
    expect(offer()).not.toBeInTheDocument();
  });

  it('is gone for good once a save has been seen, even with that save deleted', () => {
    saveActiveGame(createGame({ seed: 1, players: [{ id: 'p1', name: 'You' }, { id: 'p2', name: 'Bot', controller: 'bot' }] }));
    const first = render(<App />);
    first.unmount();
    clearActiveGame();
    render(<App />);
    expect(offer()).not.toBeInTheDocument();
  });

  it('is not offered to someone who has been in an online room', () => {
    saveRecoveryEntry({
      roomCode: 'ABCD', playerName: 'Sam', seatId: 'p1', resumeToken: 'token',
      recoveryState: 'resumable', lastKnownStatus: 'finished', lastSeenAt: Date.now(), userExited: true,
    });
    render(<App />);
    expect(offer()).not.toBeInTheDocument();
  });

  it('keeps its tips out of another game loaded from the table', () => {
    upsertSavedGameSlot({
      name: 'Older game',
      gameState: createGame({ seed: 2, players: [{ id: 'p1', name: 'You' }, { id: 'p2', name: 'Bot', controller: 'bot' }] }),
      matchMode: 'practice',
    });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Rules' }));
    fireEvent.click(screen.getByRole('button', { name: 'Play a guided first game' }));
    expect(screen.getByText(FIRST_GAME_TIPS.draw)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Save Game' }));
    fireEvent.click(screen.getByRole('button', { name: /^Load/ }));
    expect(screen.getByRole('button', { name: 'Draw cards' })).toBeVisible();
    expect(screen.queryByRole('complementary', { name: 'First game tip' })).not.toBeInTheDocument();
  });

  it('gives a tip its own strip of the screen, and takes it back', () => {
    const space = () => document.documentElement.style.getPropertyValue('--first-game-tip-space');
    render(<App />);
    fireEvent.click(offer()!);
    expect(space()).toMatch(/px$/);
    fireEvent.click(screen.getByRole('button', { name: 'Stop tips' }));
    expect(space()).toBe('');
    // The table starts below that strip instead of lying under the tip.
    const css = readFileSync(resolve(process.cwd(), 'src/walkthrough/firstGame.css'), 'utf8');
    expect(css).toMatch(/\.game-table-screen\s*\{\s*top:\s*var\(--first-game-tip-space, 0px\);/);
  });

  it('only speaks to the player, about their own moment', () => {
    const game = createGame({ seed: 1, players: [{ id: 'p1', name: 'You' }, { id: 'p2', name: 'Bot', controller: 'bot' }] });
    expect(firstGameTip(game, getNextPrompt(game), 'p1')).toBe('draw');
    expect(firstGameTip(game, getNextPrompt(game), 'p2')).toBeNull();
  });
});
