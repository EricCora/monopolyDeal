import { getCardDefinition, type PropertyColor } from '../cards/catalog';
import { applyAction, createGame, getLegalActions, getNextPrompt, getSetCompletionCount, type Action, type GameState } from '../engine';
import data from '../../apps/ios/DealKit/Sources/DealSchool/lessons.json';

// One-goal practice boards. Mirrors SchoolLesson.swift.

interface Lesson {
  id: string;
  variant?: 'no_mercy';
  debt?: boolean;
  title: string;
  instruction: string;
  hand: string[];
  table: Partial<Record<PropertyColor, string[]>>;
  rivalTable?: Partial<Record<PropertyColor, string[]>>;
  rivalBank?: string[];
  sets?: number;
  bank?: number;
  success: string;
  missed: string;
}

export const schoolLessons = data as Lesson[];

export function openSchoolLesson(lesson: Lesson): GameState {
  const board = createGame({ seed: 1, variant: lesson.variant, players: [{ id: 'rival', name: 'Rival' }, { id: 'you', name: 'You' }] });
  const allCards = [...board.drawPile, ...board.players.flatMap((player) => player.hand)];
  const [rival, you] = board.players;
  const used = [...lesson.hand, ...(lesson.rivalBank ?? [])];
  rival.hand = [];
  rival.bank = [...(lesson.rivalBank ?? [])];
  you.hand = [...lesson.hand];
  you.bank = [];
  for (const [player, lanes] of [[rival, lesson.rivalTable ?? {}], [you, lesson.table]] as const) {
    for (const [color, cards] of Object.entries(lanes) as Array<[PropertyColor, string[]]>) {
      player.properties[color] = cards.map((cardId) => ({ cardId, assignedColor: color }));
      used.push(...cards);
    }
  }
  board.drawPile = allCards.filter((id) => !used.includes(id)).sort();
  board.currentPlayerIndex = 1;
  board.turn.phase = 'action';
  return { ...board, createdAt: 0, updatedAt: 0 };
}

export function playSchoolLesson(lesson: Lesson, game: GameState, action: Action) {
  if (action.playerId !== 'you') return null;
  const result = applyAction(game, action);
  if (result.error) return { error: result.error.message } as const;
  let next = result.state;
  // The rival takes every play without a counter.
  for (let step = 0; step < 8 && !next.winnerId && next.pending; step += 1) {
    const player = getNextPrompt(next).playerId;
    if (player === 'you') return { game: next, finished: false } as const;
    const moves = getLegalActions(next, player).map(({ action: move }) => move);
    const move = moves.find((candidate) => candidate.type === 'counter_response' && !candidate.useJustSayNo) ?? moves[0];
    if (!move) break;
    const reply = applyAction(next, move);
    if (reply.error) return { error: reply.error.message } as const;
    next = reply.state;
  }
  const you = next.players[1];
  const collected = you.bank.reduce((total, id) => total + getCardDefinition(id, next.variant).value, 0);
  const succeeded = (!lesson.debt || Boolean(next.players[0].debts?.length)) && getSetCompletionCount(you, next.variant) >= (lesson.sets ?? 0) && collected >= (lesson.bank ?? 0);
  return { game: next, finished: true, succeeded, why: succeeded ? lesson.success : lesson.missed } as const;
}
