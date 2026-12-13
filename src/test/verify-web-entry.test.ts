import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
// @ts-expect-error plain JS verifier
import { plan } from '../../scripts/verify/select.mjs';

it('checks all configured HTML entry points with the web build and keeps unknown paths conservative', () => {
  const config = readFileSync('vite.config.ts', 'utf8');
  const entries = [...config.matchAll(/['"]([^'"]+\.html)['"]/g)].map(match => match[1]);
  expect(entries).toContain('final-play.html');
  const select = (file: string) => plan({ changes: [{ file, lines: [1] }], appSources: {}, uiTestFiles: {} });
  for (const name of entries) {
    expect(select(name), name).toMatchObject({ tier: 'quality', preflight: 'quality', ui: null });
  }
  expect(select('unrecognized.html').tier).toBe('full');
});
