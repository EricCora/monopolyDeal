import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';

it('ships the current local TypeScript evaluator in the native review package', () => {
  const message = execFileSync(process.execPath, ['scripts/build_game_review.mjs', '--check'], {
    encoding: 'utf8', timeout: 15000,
  });
  expect(message).toContain('Game Review bundle verified');
}, 20000);
