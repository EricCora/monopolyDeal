// Verification must never shut down a simulator another session is using (two races found 2026-12-08):
// 1. shutdownOtherSimulators shut down every other booted simulator on the Mac, whoever booted it.
// 2. finishSimulator left a detached timer that shut the device down later, even if another session
//    had started using it by then. Idle simulators are now AgentRunner's reaper's job: verify takes a keep lease.
// These run against a fake simctl and a fake `ar`, so the Mac's real simulators are never touched.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const IPHONE = '11111111-1111-4111-8111-111111111111';
const IPAD = '22222222-2222-4222-8222-222222222222';
const OTHERS = '33333333-3333-4333-8333-333333333333';

let dir = '';
const sims = () => JSON.parse(readFileSync(join(dir, 'sims.json'), 'utf8'));
const shutdowns = () => (existsSync(join(dir, 'shutdowns.log')) ? readFileSync(join(dir, 'shutdowns.log'), 'utf8').split('\n').filter(Boolean) : []);
const arCalls = () => (existsSync(join(dir, 'ar.log')) ? readFileSync(join(dir, 'ar.log'), 'utf8').split('\n').filter(Boolean) : []);
const setBooted = (booted: Record<string, string>) => {
  const all: Record<string, { name: string; state: string }> = { [IPHONE]: { name: 'iPhone 18 Pro Max', state: 'Shutdown' }, [IPAD]: { name: 'iPad Pro 13-inch (M5)', state: 'Shutdown' }, [OTHERS]: { name: 'iPhone 17', state: 'Shutdown' } };
  for (const [udid, state] of Object.entries(booted)) all[udid].state = state;
  writeFileSync(join(dir, 'sims.json'), JSON.stringify(all));
};
const load = async () => {
  vi.resetModules();
  // @ts-expect-error plain JS module without types
  return import('../../scripts/verify/ios.mjs');
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'md-sims-'));
  mkdirSync(join(dir, 'state'));
  mkdirSync(join(dir, 'leases'));
  // A fake simctl: devices live in sims.json; every shutdown is logged.
  writeFileSync(join(dir, 'simctl'), `#!/usr/bin/env node
const fs = require('fs'), p = ${JSON.stringify(join(dir, 'sims.json'))};
const all = JSON.parse(fs.readFileSync(p, 'utf8')), [cmd, ...a] = process.argv.slice(2);
const list = (only) => ({ devices: { 'com.apple.CoreSimulator.SimRuntime.iOS-27-0': Object.entries(all).filter(([, d]) => !only || d.state === 'Booted').map(([udid, d]) => ({ udid, ...d })) } });
if (cmd === 'list') console.log(JSON.stringify(list(a.includes('booted'))));
else if (cmd === 'bootstatus') { all[a[0]].state = 'Booted'; fs.writeFileSync(p, JSON.stringify(all)); }
else if (cmd === 'shutdown') { all[a[0]].state = 'Shutdown'; fs.writeFileSync(p, JSON.stringify(all)); fs.appendFileSync(${JSON.stringify(join(dir, 'shutdowns.log'))}, a[0] + '\\n'); }
`);
  chmodSync(join(dir, 'simctl'), 0o755);
  // A fake AgentRunner CLI: logs each call.
  writeFileSync(join(dir, 'ar.mjs'), `require('fs').appendFileSync(${JSON.stringify(join(dir, 'ar.log'))}, process.argv.slice(2).join(' ') + '\\n');`.replace('require', "(await import('node:module')).createRequire(import.meta.url)"));
  vi.stubEnv('MD_SIMCTL', join(dir, 'simctl'));
  vi.stubEnv('MD_AR_CLI', join(dir, 'ar.mjs'));
  vi.stubEnv('MD_VERIFY_STATE', join(dir, 'state'));
  vi.stubEnv('AR_SIM_LEASE_DIR', join(dir, 'leases'));
  vi.stubEnv('MD_SIM_KEEP_MINUTES', '10');
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe('race 1: shutting down "other" simulators', () => {
  it('leaves a simulator another session booted', async () => {
    setBooted({ [OTHERS]: 'Booted' });
    const ios = await load();
    ios.bootSimulator(IPHONE);
    expect(ios.shutdownOtherSimulators(IPHONE)).toEqual([]);
    expect(sims()[OTHERS].state).toBe('Booted');
    expect(shutdowns()).toEqual([]);
  });

  it('leaves a device it uses but did not boot, at the end of a run', async () => {
    setBooted({ [IPAD]: 'Booted' });
    const ios = await load();
    ios.bootSimulator(IPAD);
    ios.shutdownSimulator(IPAD);
    expect(sims()[IPAD].state).toBe('Booted');
  });

  it('still shuts down a simulator an earlier verify run booted and kept, so two never fill the 8 GB Mac', async () => {
    setBooted({});
    const first = await load();
    first.bootSimulator(IPHONE);
    first.finishSimulator(IPHONE, { hasContinuation: true });
    const next = await load();
    next.bootSimulator(IPAD);
    expect(next.shutdownOtherSimulators(IPAD)).toEqual(['iPhone 18 Pro Max']);
    expect(sims()[IPHONE].state).toBe('Shutdown');
    expect(arCalls()).toContain(`sims release ${IPHONE} monopolydeal-verify`);
  });

  it('leaves its own simulator when another session holds a keep lease on it', async () => {
    setBooted({});
    const first = await load();
    first.bootSimulator(IPHONE);
    first.finishSimulator(IPHONE, { hasContinuation: true });
    writeFileSync(join(dir, 'leases', 'other.json'), JSON.stringify({ udid: IPHONE, until: new Date(Date.now() + 600_000).toISOString(), owner: 'claude-panel' }));
    const next = await load();
    next.bootSimulator(IPAD);
    expect(next.shutdownOtherSimulators(IPAD)).toEqual([]);
    expect(sims()[IPHONE].state).toBe('Booted');
  });
});

