import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

it('joins concurrent clean ios:verify requests across independent checkouts, including a failed build', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ios-share-'));
  const root = join(import.meta.dirname, '../..');
  const a = join(dir, 'a'), b = join(dir, 'b'), bin = join(dir, 'bin');
  const env = { ...process.env, PATH: bin + ':' + process.env.PATH, HOME: dir, CALLS: join(dir, 'calls'),
    AR_LOCK_MODULE: join(dir, 'locks.mjs'), MD_VERIFY_STATE: join(dir, 'state'), MD_SIMCTL: join(bin, 'simctl') } as NodeJS.ProcessEnv;
  for (const name of ['AR_WHERE', 'AR_HELD', 'MD_HEAVY_HELD', 'GITHUB_ACTIONS', 'MD_IOS_RECEIPT', 'DEAL_VERIFY_PORT']) delete env[name];
  try {
    mkdirSync(bin);
    for (const name of ['swift', 'simctl', 'sw_vers']) writeFileSync(join(bin, name), '#!/bin/sh\necho stub\n', { mode: 0o755 });
    writeFileSync(join(bin, 'xcodebuild'), '#!/bin/sh\nif [ "$1" = "-version" ]; then echo stub; exit 0; fi\necho build >>"$CALLS"\nsleep 2\nexit 1\n', { mode: 0o755 });
    writeFileSync(env.AR_LOCK_MODULE!, 'export const tryAcquire = () => ({ok:true,beat(){},release(){}});');
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=fixture', '-c', 'user.email=test@example.org', ...args], { cwd: a, env });
    mkdirSync(join(a, 'scripts'), { recursive: true });
    copyFileSync(join(root, 'scripts/ios_verify.mjs'), join(a, 'scripts/ios_verify.mjs'));
    cpSync(join(root, 'scripts/verify'), join(a, 'scripts/verify'), { recursive: true });
    mkdirSync(join(a, 'apps/server/src'), { recursive: true });
    writeFileSync(join(a, 'apps/server/src/index.ts'), 'import * as http from "node:http";http.createServer((req,res)=>res.end("ok")).listen(Number(process.env.PORT));');
    writeFileSync(join(a, '.gitignore'), 'node_modules\n');
    writeFileSync(join(a, 'package.json'), '{"type":"module"}');
    git('init', '-qb', 'master');
    git('add', '.');
    git('commit', '-qm', 'fixture');
    git('clone', '-ql', a, b);
    const invoke = (cwd: string) => new Promise<string>((resolve, reject) => {
      symlinkSync(join(root, 'node_modules'), join(cwd, 'node_modules'), 'dir');
      mkdirSync(join(cwd, 'apps/ios'), { recursive: true });
      const child = spawn(process.execPath, ['scripts/ios_verify.mjs', '--only', 'Example/testCase', '--skip-ui'], { cwd, env });
      let out = '';
      child.stdout.on('data', data => { out += data; });
      child.stderr.on('data', data => { out += data; });
      child.on('exit', code => code === 1 ? resolve(out) : reject(Error(out)));
    });
    const outputs = await Promise.all([invoke(a), invoke(b)]);
    expect(readFileSync(env.CALLS!, 'utf8').trim().split('\n')).toHaveLength(1);
    expect(outputs.some(out => out.includes('already running'))).toBe(true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 25000);
