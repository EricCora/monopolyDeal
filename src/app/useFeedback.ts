import { useCallback, useRef } from 'react';

export type FeedbackTone = 'tap' | 'success' | 'error' | 'turn' | 'win' | 'set' | 'steal' | 'undo' | 'loss' | 'bot' | 'block' | 'pay';

interface UseFeedbackOptions {
  soundEnabled: boolean;
  hapticsEnabled: boolean;
}

export const VIBRATION: Record<FeedbackTone, number | number[]> = {
  block: [28, 25, 9],
  pay: [9, 28, 9],
  tap: 8,
  success: 16,
  error: [18, 25, 18],
  turn: [12, 40, 12],
  win: [16, 30, 16, 30, 40],
  set: [14, 38, 23],
  steal: [22, 38, 14],
  undo: [6, 50, 6],
  loss: [35, 90, 55],
  // A bot's routine move is felt by nobody.
  bot: 0,
};

// Frequency in hertz and length in seconds for each note.
const NOTES: Record<FeedbackTone, Array<[number, number]>> = {
  block: [[340, 0.05], [190, 0.085]],
  pay: [[1050, 0.025], [1330, 0.045]],
  tap: [[880, 0.03]],
  success: [[520, 0.07]],
  error: [[220, 0.09]],
  turn: [[660, 0.07], [880, 0.09]],
  win: [[660, 0.08], [880, 0.08], [1175, 0.16]],
  set: [[660, 0.055], [990, 0.10]],
  steal: [[470, 0.065], [315, 0.12]],
  undo: [[520, 0.045], [390, 0.06]],
  loss: [[392, 0.14], [330, 0.14], [262, 0.26]],
  bot: [[520, 0.04]],
};

const VOLUME: Partial<Record<FeedbackTone, number>> = { tap: 0.025, bot: 0.015, undo: 0.035 };

export function useFeedback({ soundEnabled, hapticsEnabled }: UseFeedbackOptions) {
  const audioContextRef = useRef<AudioContext | null>(null);

  const emitFeedback = useCallback((tone: FeedbackTone) => {
    if (hapticsEnabled && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(VIBRATION[tone]);
    }
    if (!soundEnabled || typeof window === 'undefined') return;
    if (typeof window.AudioContext !== 'function') return;
    if (audioContextRef.current == null) {
      audioContextRef.current = new window.AudioContext();
    }
    const ctx = audioContextRef.current;
    let start = ctx.currentTime;
    NOTES[tone].forEach(([frequency, length]) => {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = tone === 'error' ? 'square' : 'triangle';
      oscillator.frequency.value = frequency;
      gain.gain.value = VOLUME[tone] ?? 0.05;
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start(start);
      oscillator.stop(start + length);
      start += length;
    });
  }, [hapticsEnabled, soundEnabled]);

  return { emitFeedback };
}
