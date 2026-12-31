// The iOS steps of verification, shared by `npm run verify` (run.mjs) and `npm run ios:verify`.
// Each step returns what happened and how long it took; none of them exits the process.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const developerDir = (process.env.GITHUB_ACTIONS && process.env.DEVELOPER_DIR) || '/Applications/Xcode.app/Contents/Developer';
// MD_SIMCTL is for tests only (a fake simctl), so they never touch the Mac's real simulators.
const directSimctl = process.env.MD_SIMCTL ?? '/Library/Developer/PrivateFrameworks/CoreSimulator.framework/Versions/A/Resources/bin/simctl';
const seconds = (start) => Math.round((Date.now() - start) / 100) / 10;

/** Build output per checkout, outside the repo (it may sync to iCloud). Same key as before, so caches carry over. */
export function cacheFor(checkout) {
  const id = createHash('sha256').update(checkout).digest();
  return { dir: join(homedir(), 'Library/Caches/MonopolyDealBuild', id.toString('hex').slice(0, 8)), port: 8700 + (id[0] % 200) };
}

/**
 * One optional AgentRunner observation per standalone verifier invocation.
 * The installed lock module owns the local queue; it suppresses wrapped jobs.
 * Never turn an observer error into a lock failure or an unlock into a pass.
 */
export function verifierObserver() {
  let event, incomplete = false;
  const emit = (method, ...args) => {
    try { event?.[method]?.(...args)?.catch?.(() => {}); } catch { /* telemetry only */ }
  };
  return {
    async open(locks, { task, label, project }) {
      if (process.env.MD_HEAVY_HELD || !/^(?:verify:(?:full|targeted|broad|only|dealkit|rules)|ios:verify|regression:(?:dealkit|(?:phone|pad):[0-9]+))$/.test(task)) return;
      try { event = await locks.observeHeavy?.({ repo: 'monopolyDeal', task, ...(label && { label, project }) }); } catch { /* older or unavailable */ }
    },
    waiting() { emit('waiting', 'heavy'); },
    running() { emit('running'); },
    deferred() {
      emit('blocked', 'heavy');
      this.finish({ deferred: true });
    },
    // An empty result bundle or a skipped-only selection is not proof of a pass,
    // even when xcodebuild exited zero. Never change the verifier's own verdict.
    ui(results, tests) {
      if (!event) return;
      if (!Object.values(results).some(r => r.result === 'Passed')
          || (tests && tests.some(t => !results[t]))) incomplete = true;
    },
    finish({ ok, deferred, infra }, basis = 'receipt') {
      if (deferred) emit('finish', 'deferred', 'observed');
      else if (infra || typeof ok !== 'boolean' || (ok && incomplete)) emit('finish', 'unknown', 'observed');
      else emit('finish', ok ? 'passed' : 'failed', basis);
      event = undefined;
    },
  };
}

/**
 * Holds AgentRunner's "heavy" lock while simulators or Swift builds run, so this never loads the
 * 8 GB Mac at the same time as a hub check or another agent's iOS run. Without AgentRunner, or
 * inside an AgentRunner job (AR_WHERE, which already holds it), it's a no-op.
 * Returns a release function, or null when the lock stayed taken for `waitMinutes`: then nothing may run
 * (Eric's rule, shared with AgentRunner: a busy resource means "not run yet", never "run anyway").
 */
