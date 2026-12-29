import { describe, expect, it } from 'vitest';
import { getLegalActions, type GameState } from '../engine';
import { openSchoolLesson, playSchoolLesson, schoolLessons } from '../school/schoolLesson';

describe('Table School lessons', () => {
  it.each(schoolLessons)('$id can be won and missed', (lesson) => {
    const outcomes = new Set<boolean>();
    const explore = (game: GameState, depth: number) => {
      if (depth > 2) return;
      for (const { action } of getLegalActions(game, 'you')) {
        const result = playSchoolLesson(lesson, game, action);
        if (!result || !('game' in result) || !result.game) continue;
        if (result.finished) outcomes.add(result.succeeded);
        else explore(result.game, depth + 1);
      }
    };
    explore(openSchoolLesson(lesson), 0);
    expect([...outcomes].sort()).toEqual([false, true]);
  });
});
