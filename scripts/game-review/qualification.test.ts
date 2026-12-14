import { describe, expect, it } from 'vitest';
import { qualify } from './qualification';

describe('release thresholds for conditional simulation forecasts', () => {
  const clear = { n: 225, minusFair: { brierInterval: [-0.04, -0.01], logInterval: [-0.2, -0.01] },
    model: { ece: 0.05, bins: [{ n: 30, predicted: 0.3, observed: 0.4 }, { n: 12, predicted: 0.9, observed: 0.3 }] } };
  it('requires both adjusted intervals below zero, not merely favorable point scores', () => {
    expect(qualify(clear, 250).tier).toBe('conditional');
    expect(qualify({ ...clear, minusFair: { ...clear.minusFair, logInterval: [-0.1, 0] } }, 250).tier).toBe('illustrative');
    expect(qualify({ ...clear, minusFair: { ...clear.minusFair, brierInterval: [0.01, 0.1] } }, 250).tier).toBe('withhold');
  });
  it('separates sparse and populated calibration bins and rejects insufficient coverage', () => {
    expect(qualify({ ...clear, model: { ...clear.model, ece: 0.09 } }, 250).tier).toBe('illustrative');
    expect(qualify({ ...clear, model: { ...clear.model, ece: 0.11 } }, 250).tier).toBe('withhold');
    expect(qualify({ ...clear, model: { ...clear.model, bins: [{ n: 30, predicted: 0.3, observed: 0.6 }] } }, 250).tier)
      .toBe('withhold');
    expect(qualify({ ...clear, n: 180 }, 180).tier).toBe('withhold');
    expect(qualify(clear, 251).tier).toBe('withhold');
    expect(qualify(null, 0).tier).toBe('withhold');
  });
});
