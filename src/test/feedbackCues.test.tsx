import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useFeedback, VIBRATION } from '../app/useFeedback';

afterEach(() => { Reflect.deleteProperty(navigator, 'vibrate'); });

it('gives your turn, undo and a loss cues of their own, and keeps bot moves silent to the touch', () => {
  const vibrate = vi.fn();
  Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate });
  const { result } = renderHook(() => useFeedback({ soundEnabled: false, hapticsEnabled: true }));
  for (const tone of ['turn', 'undo', 'loss', 'bot'] as const) result.current.emitFeedback(tone);
  const patterns = vibrate.mock.calls.map(([pattern]) => JSON.stringify(pattern));
  expect(new Set(patterns).size).toBe(4);
  expect(VIBRATION.bot).toBe(0);
});

it('plays nothing at all with haptics and sound switched off', () => {
  const vibrate = vi.fn();
  Object.defineProperty(navigator, 'vibrate', { configurable: true, value: vibrate });
  const { result } = renderHook(() => useFeedback({ soundEnabled: false, hapticsEnabled: false }));
  result.current.emitFeedback('loss');
  expect(vibrate).not.toHaveBeenCalled();
});
