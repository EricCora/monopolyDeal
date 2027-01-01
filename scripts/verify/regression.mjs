#!/usr/bin/env node
/**
 * The full suite on master, a little at a time: `node scripts/verify/regression.mjs --repo <dir> --step`.
 *
 * Fixes ship after the checks their change needs (select.mjs). This catches what those didn't: each
 * time master's app code changes, the whole suite runs on it in the background, one chunk per call
 * (DealKit, then a few UI tests on one device), so the report watcher can take a new report between
 * any two chunks instead of waiting an hour behind it. Results go to master-results.json, where
 * `npm run verify` reads them to tell a change's failures from master's own.
 *
 * It yields: it never waits for the heavy lock (another session's check, an AgentRunner job), and it doesn't
 * start while a session has run `npm run verify` in the last 10 minutes; it says 'deferred' and the watcher
 * asks again later.
 *
 * Prints `REGRESSION {json}`: { state: 'idle'|'deferred'|'running'|'complete', sha, chunk, newFailures }.
 * newFailures lists tests that fail twice on this master and passed on the last complete run. They are saved
 * and printed again on every call until `--filed <sha>` says their report is safely in the inbox.
 *
 * An interrupted chunk isn't marked done, so the next call runs it again.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { git, readSources } from './changes.mjs';
import { buildForTesting, cacheFor, claimSimulators, environmentFingerprint, finishSimulator, flakyRecord, hasSameDeviceContinuation, runDealKit, runUiTests, simulatorId, startServer, tryHeavyLockNow, verifierObserver } from './ios.mjs';
import { classifyPath, DEVICES, indexUiTests, testsFor } from './select.mjs';
import { chunkLabel, keepReport, writeState } from './sweep.mjs';

const argv = process.argv.slice(2);
const option = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const repo = resolve(option('--repo') ?? process.cwd());
const ref = option('--ref') ?? 'origin/master';
const stateDir = process.env.MD_VERIFY_STATE ?? join(homedir(), 'Library/Application Support/MonopolyDealVerify');
mkdirSync(stateDir, { recursive: true });
const read = (file, fallback) => { try { return JSON.parse(readFileSync(join(stateDir, file), 'utf8')); } catch { return fallback; } };
const write = (file, value) => writeState(join(stateDir, file), value);
const checkout = option('--checkout') ?? join(stateDir, 'regression-checkout');
// For experiments only (a planted regression, with MD_VERIFY_STATE pointing elsewhere): a subset of the suite.
const subset = option('--tests')?.split(',').filter(Boolean);
const devices = option('--devices')?.split(',') ?? Object.keys(DEVICES);
const withDealKit = !argv.includes('--no-dealkit');
const say = (summary) => { console.log(`REGRESSION ${JSON.stringify(summary)}`); process.exit(0); };
/** UI tests per chunk: enough that the start-up cost (about 20 s) is shared, few enough that a chunk stays short. */
const CHUNK_TESTS = 6;

let state = read('regression.json', {});
const filed = option('--filed');
if (filed) {
  if (state.unfiled?.sha === filed) {
    delete state.unfiled;
    write('regression.json', state);
  }
  say({ state: 'idle', sha: state.sha, newFailures: {} });
}
// Before anything that could move on to a newer master: a finished run's failures still have no report.
if (state.unfiled) say(state.unfiled);

if (option('--fetch') !== 'no') git(repo, 'fetch', '-q', 'origin', 'master');
const sha = git(repo, 'rev-parse', ref);

if (state.sha !== sha) {
  // A new master. If nothing since the last complete run can change what the iOS suite sees, its results stand.
  const last = state.lastComplete;
  if (last?.sha) {
    let files = null;
    try { files = git(repo, 'diff', '--name-only', last.sha, sha).split('\n').filter(Boolean); } catch { /* history rewritten */ }
    if (files && last.env === environmentFingerprint() && files.every((f) => classifyPath(f).tier === 'quality')) {
      state = { sha, lastComplete: { ...last, sha, at: new Date().toISOString(), carriedFrom: last.sha } };
      const known = read('master-results.json', {});
      const env = environmentFingerprint();
      if (known[`${last.sha}:${env}`]) { known[`${sha}:${env}`] = known[`${last.sha}:${env}`]; write('master-results.json', known); }
      write('regression.json', state);
      say({ state: 'complete', sha, carried: true, newFailures: {} });
    }
  }
  // Same checkout path each time, so builds are incremental.
  if (!existsSync(checkout)) git(repo, 'worktree', 'add', '-q', '--detach', checkout, sha);
  else { git(checkout, 'checkout', '-q', '--detach', '-f', sha); git(checkout, 'clean', '-qfd'); }
  const index = indexUiTests(readSources(checkout).uiTestFiles);
  const chunks = withDealKit ? [{ kind: 'dealkit', key: 'dealkit' }] : [];
  for (const [device, name] of Object.entries(DEVICES).filter(([d]) => devices.includes(d))) {
    const tests = testsFor(index, device).filter((t) => !subset || subset.includes(t));
    for (let i = 0; i < tests.length; i += CHUNK_TESTS) chunks.push({ kind: 'ui', device: name, tests: tests.slice(i, i + CHUNK_TESTS), key: `${device}:${i / CHUNK_TESTS}` });
  }
  state = { sha, startedAt: new Date().toISOString(), chunks, done: {}, lastComplete: state.lastComplete };
  write('regression.json', state);
}

