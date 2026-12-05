import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// `ar lock heavy -- npm run verify` (how AgentRunner's skill tells sessions to wrap heavy work) used to make
// takeHeavyLock wait on its own parent's lock for an hour and then refuse to run. Under an ancestor that holds the
// lock it takes the lock over instead. Needs AgentRunner's lock module, so it runs on the Mac only.
const root = join(import.meta.dirname, '../..');
const lockModule = process.env.AR_LOCK_MODULE ?? join(homedir(), 'Library/Application Support/AgentRunner/bin/lock.mjs');
const usable = existsSync(lockModule);

describe('heavy lock', () => {
  it.skipIf(!usable)('runs at once under a parent that holds the heavy lock', () => {
    const dir = mkdtempSync(join(tmpdir(), 'md-heavy-'));
    try {
      const child = `import('${join(root, 'scripts/verify/ios.mjs')}').then(async (m) => { const r = await m.takeHeavyLock({ task: 'test' }, { log: () => {}, waitMinutes: 0.05 }); console.log(r ? 'RAN' : 'REFUSED'); r?.(); });`;
      const parent = `import('${lockModule}').then((m) => { const g = m.tryAcquire('heavy', { task: 'parent' }); if (!g.ok) { console.log('PARENT-NO-LOCK'); return; }
        const r = require('node:child_process').spawnSync(process.execPath, ['--input-type=module', '-e', ${JSON.stringify(child)}], { encoding: 'utf8', env: process.env });
        process.stdout.write(r.stdout); g.release(); });`;
      const env: NodeJS.ProcessEnv = { ...process.env, AR_LOCK_DIR: join(dir, 'locks'), AR_LOCK_MODULE: lockModule };
      delete env.AR_WHERE; delete env.MD_HEAVY_HELD;
      const r = spawnSync(process.execPath, ['-e', parent], { encoding: 'utf8', env, timeout: 60_000 });
      expect(r.stdout.trim()).toBe('RAN');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 70_000);
});
