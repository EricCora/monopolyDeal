/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (file: string) => readFileSync(resolve(process.cwd(), file), 'utf8');

describe('landscape table badge', () => {
  it('sits below the header, so the timer and plays left stay readable', () => {
    expect(read('src/ui/theme/exchange.css')).toMatch(
      /\.is-landscape[^{]*\.card-feedback-cue\[data-card-feedback="complete"\]\s*{[^}]*top:\s*calc\(var\(--safe-top\) \+ 5[4-9]px\)/,
    );
  });
});

describe('small table controls', () => {
  const css = read('src/ui/theme/table.css');
  const last = (selector: string, property: string) => {
    const blocks = [...css.matchAll(new RegExp(`(?:^|\\n)${selector.replace('.', '\\.')}\\s*{([^}]*)}`, 'g'))];
    const values = blocks.flatMap(([, body]) => [...body.matchAll(new RegExp(`(?:^|;|\\n)\\s*${property}:\\s*(\\d+)px`, 'g'))].map(([, value]) => Number(value)));
    return values.at(-1);
  };

  it('gives the sheet close button and game menu rows 44 pixels', () => {
    expect(last('.sheet-close', 'width')).toBeGreaterThanOrEqual(44);
    expect(last('.sheet-close', 'height')).toBeGreaterThanOrEqual(44);
    expect(last('.table-menu button', 'min-height')).toBeGreaterThanOrEqual(44);
  });
});
