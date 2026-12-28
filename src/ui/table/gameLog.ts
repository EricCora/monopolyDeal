import { formatPropertyColor, getCardDefinition, type GameVariant } from '../../cards/catalog';
import type { GameEvent } from '../../engine';
import { phrase, sayAs } from './wording';

export type LogFilter = 'all' | 'action' | 'money' | 'property';
export type LogTone = 'action' | 'money' | 'property' | 'turn' | 'neutral';

export interface LogEntry {
  id: string;
  message: string;
  tone: LogTone;
  filter: Exclude<LogFilter, 'all'> | 'turn';
  /** A symbol name, shared by meaning with the iOS log. */
  icon: 'draw' | 'dollar' | 'stack' | 'sparkles' | 'just_say_no' | 'check' | 'info' | 'trophy' | 'trash';
  /** Whoever the entry starts with, so the name can stand out. */
  actor: string | null;
  timestamp: number;
  automatedForPlayerId?: string;
}

export interface LogTurn {
  id: string;
  /** Counted from the start of the log, so a label doesn't change as the game goes on. */
  number: number;
  playerName: string | null;
  entries: LogEntry[];
  /** Whether this is the turn still being played. */
  isCurrent: boolean;
}

function describe(type: string): Pick<LogEntry, 'tone' | 'filter' | 'icon'> {
  switch (type) {
    case 'turn_passed': return { tone: 'turn', filter: 'turn', icon: 'check' };
    case 'draw': return { tone: 'turn', filter: 'turn', icon: 'draw' };
    case 'bank': case 'pay': case 'payment': return { tone: 'money', filter: 'money', icon: 'dollar' };
    case 'property': case 'wild_move': return { tone: 'property', filter: 'property', icon: 'stack' };
    case 'counter': return { tone: 'action', filter: 'action', icon: 'just_say_no' };
    case 'action': case 'rent_target': return { tone: 'action', filter: 'action', icon: 'sparkles' };
    case 'discard': return { tone: 'turn', filter: 'turn', icon: 'trash' };
    case 'game_over': return { tone: 'neutral', filter: 'turn', icon: 'trophy' };
    default: return { tone: 'neutral', filter: 'action', icon: 'info' };
  }
}

function actorOf(message: string, names: string[]): string | null {
  // Longest first, so "Bot 10" isn't read as "Bot 1".
  return [...names].sort((left, right) => right.length - left.length).find((name) => message.startsWith(`${name} `)) ?? null;
}

const CHAIN_RESOLVED = 'Action resolved after counter chain.';
const PLAYED_JUST_SAY_NO = ' played Just Say No.';

/**
 * The line to show for each event, or null to hide it. Only the wording changes; the
 * engine's messages stay as they are, because recorded traces and replays use them.
 * Mirrors `displayMessages` in GameLogModel.swift.
 */
function displayMessages(events: GameEvent[], playerNames: string[], variant: GameVariant): (string | null)[] {
  let justSayNoPlayed = false;
  return events.map((event, index) => {
    const { message } = event;
    if (event.type === 'counter') {
      if (message.endsWith(PLAYED_JUST_SAY_NO)) {
        justSayNoPlayed = true;
        return message;
      }
      // Every target gets a counter window, so most chains end with nobody saying no.
      const shown = message !== CHAIN_RESOLVED || justSayNoPlayed;
      if (message === CHAIN_RESOLVED || message.startsWith('Action canceled')) justSayNoPlayed = false;
      return shown ? message : null;
    }
    const actor = actorOf(message, playerNames);
    if (!actor) return message;
    const rest = message.slice(actor.length);
    if (event.type === 'pay') {
      const nothing = /^ paid (.+?) \$0 \((.*)\)\.$/.exec(rest);
      if (nothing && (event.paymentAssetCount ?? 0) > 0) {
        const count = event.paymentAssetCount!;
        return `${actor} handed over ${count} card${count === 1 ? '' : 's'} worth $0 to ${nothing[1]} (${nothing[2]}).`;
      }
      if (nothing) return `${actor} had nothing to pay ${nothing[1]} (${nothing[2]}).`;
      const cards = paidCards(event, variant);
      if (cards) return `${message.slice(0, -1)}: ${cards}.`;
    }
    if (event.type === 'debt_card_resolved' && rest === ' resolved a received debt card.') {
      const previous = events[index - 1];
      const payer = previous?.type === 'debt_repaid' ? actorOf(previous.message, playerNames) : null;
      const prefix = payer ? `${payer} repaid ${actor} with ` : null;
      if (prefix && previous.message.startsWith(prefix) && previous.message.endsWith('.')) {
        return `${actor} kept the ${previous.message.slice(prefix.length, -1)}.`;
      }
    }
    return message;
  });
}

