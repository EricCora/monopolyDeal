import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// ESLint covers only the TypeScript sources, and nothing imports watcher.mjs or run.mjs in a test,
// so a syntax error there would reach master unseen (it happened once: a backtick in a prompt string).
const root = join(import.meta.dirname, '../..');
const scripts = ['scripts', 'scripts/feedback', 'scripts/verify']
  .flatMap((dir) => readdirSync(join(root, dir)).filter((f) => f.endsWith('.mjs')).map((f) => join(dir, f)));

describe('scripts parse', () => {
  it.each(scripts)('%s', (file) => {
    expect(() => execFileSync(process.execPath, ['--check', join(root, file)], { stdio: 'pipe' })).not.toThrow();
  });
});
