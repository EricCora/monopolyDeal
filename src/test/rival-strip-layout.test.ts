/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const tableCss = readFileSync(resolve(process.cwd(), 'src/ui/theme/table.css'), 'utf8');

it('keeps the first rival set reachable when the strip is wider than a phone', () => {
  const strip = tableCss.match(/\.rival-strip\s*{[^}]*}/)?.[0] ?? '';
  expect(strip).toMatch(/overflow-x:\s*auto;/);
  // Plain centering pushes an overflowing row off the start edge, where it can't be scrolled to.
  expect(strip).toMatch(/justify-content:\s*(safe center|flex-start);/);
});
