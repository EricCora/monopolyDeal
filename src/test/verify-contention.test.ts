import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '../..');
const verifier = join(root, 'scripts/verify/run.mjs');

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'md-contend-'));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  const env = { ...process.env, PATH: bin + ':' + process.env.PATH, MD_VERIFY_STATE: join(dir, 'state'),
    AR_LOCK_MODULE: join(dir, 'locks.mjs'), MD_SIMCTL: join(bin, 'simctl'), CALLS: join(dir, 'calls') } as NodeJS.ProcessEnv;
  delete env.AR_WHERE;
  delete env.MD_HEAVY_HELD;
  for (const name of ['xcodebuild', 'swift', 'simctl']) writeFileSync(join(bin, name), '#!/bin/sh\necho stub\n', { mode: 0o755 });
  return { dir, env, bin, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

describe('simultaneous verification', () => {
  it('never grants a heavy lease on an error in the installed lock', () => {
    const { env, cleanup } = fixture();
    try {
      writeFileSync(env.AR_LOCK_MODULE!, "export function tryAcquire() { throw Error('cannot read lock') }");
      const child = `
        import {takeHeavyLock} from './scripts/verify/ios.mjs';
        try {
          const release = await takeHeavyLock({task:'verify:only'});
          if (release) { console.log('UNPROTECTED'); release(); } else console.log('BLOCKED');
        } catch { console.log('BLOCKED'); }
      `;
      const r = spawnSync(process.execPath, ['--input-type=module', '-e', child], { cwd: root, env, encoding: 'utf8' });
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).toContain('BLOCKED');
    } finally { cleanup(); }
  });

  it.each([0, 1])('joins identical clean checkouts including a quality exit of %i', async (exit) => {
    const { env, dir, bin, cleanup } = fixture();
    try {
      const a = join(dir, 'a'), b = join(dir, 'b');
      mkdirSync(a);
      const git = (...args: string[]) => {
        const g = spawnSync('git', ['-c', 'user.name=fixture', '-c', 'user.email=test@example.org', ...args], { cwd: a, env, encoding: 'utf8' });
        expect(g.status, g.stderr).toBe(0);
        return g.stdout.trim();
      };
      git('init', '-q', '-b', 'master');
      git('commit', '--allow-empty', '-qm', 'base');
      const base = git('rev-parse', 'HEAD');
      writeFileSync(join(a, 'README.md'), 'example');
      git('add', 'README.md');
      git('commit', '-qm', 'doc');
      git('clone', '-ql', a, b);
      writeFileSync(join(bin, 'npm'), `#!/bin/sh\necho quality >>"$CALLS"\nsleep 1\nexit ${exit}\n`, { mode: 0o755 });
      const invoke = (cwd: string) => new Promise<string>((resolve, reject) => {
        const child = spawn(process.execPath, [verifier, '--base', base], { cwd, env });
        let out = '';
        child.stdout.on('data', b => { out += b; });
        child.stderr.on('data', b => { out += b; });
        child.on('exit', status => status === exit ? resolve(out) : reject(Error(out)));
      });
      const results = await Promise.all([invoke(a), invoke(b)]);
      expect(results.every(out => out.includes('VERIFY_RESULT'))).toBe(true);
      // A failed quality run includes its existing one retry.
      expect(readFileSync(env.CALLS!, 'utf8').trim().split('\n')).toHaveLength(exit ? 2 : 1);
    } finally { cleanup(); }
  }, 20000);
});