export async function takeHeavyLock(meta, { log = console.log, waitMinutes, observer, overflow } = {}) {
  const lockModule = process.env.AR_LOCK_MODULE ?? join(homedir(), 'Library/Application Support/AgentRunner/bin/lock.mjs');
  if (process.env.AR_WHERE || process.env.MD_HEAVY_HELD || !existsSync(lockModule)) return () => {};
  try {
    const locks = await import(lockModule);
    const { tryAcquire, adoptFromAncestor } = locks;
    if (overflow) {
      const previous = await overflow.resume();
      if (previous) return { remote: previous };
    }
    overflow?.waiting?.();
    await observer?.open(locks, meta);
    const started = Date.now();
    for (let said = false; ;) {
      // Under `ar lock heavy -- npm run verify` the holder is our own ancestor: take the lock over instead of waiting on it.
      const got = tryAcquire('heavy', { repo: 'monopolyDeal', job: 'local', ...meta });
      if (!got.ok && adoptFromAncestor) { const a = adoptFromAncestor('heavy', { repo: 'monopolyDeal', job: 'local', ...meta }); if (a) Object.assign(got, a); }
      if (got.ok) {
        const beat = setInterval(() => got.beat(), 30_000);
        beat.unref();
        let released = false;
        const release = () => { if (!released) { released = true; clearInterval(beat); got.release(); } };
        process.on('exit', release);
        overflow?.local();
        observer?.running();
        if (said) log(`(AgentRunner heavy lock acquired after ${seconds(started)} s)`);
        // Children (xcodebuild reruns, baseline runs) know the lock is held by us.
        process.env.MD_HEAVY_HELD = '1';
        return () => { release(); delete process.env.MD_HEAVY_HELD; };
      }
      observer?.waiting();
      if (!said) { log(`Waiting for another heavy job on this Mac to finish (${got.why}).`); said = true; }
      if (overflow) {
        const remote = await overflow.offer(got);
        if (remote) {
          observer?.deferred(); // no local workload
          return { remote };
        }
      }
      // A real simulator suite can last longer than an hour. Keep polling a live
      // owner, but don't wait forever on an unreadable lease or a caller's deadline.
      const limit = waitMinutes ?? (got.state === 'held' && got.holder ? Infinity : 60);
      if (Date.now() - started > limit * 60_000) {
        observer?.deferred();
        log(`The heavy lock stayed taken for ${limit} minutes (${got.why}); not running.`);
        return null;
      }
      await new Promise((r) => setTimeout(r, 10_000));
    }
  } catch (error) {
    observer?.finish({ infra: true });
    throw new Error(`AgentRunner heavy lock unavailable: ${error.message}`, { cause: error });
  }
}

/**
 * What the results depend on besides the code: Xcode, the iOS simulator runtime, macOS, Node and Swift.
 * A recorded result counts only under the same fingerprint, so an Xcode or simulator update reruns checks.
 */
let fingerprint;
export function environmentFingerprint() {
  if (fingerprint) return fingerprint;
  const out = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8' }).stdout?.trim() ?? '';
  const runtimes = (() => {
    try { return JSON.parse(simctl('list', 'runtimes', '-j').stdout).runtimes.filter((r) => r.isAvailable && /iOS/.test(r.name)).map((r) => r.buildversion).sort().join(','); } catch { return ''; }
  })();
  const parts = [out('xcodebuild', ['-version']).replace(/\s+/g, ' '), runtimes, out('sw_vers', ['-buildVersion']), process.version, out('swift', ['--version']).split('\n')[0]];
  fingerprint = createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 12);
  return fingerprint;
}

/**
 * For background work: takes the heavy lock only if it's free right now. Returns a release function, or
 * { busy: why } so the caller steps aside instead of queueing ahead of a session or a report.
 */
export async function tryHeavyLockNow(meta, { observer } = {}) {
  const lockModule = process.env.AR_LOCK_MODULE ?? join(homedir(), 'Library/Application Support/AgentRunner/bin/lock.mjs');
  if (process.env.AR_WHERE || !existsSync(lockModule)) return () => {};
  const locks = await import(lockModule);
  const { tryAcquire, adoptFromAncestor } = locks;
  await observer?.open(locks, meta);
  let got = tryAcquire('heavy', { repo: 'monopolyDeal', job: 'local', ...meta });
  if (!got.ok) got = adoptFromAncestor?.('heavy', { repo: 'monopolyDeal', job: 'local', ...meta }) ?? got;
  if (!got.ok) { observer?.deferred(); return { busy: got.why }; }
  observer?.running();
  const beat = setInterval(() => got.beat(), 30_000);
  beat.unref();
  let released = false;
  const release = () => { if (!released) { released = true; clearInterval(beat); got.release(); } };
  process.on('exit', release);
  process.env.MD_HEAVY_HELD = '1';
  return release;
}

/** The room server the online tests play against, started from the checkout under test. */
export async function startServer(checkout, port) {
  const server = spawn('node', ['--import', 'tsx/esm', 'apps/server/src/index.ts'], {
    cwd: checkout,
    env: { ...process.env, PORT: String(port), MULTIPLAYER_ROOM_CREATION_MAX_PER_WINDOW: '1000' },
    stdio: 'ignore',
  });
  const url = `http://localhost:${port}`;
  const stop = () => server.kill();
  process.on('exit', stop);
  for (let attempt = 0; attempt < 240; attempt += 1) {
    try {
      if ((await fetch(`${url}/api/multiplayer/health`)).ok) return { url, stop };
    } catch { /* still starting */ }
    if (server.exitCode !== null) break;
    await new Promise((done) => setTimeout(done, 500));
  }
  stop();
  throw new Error(`The room server did not start on port ${port}.`);
}