const next = state.chunks?.find((c) => !state.done[c.key]);
if (!next) say({ state: 'idle', sha, newFailures: {} });

// Yield to people: a session verifying now, or in the last 10 minutes (it's probably iterating).
const activity = read('activity.json', null);
if (activity) {
  let alive = false;
  try { process.kill(activity.pid, 0); alive = true; } catch { alive = false; }
  const ago = (Date.now() - Date.parse(activity.at)) / 60_000;
  if (alive || ago < 10) say({ state: 'deferred', sha, why: alive ? `npm run verify is running in ${activity.checkout}` : `a session verified ${Math.round(ago)} min ago` });
}
// The outcome belongs to this chunk, not to the whole background sweep.
const observer = verifierObserver();
const release = await tryHeavyLockNow({ task: `regression:${next.key}`, label: chunkLabel(next, state.chunks), project: 'monopolyDeal' }, { observer });
if (typeof release !== 'function') say({ state: 'deferred', sha, why: `the heavy lock is in use: ${release.busy}` });
const lockfile = createHash('sha256').update(readFileSync(join(checkout, 'package-lock.json'))).digest('hex');
if (state.npm !== lockfile || !existsSync(join(checkout, 'node_modules'))) {
  const { spawnSync } = await import('node:child_process');
  spawnSync('npm', ['ci', '--no-audit', '--no-fund', '--silent'], { cwd: checkout, stdio: 'inherit' });
  state.npm = lockfile;
}
const { dir: cache, port } = cacheFor(checkout);
const server = await startServer(checkout, port);
const started = Date.now();
const known = read('master-results.json', {});
let unverified = false;
const masterKey = `${sha}:${environmentFingerprint()}`;
const record = (device, test, failed) => { ((known[masterKey] ??= {})[device] ??= {})[test] = failed ? 'fail' : 'pass'; };

if (next.kind === 'dealkit') {
  const dk = runDealKit(checkout, cache, server.url);
  unverified = dk.ok && !dk.tests;
  state.done[next.key] = { ok: dk.ok, failed: dk.ok ? [] : (dk.failed.length ? dk.failed : ['*']), seconds: dk.seconds };
  for (const t of state.done[next.key].failed) record('dealkit', t, true);
} else {
  if (state.built !== sha) {
    const build = buildForTesting(checkout, cache);
    if (!build.ok) {
      state.done = Object.fromEntries(state.chunks.map((c) => [c.key, { ok: false, failed: ['*'], seconds: 0, reason: 'build failed' }]));
      const summary = { state: 'complete', sha, newFailures: { build: ['the app or its UI tests do not build on master'] }, buildOutput: build.output.slice(-2000) };
      write('regression.json', keepReport(state, summary));
      observer.finish({ ok: false });
      say(summary);
    }
    state.built = sha;
  }
  claimSimulators(stateDir);
  const run = runUiTests({ checkout, cache, device: next.device, tests: next.tests, serverUrl: server.url });
  // Failures were retried once inside the run (RETRY_ARGS in ios.mjs): what's left failed twice.
  observer.ui(run.results, next.tests);
  const failed = run.failed;
  if (run.flaky.length) write('flaky.json', flakyRecord(read('flaky.json', []), { [next.device]: run.flaky }, { at: new Date().toISOString(), head: sha, checkout }));
  for (const [test, r] of Object.entries(run.results)) if (r.result === 'Passed' || r.result === 'Failed') record(next.device, test, failed.includes(test));
  state.done[next.key] = { ok: !failed.length, failed, seconds: run.seconds, results: Object.fromEntries(Object.entries(run.results).map(([t, r]) => [t, r.seconds])) };
  const following = state.chunks.find((chunk) => !state.done[chunk.key]);
  finishSimulator(simulatorId(next.device).udid, { hasContinuation: hasSameDeviceContinuation(next, following) });
}
server.stop();
release();
write('master-results.json', Object.fromEntries(Object.entries(known).slice(-30)));
state.done[next.key].at = new Date().toISOString();
const remaining = state.chunks.filter((c) => !state.done[c.key]).length;

if (remaining) {
  write('regression.json', state);
  observer.finish(unverified ? {} : state.done[next.key]);
  say({ state: 'running', sha, chunk: next.key, seconds: Math.round((Date.now() - started) / 1000), remaining, failed: state.done[next.key].failed });
}

// Complete: what fails now that didn't fail on the last complete run.
const failures = {};
for (const chunk of state.chunks) {
  const where = chunk.kind === 'dealkit' ? 'dealkit' : chunk.device;
  for (const t of state.done[chunk.key].failed) (failures[where] ??= []).push(t);
}
// The first complete run sets the baseline: what fails then is master's known state, not news.
const before = state.lastComplete?.failures ?? failures;
const newFailures = {};
for (const [where, tests] of Object.entries(failures)) {
  const fresh = tests.filter((t) => !(before[where] ?? []).includes(t));
  if (fresh.length) newFailures[where] = fresh;
}
const total = Object.values(state.done).reduce((s, d) => s + (d.seconds ?? 0), 0);
state.lastComplete = { sha, env: environmentFingerprint(), at: new Date().toISOString(), failures, previous: state.lastComplete?.sha, seconds: Math.round(total) };
const summary = { state: 'complete', sha, previous: state.lastComplete.previous, failures, newFailures, seconds: Math.round(total) };
write('regression.json', keepReport(state, summary));
observer.finish(unverified ? {} : state.done[next.key]);
say(summary);
