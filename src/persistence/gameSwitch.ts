import { isGameOver, type GameState } from '../engine';
import { normalizeGameState } from '../engine/core';
import type { MatchMode } from '../ui/experience';
import { loadActiveReplay, saveActiveReplay, type GameReplayLog } from './replays';
import { loadActiveGame, loadMatchHistory, loadSavedGames, saveActiveGame, saveSavedGames, MAX_SAVED_GAME_SLOTS, type SavedGameSlotV1 } from './storage';

export const LOCAL_MATCH_KEY = 'monopolyDeal.localMatch.v1';

export interface LocalMatchOptions {
  speed: boolean;
  speedSeconds?: number;
  series: { bestOf: 1 | 3; wins: Record<string, number>; gameNumber: number; winnerId?: string } | null;
}

export const NO_MATCH_OPTIONS: LocalMatchOptions = { speed: false, series: null };

export function loadLocalMatch(gameCreatedAt: number): LocalMatchOptions {
  try {
    const parsed = JSON.parse(localStorage.getItem(LOCAL_MATCH_KEY) ?? 'null') as (LocalMatchOptions & { gameCreatedAt: number }) | null;
    return parsed?.gameCreatedAt === gameCreatedAt ? { speed: parsed.speed, speedSeconds: parsed.speedSeconds, series: parsed.series } : NO_MATCH_OPTIONS;
  } catch {
    return NO_MATCH_OPTIONS;
  }
}

export function autoSlotName(game: GameState): string {
  const names = game.players.map((player) => player.name);
  const prefix = names.length > 1 ? `${names[0]} vs ${names.slice(1).join(', ')}` : names[0] ?? 'Saved Game';
  const trimmed = prefix.length > 54 ? `${prefix.slice(0, 54)}...` : prefix;
  return `${trimmed} - Turn ${game.turnCount}`;
}

import { todayDay } from '../stats/retention';

export interface GameTarget {
  gameState: GameState;
  matchMode?: MatchMode;
  match?: LocalMatchOptions;
  log?: GameReplayLog | null;
  fresh?: boolean;
  resume?: boolean;
  exchangeId?: string;
}

type Destination = Required<Pick<GameTarget, 'gameState' | 'matchMode' | 'match' | 'log'>>;
interface SwitchPlan {
  destination: Destination;
  removeId?: string;
  insert: SavedGameSlotV1 | null;
  /** When the game being left was last saved, or null when there was none. */
  from?: number | null;
  /** The slot this switch empties, so an abandoned switch can put it back. */
  taken?: SavedGameSlotV1;
}

const JOURNAL = 'monopolyDeal.gameSwitch.v1';

// Repeatable even if the tab was closed after updating only one storage key.
function commit({ destination, insert, removeId }: SwitchPlan) {
  if (insert || removeId) {
    const slots = loadSavedGames().slots.filter(slot => slot.id !== removeId && slot.id !== insert?.id);
    if (insert) slots.unshift(insert);
    if (slots.length > MAX_SAVED_GAME_SLOTS) throw new Error('save_slots_full');
    saveSavedGames({ version: 1, slots });
  }
  const { gameState, matchMode, match, log } = destination;
  saveActiveGame(gameState, matchMode);
  localStorage.setItem(LOCAL_MATCH_KEY, JSON.stringify({ ...match, gameCreatedAt: gameState.createdAt }));
  saveActiveReplay(log);
  localStorage.removeItem(JOURNAL);
}

const sameState = (a: GameState, b: GameState) => JSON.stringify(normalizeGameState(a)) === JSON.stringify(normalizeGameState(b));

/** The switch failed, and the player carried on with the game they were in. */
function overtaken({ destination, from }: SwitchPlan) {
  if (from === undefined) return false;
  const active = loadActiveGame();
  return (active?.timestamp ?? null) !== from && !(active && sameState(active.gameState, destination.gameState));
}

function readJournal(): SwitchPlan | null {
  try {
    return JSON.parse(localStorage.getItem(JOURNAL) ?? 'null') as SwitchPlan | null;
  } catch {
    localStorage.removeItem(JOURNAL);
    return null;
  }
}

export function recoverSwitch() {
  try {
    const plan = readJournal();
    if (!plan) return true;
    if (!overtaken(plan)) {
      commit(plan);
      return true;
    }
    const { taken } = plan;
    if (taken) saveSavedGames({ version: 1, slots: [taken, ...loadSavedGames().slots.filter(slot => slot.id !== taken.id)] });
    localStorage.removeItem(JOURNAL);
    return true;
  } catch {
    return false;
  }
}

/** Unfinished, and either started or part of a best-of-3 that has been. */
function worthKeeping(game: GameState) {
  return !isGameOver(game).done && (game.history.length > 0 || (loadLocalMatch(game.createdAt).series?.gameNumber ?? 1) > 1);
}

export function switchGame(target: GameTarget, discard = false) {
  if (!recoverSwitch()) throw new Error('pending_switch');
  const current = loadActiveGame();
  const slots = loadSavedGames().slots;
  if (target.fresh && target.matchMode === 'daily_challenge') {
    const counted = new Set(loadMatchHistory().filter(record => record.surface === 'local').map(record => record.startedAt));
    const daily = [current, ...slots].find(item => item?.matchMode === 'daily_challenge'
      && todayDay(item.gameState.createdAt) === todayDay() && !isGameOver(item.gameState).done
      && !counted.has(item.gameState.createdAt));
    if (daily) {
      target = { ...daily, resume: daily === current, exchangeId: 'parked' in daily && daily.parked ? (daily as SavedGameSlotV1).id : undefined };
    }
  }
  const { gameState, matchMode = 'hot_seat', exchangeId } = target;
  const taken = exchangeId ? slots.find(slot => slot.id === exchangeId && slot.updatedAt === (target as SavedGameSlotV1).updatedAt) : undefined;
  if (exchangeId && !taken) {
    throw new Error('changed_slot');
  }
  let insert: SavedGameSlotV1 | null = null;
  if (!discard && !target.resume && current && worthKeeping(current.gameState)) {
    if (!exchangeId && slots.length >= MAX_SAVED_GAME_SLOTS) return null;
    const now = Date.now();
    const saved = slots.some(slot => slot.id !== exchangeId && sameState(slot.gameState, current.gameState));
    insert = saved ? null : {
      id: exchangeId ?? 'switch-' + now, name: autoSlotName(current.gameState), createdAt: now, updatedAt: now,
      gameState: current.gameState, matchMode: current.matchMode,
      match: loadLocalMatch(current.gameState.createdAt), log: loadActiveReplay(current.gameState), parked: true,
    };
  }
  const destination = {
    gameState, matchMode, match: target.match ?? loadLocalMatch(gameState.createdAt),
    log: target.fresh ? { initial: structuredClone(gameState), actions: [] }
      : target.log === undefined ? loadActiveReplay(gameState) : target.log,
  };
  // Resuming changes nothing on disk, so it works even when storage is full.
  if (target.resume) return { ...destination, undo: null };
  const plan: SwitchPlan = { destination, insert, removeId: exchangeId, from: current?.timestamp ?? null, taken };
  if (insert || exchangeId) localStorage.setItem(JOURNAL, JSON.stringify(plan));
  commit(plan);
  return { ...destination, undo: insert };
}