function runLogged(command, args, options, log) {
  const start = Date.now();
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, ...options });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  if (log) log(output);
  return { ok: result.status === 0, status: result.status, output, seconds: seconds(start) };
}

/** Class/test → { message, at }: the first error each failed DealKit test logged. */
export function dealKitErrors(output) {
  const out = {};
  for (const [, file, line, suite, test, message] of output.matchAll(/^(?:.*\/)?([^/\n:]+\.swift):(\d+): error: -\[DealKitTests\.(\w+) (\w+)\] : (.*)$/gm)) {
    out[`${suite}/${test}`] ??= { message: message.slice(0, 400), at: `${file}:${line}` };
  }
  return out;
}

/**
 * DealKit's Swift tests on macOS (no simulator): conformance with the TypeScript engine, fuzzed games,
 * bots, saves, nearby play, and online matches against the room server. `--parallel` runs test
 * classes in separate processes (measured: see docs/verification.md).
 */
export function runDealKit(checkout, cache, serverUrl, { parallel = true, log } = {}) {
  const xunit = join(cache, 'dealkit-results.xml');
  rmSync(xunit, { force: true });
  const args = ['test', '-c', 'release', '-Xswiftc', '-enable-testing', '--scratch-path', join(cache, 'dealkit-release')];
  // In parallel, swift test lists neither passes nor failures by name; the xUnit file has every test.
  if (parallel) args.push('--parallel', '--xunit-output', xunit);
  const result = runLogged('swift', args, {
    cwd: join(checkout, 'apps/ios/DealKit'),
    env: { ...process.env, DEAL_TEST_SERVER_URL: serverUrl, DEAL_REPO_ROOT: checkout },
  }, log);
  let tests = null;
  let failed = [];
  if (parallel && existsSync(xunit)) {
    const xml = readFileSync(xunit, 'utf8');
    const cases = [...xml.matchAll(/<testcase classname="DealKitTests\.(\w+)" name="(\w+)"[^>]*?(\/>|>([\s\S]*?)<\/testcase>)/g)];
    tests = cases.length;
    failed = cases.filter((m) => /<failure/.test(m[4] ?? '')).map((m) => `${m[1]}/${m[2]}`);
  } else {
    failed = [...result.output.matchAll(/Test Case '-\[DealKitTests\.(\w+) (\w+)\]' failed/g)].map((m) => `${m[1]}/${m[2]}`);
    tests = Number(/Executed (\d+) tests?/.exec(result.output)?.[1] ?? 0) || null;
  }
  // A crashed test process shows up only in the log.
  for (const m of result.output.matchAll(/-XCTest DealKitTests\.(\w+)\/(\w+) [^']*' exited/g)) failed.push(`${m[1]}/${m[2]}`);
  return { ...result, tests, failed: [...new Set(failed)], errors: dealKitErrors(result.output) };
}

const xcodebuildBase = (cache) => ['-project', 'MonopolyDeal.xcodeproj', '-scheme', 'MonopolyDeal', '-derivedDataPath', join(cache, 'dd')];

/** Builds the app and its UI tests once; each device then runs them without building. */
export function buildForTesting(checkout, cache, { log } = {}) {
  return runLogged('xcodebuild', [...xcodebuildBase(cache), '-destination', 'generic/platform=iOS Simulator', 'build-for-testing', 'CODE_SIGNING_ALLOWED=NO', '-quiet'], { cwd: join(checkout, 'apps/ios') }, log);
}

/** Xcode can't use a simulator until its CoreSimulator component is current. */
export function simulatorProblem(checkout) {
  const result = spawnSync('xcodebuild', ['-project', 'MonopolyDeal.xcodeproj', '-scheme', 'MonopolyDeal', '-showdestinations'], { cwd: join(checkout, 'apps/ios'), encoding: 'utf8', timeout: 120_000 });
  return `${result.stdout}${result.stderr}`.includes('CoreSimulator is out of date')
    ? 'UI tests can\'t run: Xcode needs a newer simulator component. Install it with: sudo xcodebuild -runFirstLaunch' : null;
}

const simctl = (...args) => spawnSync(directSimctl, args, { encoding: 'utf8', env: { ...process.env, DEVELOPER_DIR: developerDir } });

// Match a hosted worker to the actual compiler and runtime used by each requested device.
export function verificationToolchain(devices) {
  const output = spawnSync('xcodebuild', ['-version'], { encoding: 'utf8', timeout: 15000 });
  const version = /^Xcode ([\d.]+)\s+Build version (\w+)/.exec(output.stdout);
  if (output.status !== 0 || !version) throw Error('Cannot confirm Xcode version');
  const runtimes = devices.length ? JSON.parse(simctl('list', 'runtimes', '-j').stdout).runtimes : [];
  const builds = devices.map(device => {
    const runtime = simulatorId(device).runtime;
    const build = runtimes.find(r => r.isAvailable && r.identifier === runtime)?.buildversion;
    if (!build) throw Error('Cannot confirm simulator runtime');
    return build;
  });
  return { version: version[1], build: version[2], devices, builds };
}

/** On another Mac, AgentRunner makes simulators for this run and says which they are. Only those may be used there. */
const given = () => process.env.AGENTRUNNER_SIMULATORS && JSON.parse(process.env.AGENTRUNNER_SIMULATORS);

export function simulatorId(deviceName) {
  const mine = given();
  const devices = JSON.parse(simctl('list', 'devices', 'available', '-j').stdout).devices;
  const runtimes = Object.keys(devices).filter((name) => name.includes('iOS-27')).sort().reverse();
  for (const runtime of runtimes) {
    const device = devices[runtime].find((candidate) => (mine ? candidate.udid === mine[deviceName] : candidate.name === deviceName));
    if (device) return { udid: device.udid, booted: device.state === 'Booted', runtime };
  }
  throw new Error(`No iOS 27 simulator named ${deviceName}.`);
}

/**
 * Which simulators verification may shut down. Several sessions share this Mac's simulators (other agents,
 * Claude's simulator panel, Xcode), so verify only ever shuts down a device it booted itself: in this process,
 * or in an earlier run that kept it (simulators-owned.json, until the keep ends). Anything else stays as it was.
 * A device another session holds an AgentRunner keep lease on is never shut down. Once a keep ends, AgentRunner's
 * simulator reaper shuts the idle device down, after checking that no session is using it (2026-12-08).
 */
const OWNER = 'monopolydeal-verify';
const bootedHere = new Set();
const ownedFile = () => join(process.env.MD_VERIFY_STATE ?? join(homedir(), 'Library/Application Support/MonopolyDealVerify'), 'simulators-owned.json');
const readOwned = () => { try { return JSON.parse(readFileSync(ownedFile(), 'utf8')); } catch { return {}; } };
const writeOwned = (owned) => { try { mkdirSync(join(ownedFile(), '..'), { recursive: true }); writeFileSync(ownedFile(), JSON.stringify(owned)); } catch { /* fine: then nothing counts as kept */ } };
const leaseDir = () => process.env.AR_SIM_LEASE_DIR ?? join(homedir(), 'Library/Application Support/AgentRunner/sim-leases');
const arCli = () => process.env.MD_AR_CLI ?? join(homedir(), '.claude/skills/agentrunner/ar.mjs');
const ar = (...args) => spawnSync(process.execPath, [arCli(), ...args], { encoding: 'utf8', timeout: 150_000 });

/** Another session's live keep lease on this device (or on every device). */
function leasedByOthers(udid, now = Date.now()) {
  try {
    for (const f of readdirSync(leaseDir())) {
      if (!f.endsWith('.json')) continue;
      let lease; try { lease = JSON.parse(readFileSync(join(leaseDir(), f), 'utf8')); } catch { return true; } // unreadable: assume it's someone's
      if (lease.owner !== OWNER && (lease.udid === '*' || String(lease.udid).toUpperCase() === udid.toUpperCase()) && Date.parse(lease.until) > now) return true;
    }
  } catch { /* no lease folder: no leases */ }
  return false;
}

/** Whether verify booted this device (now or in a kept earlier run) and nobody else holds it. */
export function ownsSimulator(udid) {
  const until = Date.parse(readOwned()[udid] ?? '');
  return (bootedHere.has(udid) || until > Date.now()) && !leasedByOthers(udid);
}

/** Boots a simulator and waits until it's ready. A device that wasn't booted yet is verify's own from then on. */
export function bootSimulator(udid) {
  const start = Date.now();
  const before = Object.values(JSON.parse(simctl('list', 'devices', 'booted', '-j').stdout || '{"devices":{}}').devices ?? {}).flat();
  if (!before.some((d) => d.udid === udid)) bootedHere.add(udid);
  simctl('bootstatus', udid, '-b');
  return seconds(start);
}

/** Shuts a simulator down only if it's verify's own (see ownsSimulator); returns whether it did. */
export function shutdownSimulator(udid) {
  if (!ownsSimulator(udid)) return false;
  const shutdown = simctl('shutdown', udid);
  if (shutdown.status !== 0) return false; // Preserve ownership if shutdown did not complete.
  bootedHere.delete(udid);
  const owned = readOwned();
  if (owned[udid]) { delete owned[udid]; writeOwned(owned); ar('sims', 'release', udid, OWNER); }
  return true;
}

/**
 * Shuts down verify's own booted simulators other than `keep`. On 8 GB, a second booted simulator is about a gigabyte
 * the one under test doesn't get (the old runner left the iPhone booted through the whole iPad run).
 * Simulators other sessions booted are left alone.
 */
export function shutdownOtherSimulators(keep) {
  const devices = JSON.parse(simctl('list', 'devices', 'booted', '-j').stdout).devices;
  const stopped = [];
  for (const list of Object.values(devices)) {
    for (const d of list) if (d.udid !== keep && d.state === 'Booted' && shutdownSimulator(d.udid)) stopped.push(d.name);
  }
  return stopped;
}

/** Which of these device names is booted now, if any. */
export function bootedDevice(names) {
  try {
    const booted = Object.values(JSON.parse(simctl('list', 'devices', 'booted', '-j').stdout).devices).flat().map((d) => d.name);
    return names.find((n) => booted.includes(n)) ?? null;
  } catch { return null; }
}

/**
 * Keep a verifier-owned simulator only between consecutive scheduled chunks on that device.
 * Standalone checks shut down while still holding the heavy lock; a timed-out/killed job
 * still relies on AgentRunner's normal idle reaper. Other owners' leases are always respected.
 */
export function finishSimulator(udid, { hasContinuation = false } = {}) {
  if (!ownsSimulator(udid)) return;
  const minutes = Number(process.env.MD_SIM_KEEP_MINUTES ?? 10);
  if (!hasContinuation || !Number.isFinite(minutes) || minutes <= 0 || !existsSync(arCli())) {
    shutdownSimulator(udid);
    return;
  }
  const lease = ar('sims', 'keep', udid, String(minutes), OWNER);
  if (lease.status !== 0) {
    console.log('(simulator keep lease not taken; shutting down the verifier-owned device)');
    shutdownSimulator(udid);
    return;
  }
  writeOwned({ ...readOwned(), [udid]: new Date(Date.now() + minutes * 60_000).toISOString() });
}

export function hasSameDeviceContinuation(current, next) {
  return current?.kind === 'ui' && next?.kind === 'ui' && current.device === next.device;
}

/**
 * A run that starts simulators removes the keep file older versions wrote, so a detached timer they left
 * (before 2026-12-08) finds no matching token and leaves the devices alone.
 */
export function claimSimulators(stateDir) {
  rmSync(join(stateDir, 'simulator-keep.json'), { force: true });
}

/**
 * A failed UI test is retried once inside the same xcodebuild run, so a retry costs the test's own time and
 * not another simulator setup (2 to 4 min a device run, measured 2026-12-06: docs/verification.md).
 */
export const RETRY_ARGS = ['-retry-tests-on-failure', '-test-iterations', '2'];

/**
 * Per-test results from `xcresulttool get test-results tests`: name → { result, seconds, attempts, flaky }.
 * A retried test lists its attempts as "Repetition" children. One that passed only on a retry is `flaky`:
 * it counts as a pass, and it is reported and recorded so a flaky test is caught early.
 */
export function resultsFromTestNodes(json) {
  const out = {};
  const round = (n) => Math.round(n * 10) / 10;
  const walk = (node, suite) => {
    if (node.nodeType === 'Test Case') {
      const attempts = (node.children ?? []).filter((c) => c.nodeType === 'Repetition');
      const seconds = attempts.length ? attempts.reduce((sum, a) => sum + (a.durationInSeconds ?? 0), 0) : (node.durationInSeconds ?? 0);
      out[`${suite}/${node.name.replace(/\(\)$/, '')}`] = {
        result: node.result,
        seconds: round(seconds),
        attempts: Math.max(attempts.length, 1),
        flaky: node.result === 'Passed' && attempts.some((a) => a.result === 'Failed'),
      };
    }
    for (const child of node.children ?? []) walk(child, node.nodeType === 'Test Suite' ? node.name : suite);
  };
  for (const node of json.testNodes ?? []) walk(node, '');
  return out;
}

/** Per-test results from a result bundle, or null when it can't be read. */
export function bundleResults(bundle) {
  const json = spawnSync('xcrun', ['xcresulttool', 'get', 'test-results', 'tests', '--path', bundle], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (json.status !== 0) return null;
  return resultsFromTestNodes(JSON.parse(json.stdout));
}

/**
 * The tests that failed every attempt, with '*' added when the run lacks a result for something
 * it was asked to run (a crash before a test, a build mismatch). xcodebuild exits non-zero for a flaky pass too, so a failed
 * exit with every requested test passed is not a broken run.
 */
export function failedTests(results, requested, ok) {
  const failed = Object.entries(results).filter(([, r]) => r.result === 'Failed').map(([name]) => name);
  // Checked even beside a named failure: the runner check always has one, and a silent gap must not pass.
  const missing = requested === 'all' ? !Object.keys(results).length : requested.some((t) => !results[t]);
  const incomplete = !ok && !failed.length && !Object.values(results).some(r => r.result === 'Passed');
  return missing || incomplete ? [...failed, '*'] : failed;
}

/** The flake record: each pass that needed a retry, newest last, the latest 500 kept. */
export function flakyRecord(record, flakyByDevice, { at, head, checkout }) {
  const added = Object.entries(flakyByDevice).flatMap(([device, tests]) => tests.map((test) => ({ test, device, at, head, checkout })));
  return [...record, ...added].slice(-500);
}

/**
 * Runs UI tests on one device from the last build-for-testing. `tests` is a list of "Class/test", or
 * 'all'. Returns per-test results read from the result bundle; `failed` lists failures, or ['*'] when
 * the run failed without naming one (a crash before any test, a build mismatch).
 */
export function runUiTests({ checkout, cache, device, tests, serverUrl, log, selfTest }) {
  const { udid } = simulatorId(device);
  const stopped = shutdownOtherSimulators(udid);
  const bootSeconds = bootSimulator(udid);
  const bundles = join(cache, 'results');
  mkdirSync(bundles, { recursive: true });
  // Keep the last few bundles for inspection; they're large.
  for (const old of readdirSync(bundles).sort().slice(0, -6)) rmSync(join(bundles, old), { recursive: true, force: true });
  const bundle = join(bundles, `${new Date().toISOString().replace(/[:.]/g, '-')}-${device.replace(/\W+/g, '_')}.xcresult`);
  const only = tests === 'all' ? [] : tests.map((t) => `-only-testing:MonopolyDealUITests/${t}`);
  const run = runLogged('xcodebuild', [...xcodebuildBase(cache), '-destination', `id=${udid}`, 'test-without-building', '-resultBundlePath', bundle, '-quiet', ...RETRY_ARGS, ...only], {
    cwd: join(checkout, 'apps/ios'),
    env: { ...process.env, TEST_RUNNER_DEAL_TEST_SERVER_URL: serverUrl, ...(selfTest ? { TEST_RUNNER_DEAL_RUNNER_SELFTEST: selfTest } : {}) },
  }, log);
  const results = existsSync(bundle) ? bundleResults(bundle) ?? {} : {};
  const failed = failedTests(results, tests, run.ok);
  const flaky = Object.entries(results).filter(([, r]) => r.flaky).map(([name]) => name);
  return { ok: !failed.length, failed, flaky, results, seconds: run.seconds, bootSeconds, stoppedOthers: stopped, bundle, output: run.output };
}

/**
 * What's wrong with the runner's check on itself (RunnerSelfTests, run with a self-test id), as sentences;
 * empty when it caught the planted failure after a retry and reported the planted flake as a flaky pass.
 */
export function runnerCheckProblems(results) {
  const problems = [];
  const always = results['RunnerSelfTests/testAlwaysFails'];
  const flake = results['RunnerSelfTests/testFailsOnceThenPasses'];
  if (!always) problems.push('the planted failure has no result');
  else if (always.result !== 'Failed') problems.push(`the planted failure came back ${always.result}`);
  else if (always.attempts < 2) problems.push('the planted failure was not retried');
  if (!flake) problems.push('the planted flake has no result');
  else if (flake.result !== 'Passed' || !flake.flaky) problems.push(`the planted flake came back ${flake.result}${flake.result === 'Passed' ? ' without being marked flaky' : ''}`);
  return problems;
}
