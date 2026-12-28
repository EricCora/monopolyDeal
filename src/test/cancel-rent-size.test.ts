/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const tableCss = readFileSync(resolve(process.cwd(), 'src/ui/theme/table.css'), 'utf8');

it('gives the rent Cancel a 44 px touch target', () => {
  const rule = /button\[aria-label='Cancel rent'\]\s*\{[^}]*min-height:\s*(\d+)px/.exec(tableCss);
  expect(Number(rule?.[1])).toBeGreaterThanOrEqual(44);
});
