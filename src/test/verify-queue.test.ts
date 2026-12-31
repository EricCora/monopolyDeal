// Private fake lock module: no real lock, archive, simulator, process signals or Xcode.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function run(mode: string, result: object = { ok: true }) {
  const dir = mkdtempSync(join(tmpdir(), 'md-observe-'));
  try {
    const env = { ...process.env, AR_LOCK_MODULE: join(dir, 'lock.mjs'), MODE: mode } as NodeJS.ProcessEnv;
    delete env.AR_WHERE; delete env.MD_HEAVY_HELD; delete env.AR_HELD;
    writeFileSync(env.AR_LOCK_MODULE!, `
      const { MODE } = process.env;
      let attempts = 0;
      export function tryAcquire() {
        if (MODE === 'busy' || MODE === 'timeout' || (MODE === 'wait' && !attempts++)) return {ok:false, why:'private detail'};
        return {ok:true, beat(){}, release(){log('released')}};
      }
      ${mode === 'legacy' ? '' : `
      export async function observeHeavy(meta) {
        if (MODE === 'reject') throw Error('telemetry offline');
        log(meta);
        return {
          waiting: r => log('waiting', r), blocked: r => log('blocked', r),
          running(){ if (MODE === 'broken') throw Error('bad write'); log('running'); },
          finish(...args){ if (MODE === 'broken') return Promise.reject(Error('bad write')); log('finish', ...args); },
        };
      }`}
    `);
    const child = `
      import { verifierObserver, takeHeavyLock, tryHeavyLockNow } from './scripts/verify/ios.mjs';
      const trace = [];
      globalThis.log = (...args) => trace.push(args);
      globalThis.setTimeout = cb => queueMicrotask(cb); // no real ten-second polling delay
      const observer = verifierObserver(), meta = {task:'verify:only', detail:'do not send', ...(process.env.MODE === 'named' && {label:'Full test on iPad, part 12 of 16', project:'monopolyDeal'})};
      const lock = ['busy','instant'].includes(process.env.MODE)
        ? await tryHeavyLockNow(meta, {observer})
        : await takeHeavyLock(meta, {observer, log:()=>{}, waitMinutes: process.env.MODE === 'timeout' ? -1 : 60});
      if (typeof lock === 'function') { log('job'); lock(); }
      else log('skipped');
      if (process.env.MODE === 'empty') observer.ui({}, ['test']);
      if (process.env.MODE === 'partial') observer.ui({ test:{result:'Passed'} }, ['test','another']);
      observer.finish(${JSON.stringify(result)});
      observer.finish({ok:true}); // stale cleanup cannot change a terminal outcome
      console.log(JSON.stringify(trace));
    `;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', child], {
      cwd: join(import.meta.dirname, '../..'), env, encoding: 'utf8', timeout: 5000,
    });
    expect(r.status, r.stderr).toBe(0);
    return JSON.parse(r.stdout);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

describe('optional verifier compute queue', () => {
  const task = [{ repo: 'monopolyDeal', task: 'verify:only' }];
  it('reports an actual wait, acquisition and the verdict after release, without leaking metadata', () => {
    expect(run('wait')).toEqual([task, ['waiting', 'heavy'], ['running'], ['job'], ['released'], ['finish', 'passed', 'receipt']]);
  });
  it('passes on the name a job was given, so its record can be read later', () => {
    expect(run('named')[0]).toEqual([{ repo: 'monopolyDeal', task: 'verify:only', label: 'Full test on iPad, part 12 of 16', project: 'monopolyDeal' }]);
  });
  it('does not turn failure, missing evidence, or unavailability into a pass', () => {
    expect(run('instant', { ok: false }).at(-1)).toEqual(['finish', 'failed', 'receipt']);
    expect(run('instant', { ok: false, infra: true }).at(-1)).toEqual(['finish', 'unknown', 'observed']);
    expect(run('instant', {}).at(-1)).toEqual(['finish', 'unknown', 'observed']);
  });
  it.each(['empty', 'partial'])('does not report a pass for an %s UI receipt', mode => {
    expect(run(mode)).toContainEqual(['finish', 'unknown', 'observed']);
  });
  it.each(['timeout', 'busy'])('records %s as deferred and never executes the job', mode => {
    expect(run(mode)).toEqual([task, ...(mode === 'timeout' ? [['waiting', 'heavy']] : []), ['blocked', 'heavy'], ['finish', 'deferred', 'observed'], ['skipped']]);
  });
  it.each(['legacy', 'reject', 'broken'])('keeps the lock and result path intact when the observer is %s', mode => {
    expect(run(mode)).toEqual([...(mode === 'broken' ? [task] : []), ['job'], ['released']]);
  });
});