/** "Brown property + $4": each property by name, everything else by what it was worth. Null without any. */
function paidCards(event: GameEvent, variant: GameVariant): string | null {
  const cards = (event.paymentCardIds ?? []).map((cardId) => getCardDefinition(cardId, variant));
  const properties = cards.flatMap((card) => (card.kind === 'property' ? [`${formatPropertyColor(card.color!)} property`] : card.kind === 'wild' ? [card.name] : []));
  if (properties.length === 0) return null;
  const rest = cards.filter((card) => card.kind !== 'property' && card.kind !== 'wild')
    .reduce((sum, card) => sum + (card.moneyValue ?? card.value), 0);
  return `${properties.join(', ')}${rest > 0 ? ` + $${rest}` : ''}`;
}

export interface LogWording {
  variant?: GameVariant;
  /** The name to show as "You", from `youName`. */
  you?: string | null;
}

/** The events worth showing, each carrying the line to show for it. */
export function shownEvents(events: GameEvent[], playerNames: string[], variant: GameVariant = 'classic'): GameEvent[] {
  const messages = displayMessages(events, playerNames, variant);
  return events.flatMap((event, index) => {
    const message = messages[index];
    return message === null ? [] : [{ ...event, message }];
  });
}

/** The newest event worth showing, with its line in the log's words. */
export function latestShown(events: GameEvent[], playerNames: string[], { variant = 'classic', you }: LogWording = {}): { event: GameEvent; text: string } | null {
  const event = shownEvents(events, playerNames, variant).at(-1);
  return event ? { event, text: sayAs(event.message, you) } : null;
}

/** The newest line worth showing under the status, in the log's words. */
export function latestLine(events: GameEvent[], playerNames: string[], wording: LogWording = {}): string | null {
  return latestShown(events, playerNames, wording)?.text ?? null;
}

/** The game's events by turn, newest turn first and newest entry first within it. */
export function buildLogTurns(events: GameEvent[], playerNames: string[], finished = false, { variant = 'classic', you }: LogWording = {}): LogTurn[] {
  const turns: LogTurn[] = [];
  let current: LogTurn | null = null;
  const messages = displayMessages(events, playerNames, variant);
  events.forEach((event, index) => {
    const message = messages[index];
    if (message === null) return;
    if (!current) {
      current = { id: `turn-${turns.length + 1}`, number: turns.length + 1, playerName: null, entries: [], isCurrent: false };
      turns.push(current);
    }
    const engineActor = actorOf(message, playerNames);
    const actor = engineActor && engineActor === you ? 'You' : engineActor;
    current.playerName ??= actor;
    current.entries.push({
      id: `${index}`,
      message: phrase(message, you),
      actor,
      timestamp: event.timestamp,
      ...(event.automatedForPlayerId ? { automatedForPlayerId: event.automatedForPlayerId } : {}),
      ...describe(event.type),
    });
    if (event.type === 'turn_passed') current = null;
  });
  const reversed = turns.reverse().map((turn) => ({ ...turn, entries: [...turn.entries].reverse() }));
  if (reversed[0] && current && !finished) reversed[0].isCurrent = true;
  return reversed;
}

export function filterLogTurns(turns: LogTurn[], filter: LogFilter): LogTurn[] {
  if (filter === 'all') return turns;
  return turns
    .map((turn) => ({ ...turn, entries: turn.entries.filter((entry) => entry.filter === filter) }))
    .filter((turn) => turn.entries.length > 0);
}