describe('race 2: the detached shutdown timer', () => {
  it('takes an AgentRunner keep lease instead of a timer, and never shuts the device down later itself', async () => {
    vi.stubEnv('MD_SIM_KEEP_MINUTES', '0.02'); // 1.2 s, so a leftover timer would fire during the test
    setBooted({});
    const ios = await load();
    ios.bootSimulator(IPHONE);
    ios.finishSimulator(IPHONE, { hasContinuation: true });
    expect(arCalls()).toContain(`sims keep ${IPHONE} 0.02 monopolydeal-verify`);
    await new Promise((r) => setTimeout(r, 2500));
    expect(sims()[IPHONE].state).toBe('Booted');
    expect(shutdowns()).toEqual([]);
  });

  it('shuts down one-off work without taking a lease even with a nonzero keep duration', async () => {
    setBooted({});
    const ios = await load();
    ios.bootSimulator(IPHONE);
    ios.finishSimulator(IPHONE);
    expect(shutdowns()).toEqual([IPHONE]);
    expect(arCalls()).toEqual([]);
  });

  it('keeps warm only when the next scheduled chunk uses the same simulator', async () => {
    const ios = await load();
    const phone = { kind: 'ui', device: 'iPhone' };
    expect(ios.hasSameDeviceContinuation(phone, { ...phone })).toBe(true);
    expect(ios.hasSameDeviceContinuation(phone, undefined)).toBe(false);
    expect(ios.hasSameDeviceContinuation(phone, { kind: 'ui', device: 'iPad' })).toBe(false);
    expect(ios.hasSameDeviceContinuation(phone, { kind: 'dealkit' })).toBe(false);
  });

  it('MD_SIM_KEEP_MINUTES=0 still shuts its own simulator down at once', async () => {
    vi.stubEnv('MD_SIM_KEEP_MINUTES', '0');
    setBooted({});
    const ios = await load();
    ios.bootSimulator(IPHONE);
    ios.finishSimulator(IPHONE, { hasContinuation: true });
    expect(sims()[IPHONE].state).toBe('Shutdown');
  });

  it('MD_SIM_KEEP_MINUTES=0 leaves a device another session booted', async () => {
    vi.stubEnv('MD_SIM_KEEP_MINUTES', '0');
    setBooted({ [IPHONE]: 'Booted' });
    const ios = await load();
    ios.bootSimulator(IPHONE);
    ios.finishSimulator(IPHONE, { hasContinuation: true });
    expect(sims()[IPHONE].state).toBe('Booted');
  });

  it('without AgentRunner there is no reaper, so it shuts its own simulator down at once', async () => {
    vi.stubEnv('MD_AR_CLI', join(dir, 'missing.mjs'));
    setBooted({});
    const ios = await load();
    ios.bootSimulator(IPHONE);
    ios.finishSimulator(IPHONE, { hasContinuation: true });
    expect(sims()[IPHONE].state).toBe('Shutdown');
  });
});

describe('simulators AgentRunner made for this run', () => {
  it('uses those, not the ones that belong to whoever owns the Mac', async () => {
    setBooted({});
    writeFileSync(join(dir, 'sims.json'), JSON.stringify({ ...sims(), [OTHERS]: { name: 'AgentRunner 0123 iPhone 18 Pro Max', state: 'Shutdown' } }));
    vi.stubEnv('AGENTRUNNER_SIMULATORS', JSON.stringify({ 'iPhone 18 Pro Max': OTHERS }));
    const ios = await load();
    expect(ios.simulatorId('iPhone 18 Pro Max').udid).toBe(OTHERS);
    expect(() => ios.simulatorId('iPad Pro 13-inch (M5)')).toThrow(/iPad Pro 13-inch/);
  });
});
