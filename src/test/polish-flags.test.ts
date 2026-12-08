import { describe, expect, it } from 'vitest';
import { parsePolishFlags, polishOptions } from '../ui/polishFlags';

describe('experience preview switches', () => {
  it('enables new features when no preference has been saved', () => {
    expect(Object.values(parsePolishFlags(null))).toEqual([true, true, true, true, true]);
    expect(parsePolishFlags('{oops')).toEqual(parsePolishFlags(null));
    expect(parsePolishFlags('null')).toEqual(parsePolishFlags(null));
  });

  it('keeps previews independently configurable', () => {
    for (const [flag] of polishOptions) {
      const loaded = parsePolishFlags(JSON.stringify({ [flag]: false }));
      for (const [other] of polishOptions) expect(loaded[other]).toBe(other !== flag);
    }
    expect(parsePolishFlags('{"rentFlow":"false"}').rentFlow).toBe(true);
  });
});
