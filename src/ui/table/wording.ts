import type { PostGameSummary } from '../../stats/postGame';

// Changes what is shown, never what is saved: replays parse the engine's messages. Mirrors Wording.swift.

export const cardCount = (count: number) => `${count} ${count === 1 ? 'card' : 'cards'}`;

const CHAIN_RESOLVED = 'Action resolved after counter chain.';

type Seat = { name: string; controller?: 'human' | 'bot' };

/** The one human's name, if nobody picked it: "You", or a numbered seat. Null when the name should stay. */
export function youName(players: Seat[]): string | null {
  const humans = players.filter((player) => player.controller !== 'bot');
  const name = humans.length === 1 ? humans[0].name : null;
  return name !== null && /^(You|Player \d+)$/.test(name) ? name : null;
}

export function sayAs(message: string, you: string | null | undefined): string {
  return phrase(message.replace(/_/g, ' '), you);
}

/** `sayAs` for the log, which leaves color ids to whoever draws the line. */
export function phrase(message: string, you: string | null | undefined): string {
  const text = message
    .replace(CHAIN_RESOLVED, 'Just Say No was overruled. The action went through.')
    .replace(/\b1 cards\b/g, '1 card');
  if (!you) return text;
  // Names here are "You" or "Player N", so nothing needs escaping.
  return text.replace(new RegExp(`\\b${you}\\b('s)?( wins| gets)?`, 'g'), (_match: string, owns: string | undefined, verb: string | undefined, at: number) => {
    const opens = at === 0 || /[.:·] $/.test(text.slice(0, at));
    const word = owns ? 'your' : 'you';
    return `${opens ? `Y${word.slice(1)}` : word}${verb ? verb.slice(0, -1) : ''}`;
  });
}

/** The results screen's copy of a summary. Records and share data keep the seats' real names. */
export function personalize(summary: PostGameSummary, players: Seat[]): PostGameSummary {
  const you = youName(players);
  const say = (text: string) => sayAs(text, you);
  const name = (value: string) => (value === you ? 'You' : value);
  return {
    ...summary,
    winnerName: summary.winnerName === undefined ? undefined : name(summary.winnerName),
    finalSwing: say(summary.finalSwing),
    winningMove: say(summary.winningMove),
    momentumShift: say(summary.momentumShift),
    players: summary.players.map((player) => ({ ...player, name: name(player.name) })),
    recentEvents: summary.recentEvents
      // Every response window ends in this line, whether or not anyone said no.
      .filter((event) => event.message !== CHAIN_RESOLVED)
      .map((event) => ({ ...event, message: say(event.message) })),
  };
}
