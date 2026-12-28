/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const sheets = ['src/ui/theme/table.css', 'src/ui/theme/screens/setup.css', 'src/ui/theme/menuTargets.css'];

/** The size a selector ends up with: the last rule naming it wins, as these sheets load in this order. */
function lastSize(selector: string, property: 'min-height' | 'min-width' | 'width' | 'height'): number {
  let value = 0;
  for (const path of sheets) {
    let css = '';
    try { css = read(path).replace(/\/\*[\s\S]*?\*\//g, ''); } catch { /* not written yet */ }
    for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!selectors.split(',').map((part) => part.trim()).includes(selector)) continue;
      const match = body.match(new RegExp(`(?:^|;|\\s)${property}:\\s*(\\d+)px`));
      if (match) value = Number(match[1]);
    }
  }
  return value;
}

describe('menu controls are at least 44px', () => {
  it.each([
    ['.turn-order-arrows button', 'min-width', 'min-height'],
    ['.turn-order-grip', 'width', 'height'],
    ['.coach-close', 'min-width', 'min-height'],
    ['.is-landscape .replay-bar .replay-buttons .icon-button', 'width', 'height'],
    ['.replay-bar .replay-buttons .icon-button', 'width', 'height'],
    ['.replay-bar .replay-buttons .replay-play', 'min-height', 'min-height'],
    ['.is-landscape .replay-bar .replay-buttons .replay-play', 'min-height', 'min-height'],
    ['.replay-bar .replay-hand select', 'min-height', 'min-height'],
    ['.icon-button[aria-label="Close game log"]', 'width', 'height'],
  ] as const)('%s', (selector, width, height) => {
    expect(lastSize(selector, width)).toBeGreaterThanOrEqual(44);
    expect(lastSize(selector, height)).toBeGreaterThanOrEqual(44);
  });

  it('opens the landscape coach hint beside the action bar, so its close button stays on screen', () => {
    // Above the bar there is no room on a short landscape screen: the header opened off the top.
    const css = read('src/ui/theme/menuTargets.css').replace(/\/\*[\s\S]*?\*\//g, '');
    const body = css.match(/\.is-landscape \.coach-bubble\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(body).toMatch(/(^|;|\s)top:\s*0;/);
    expect(body).toMatch(/(^|;|\s)bottom:\s*auto;/);
    expect(body).toMatch(/right:\s*calc\(100% \+ 8px\)/);
  });

  it('loads the sheet after the ones it raises', () => {
    const app = read('src/App.css');
    expect(app.indexOf("menuTargets.css")).toBeGreaterThan(app.indexOf("screens/setup.css"));
  });
});
