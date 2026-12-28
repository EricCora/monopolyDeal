// A claim lives only while its verification is active. No job may break a lease by age.
// Each waiter reads the exact attempt it joined, even if a concurrent plan overwrites runs.json.
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

function birth(pid) {
  return spawnSync('ps', ['-p', String(pid), '-o', 'lstart='], {
    encoding: 'utf8', env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' }, timeout: 2000,
  }).stdout?.trim();
}

function alive(owner) {
  try { process.kill(owner.pid, 0); } catch (err) { return err.code !== 'ESRCH'; }
  const start = owner.start && birth(owner.pid);
  return !start || owner.start === start;
}

function reap(dir) {
  try {
    for (const file of readdirSync(dir)) {
      if (!/^[a-f0-9-]{36}\.json$/.test(file)) continue;
      const path = join(dir, file);
      if (Date.now() - statSync(path).mtimeMs > 86400_000) unlinkSync(path);
    }
  } catch { /* concurrent cleanup is harmless */ }
}

/** Leaves a result for anyone who joined this attempt, and for the queue page. A run nobody can join has no key. */
export function publishAttempt(state, attempt, key, summary) {
  const dir = join(state, 'verification-claims');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, attempt + '.json');
  writeFileSync(file + '.tmp', JSON.stringify({ key, summary }), { mode: 0o600 });
  renameSync(file + '.tmp', file);
}

/** What this run will do, in verification-plans/<pid>.json while it runs. Runs queue together, so each has its own. */
export function publishPlan(state, plan) {
  const dir = join(state, 'verification-plans');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (const file of readdirSync(dir)) {
    const pid = Number.parseInt(file, 10);
    try { process.kill(pid, 0); } catch (error) { if (error.code === 'ESRCH') rmSync(join(dir, file), { force: true }); }
  }
  const file = join(dir, `${process.pid}.json`);
  writeFileSync(file, JSON.stringify({ pid: process.pid, at: new Date().toISOString(), ...plan }), { mode: 0o600 });
  process.once('exit', () => rmSync(file, { force: true }));
}

export async function claimRun(state, identity, { defer, log }) {
  const key = createHash('sha256').update(JSON.stringify(identity)).digest('hex');
  const dir = join(state, 'verification-claims');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  reap(dir);
  const attempt = randomUUID();
  const owner = JSON.stringify({ pid: process.pid, attempt, start: birth(process.pid) });
  let path = join(dir, key);
  for (;;) {
    try {
      symlinkSync(owner, path);
      process.once('exit', () => {
        try { if (readlinkSync(path) === owner) unlinkSync(path); } catch { /* successor can recover */ }
      });
      return { attempt, publish: (summary) => publishAttempt(state, attempt, key, summary) };
    } catch (error) { if (error.code !== 'EEXIST') throw error; }
    let other;
    try { other = JSON.parse(readlinkSync(path)); }
    catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    if (!Number.isSafeInteger(other?.pid) || other.pid < 1 || !/^[a-f0-9-]{36}$/.test(other.attempt))
      throw Error('Unreadable verification claim');
    if (alive(other)) {
      if (defer) return { joined: { ok: false, deferred: 'heavy_lock_busy', reason: 'identical verification is still running' } };
      log('The same checks are already running for this code. Waiting for that result.');
      while (alive(other)) await pause(1000);
      try {
        const record = JSON.parse(readFileSync(join(dir, other.attempt + '.json'), 'utf8'));
        if (record.key === key && typeof record.summary?.ok === 'boolean') return { joined: record.summary };
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    // Never remove another process's claim. All survivors contend for the same successor.
    try { if (readlinkSync(path) !== JSON.stringify(other)) continue; }
    catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    path = join(dir, key + '-' + other.attempt);
  }
}
