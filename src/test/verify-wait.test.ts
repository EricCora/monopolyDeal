import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function run(mode: string) {
  const dir = mkdtempSync(join(tmpdir(), 'md-wait-'));
  try {
    const env: NodeJS.ProcessEnv = { ...process.env, AR_LOCK_MODULE: join(dir, 'lock.mjs'), MODE: mode };
    delete env.AR_WHERE;
    delete env.MD_HEAVY_HELD;
    writeFileSync(env.AR_LOCK_MODULE!, `
      let polls = 0;
      export function tryAcquire() {
        trace('poll');
        return ++polls < 3 ? { ok:false, state:'held', holder:{pid:99} } : {ok:true, beat(){}, release(){trace('released')}};
      }`);
    const code = `
      import {takeHeavyLock} from './scripts/verify/ios.mjs';
      const events = [];
      globalThis.trace = s => events.push(s);
      let clock = 0;
      Date.now = () => clock;
      globalThis.setTimeout = cb => { clock += 62*60000; queueMicrotask(cb); };
      const mode = process.env.MODE;
      const overflow = {
        resume() { return mode === 'resume' ? { state:'failed' } : null; },
        offer() { return mode === 'remote' ? { state:'passed' } : null; },
        local() { trace('local'); },
      };
      const r = await takeHeavyLock({task:'verify:only'}, { log(){}, overflow, ...(mode === 'bounded' ? {waitMinutes:1} : {}) });
      if (typeof r === 'function') r();
      else trace(r?.remote?.state ?? 'stopped');
      console.log(JSON.stringify(events));`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code],
      { cwd: join(import.meta.dirname, '../..'), env, encoding: 'utf8', timeout: 5000 });
    expect(r.status, r.stderr).toBe(0);
    return JSON.parse(r.stdout);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

describe('durable contention', () => {
  it('does not abandon a queue after an hour behind a live job', () => {
    expect(run('long')).toEqual(['poll', 'poll', 'poll', 'local', 'released']);
  });
  it('respects explicit time limits', () => expect(run('bounded')).toEqual(['poll','poll','stopped']));
  it('honors a previous result before competing for the Mac', () => expect(run('resume')).toEqual(['failed']));
  it('never starts work here after a hosted handoff', () => expect(run('remote')).toEqual(['poll','passed']));
});
