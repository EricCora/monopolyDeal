import { useSyncExternalStore } from 'react';

export const polishOptions = [
  ['tableScoreboard', 'Table Scoreboard'],
  ['rentFlow', 'Rent on the Table'],
  ['cardFeedback', 'Card Feedback'],
  ['homeHierarchy', 'Simpler Home'],
  ['friendsHub', 'Play with Friends'],
] as const;

export type PolishFlag = (typeof polishOptions)[number][0];
type PolishFlags = Readonly<Record<PolishFlag, boolean>>;
const key = 'monopolyDeal.polishFlags.v1';
const defaults: PolishFlags = Object.freeze({
  tableScoreboard: true, rentFlow: true, cardFeedback: true, homeHierarchy: true, friendsHub: true,
});
const listeners = new Set<() => void>();
let source: string | null | undefined;
let snapshot = defaults;
let storedDuringSession: string | undefined;

export function parsePolishFlags(raw: string | null): PolishFlags {
  if (raw === null) return defaults;
  try {
    const saved = JSON.parse(raw);
    return Object.freeze({
      tableScoreboard: saved?.tableScoreboard !== false,
      rentFlow: saved?.rentFlow !== false,
      cardFeedback: saved?.cardFeedback !== false,
      homeHierarchy: saved?.homeHierarchy !== false,
      friendsHub: saved?.friendsHub !== false,
    });
  } catch { return defaults; }
}

function readFlags(): PolishFlags {
  let raw: string | null = storedDuringSession ?? null;
  if (storedDuringSession === undefined) {
    try { raw = window.localStorage.getItem(key); } catch { /* storage is optional */ }
  }
  if (source !== raw) {
    source = raw;
    snapshot = parsePolishFlags(raw);
  }
  return snapshot;
}

function onStorage(event: StorageEvent) {
  if (event.key === key || event.key === null) emitChange();
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) window.addEventListener('storage', onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('storage', onStorage);
  };
}

function emitChange() { for (const listener of listeners) listener(); }

export function setPolishFlag(flag: PolishFlag, enabled: boolean) {
  const raw = JSON.stringify({ ...readFlags(), [flag]: enabled });
  try {
    window.localStorage.setItem(key, raw);
    storedDuringSession = undefined;
  } catch { storedDuringSession = raw; }
  emitChange();
}

export function usePolishFlags(): PolishFlags {
  return useSyncExternalStore(subscribe, readFlags, () => defaults);
}
