#!/usr/bin/env node
/**
 * `npm run verify`: checks a change with what it needs, chosen from the change itself.
 *
 *   npm run verify                    this checkout against where it left master
 *   npm run verify -- --plan          only print what it would run, and why
 *   npm run verify -- --only A/b,C/d  run just these UI tests (on both devices), to iterate; not recorded
 *   npm run verify -- --full          everything (the background run on master uses this)
 *   --checkout <dir>  verify another checkout with this copy's rules (the report watcher's gate)
 *   --base <ref>      compare with this commit instead of the branch point with master
 *   --json <file>     also write the result there
 *   --device phone|pad  only that device (with --only)
 *   --part <name>     only that part of the checks (parts.mjs), for the AgentRunner network; not recorded
 *   --also A/b,C/d    UI tests that must pass (optionally prefixed with the simulator name and |)
 *
 * Tiers and their rules are in select.mjs; docs/verification.md explains them with measurements.
 * The last line is `VERIFY_RESULT {json}`. Exit 0: passed. 1: a check failed. 2: couldn't run (infrastructure).
 */
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { digest, hostedResult, overflowFor, unchanged } from './overflow.mjs';
import { preflightCommand } from './preflight.mjs';
import { claimRun, publishAttempt, publishPlan } from './claim.mjs';
import { shareOf } from './parts.mjs';
import { saveFailures } from './failures.mjs';
import { baseOf, baseSourcesFor, changesSince, git, readSources } from './changes.mjs';
import { bootedDevice, buildForTesting, cacheFor, claimSimulators, environmentFingerprint, flakyRecord, runDealKit, runnerCheckProblems, runUiTests, simulatorProblem, startServer, shutdownOtherSimulators, takeHeavyLock, tryHeavyLockNow, verifierObserver } from './ios.mjs';
import { DEVICES, plan as makePlan, planned, withRequests, requiredUiFailures, reusable, reuseKey, RUNNER_SELF_TESTS, skippedEverywhere } from './select.mjs';

const tools = resolve(import.meta.dirname, '../..');
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const option = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const checkout = resolve(option('--checkout') ?? process.cwd());
const started = Date.now();
const seconds = (start) => Math.round((Date.now() - start) / 100) / 10;
const log = (...parts) => console.log(...parts);
const state = process.env.MD_VERIFY_STATE ?? join(homedir(), 'Library/Application Support/MonopolyDealVerify');
mkdirSync(state, { recursive: true });
const readJson = (file, fallback) => { try { return JSON.parse(readFileSync(join(state, file), 'utf8')); } catch { return fallback; } };
const writeJson = (file, value) => {
  const path = join(state, file);
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 1)}\n`);
  renameSync(temporary, path);
};

// ---------- What changed, and what that needs ----------
// MD_VERIFY_BASE: set by the report watcher for its fix sessions, so they measure against the gate's base.
const base = baseOf(checkout, option('--base') ?? process.env.MD_VERIFY_BASE);
const head = git(checkout, 'rev-parse', 'HEAD');
const dirty = git(checkout, 'status', '--porcelain', '--', '.', ':!.feedback').length > 0;
const tree = git(checkout, 'rev-parse', 'HEAD^{tree}');
const onlyTests = option('--only')?.split(',').filter(Boolean);
const changes = changesSince(checkout, base);
const also = option('--also') ?? process.env.MD_VERIFY_ALSO ?? '';
const alsoTests = onlyTests ? [] : also.split(',').filter(Boolean);
const selected = makePlan({ changes, ...readSources(checkout), baseSources: baseSourcesFor(checkout, base, changes) });
let plan;
try {
  plan = withRequests(selected, { full: flag('--full'), also: alsoTests, only: onlyTests, device: option('--device') });
} catch (error) {
  log('VERIFY_RESULT ' + JSON.stringify({ ok: false, reason: error.message }));
  process.exit(1);
}
// Every part plans the whole check, so that the judge can tell whether they all worked from the same plan.
const whole = plan, part = option('--part');
if (part) plan = shareOf(whole, part);
const requiredUi = Object.fromEntries(Object.entries(DEVICES).map(([kind, name]) => [name, plan.required[kind]]));

// The device that's already booted goes first: a booted simulator saves a minute or two (docs/verification.md).
const alreadyBooted = plan.ui && !flag('--plan') ? bootedDevice(Object.values(DEVICES)) : null;
const deviceTests = Object.entries(plan.ui ?? {}).filter(([, tests]) => tests.length)
  .sort(([a], [b]) => Number(DEVICES[b] === alreadyBooted) - Number(DEVICES[a] === alreadyBooted));
log(`Verifying ${checkout === process.cwd() ? 'this checkout' : checkout} against ${base.slice(0, 9)}: ${changes.length} changed file(s), tier ${plan.tier}.`);
for (const line of plan.reasons) log(`  ${line}`);
const allSelected = tests => tests.length === plan.allTests.length && plan.allTests.every(t => tests.includes(t));
const checks = [plan.preflight === 'none' ? '' : plan.preflight, plan.replay && 'replay', plan.planDiff && 'plan diff',
  plan.dealkit && 'DealKit', plan.runnerCheck && 'runner self-test',
  ...deviceTests.map(([d, t]) => (allSelected(t) ? 'all' : t.length) + ' UI test(s) on ' + DEVICES[d])].filter(Boolean);
log('  → ' + (checks.join(', ') || 'no changes, no checks'));
if (flag('--plan')) {
  for (const [d, t] of deviceTests) {
    if (!allSelected(t)) log('  ' + DEVICES[d] + ': ' + t.join(', '));
    if (requiredUi[DEVICES[d]].length) log('  Required on ' + DEVICES[d] + ': ' + requiredUi[DEVICES[d]].join(', '));
  }
  process.exit(0);
}

// ---------- Already verified? ----------
// Keyed by the exact tree, the master it's measured against, and these rules: the same code checked by
// the same rules gives the same answer, so a fix session's run counts for the report watcher's gate too.
const toolHash = createHash('sha256');
for (const file of ['scripts/verify/select.mjs', 'scripts/verify/parts.mjs', 'scripts/verify/preflight.mjs', 'scripts/verify/plan-diff.mjs', 'scripts/verify/run.mjs', 'scripts/verify/ios.mjs', 'scripts/verify/changes.mjs', 'scripts/verify/claim.mjs', 'scripts/verify/overflow.mjs', 'scripts/verify/hosted.mjs']) toolHash.update(readFileSync(join(tools, file)));
// The environment counts too: an Xcode, simulator runtime, macOS, Node or Swift update reruns everything.
const env = plan.preflight === 'docs' && !plan.ui && !plan.dealkit ? process.version : environmentFingerprint();
const runKey = reuseKey({ tree, base, rules: toolHash.digest('hex').slice(0, 12), env });
/** master's results are kept per commit and environment: a known failure under another Xcode proves nothing. */
const masterKey = `${base}:${env}`;
const trimMaster = (known) => Object.fromEntries(Object.entries(known).slice(-30));
const planKey = planned(whole);
const recordable = !dirty && !onlyTests && !part;
const subject = () => git(checkout, 'log', '-1', '--format=%s', head);
const observer = verifierObserver();
let claim, overflow;
const runs = readJson('runs.json', {});
if (recordable && !flag('--force') && reusable(runs[runKey], planKey)) {
  log(`Already verified: this exact code against this master passed the same checks at ${runs[runKey].at} (${runs[runKey].seconds} s then). --force reruns them.`);
  finish({ ok: true, reused: runs[runKey].at });
}
if (dirty && !onlyTests) log('  (uncommitted changes: checked, but the result is not recorded for reuse; commit first so the gate can reuse it)');

// Independent clean worktrees can join. Keep jobs inside an inherited heavy lease
// separate so they can never wait for someone blocked on that same lease.
const needsHeavy = plan.dealkit || deviceTests.length > 0;
const inherited = process.env.AR_WHERE || process.env.MD_HEAVY_HELD || /(?:^|,)heavy(?:@|,|$)/.test(process.env.AR_HELD ?? '');
claim = dirty || part || (needsHeavy && inherited) ? null : await claimRun(state, [runKey, head, planKey, flag('--local') || flag('--background') || tools !== checkout], { defer: flag('--defer-heavy'), log });
const attempt = claim?.attempt ?? randomUUID();
if (claim?.joined) finish({ ...claim.joined, reused: claim.joined.at });
if (recordable && !flag('--force')) {
  const latest = readJson('runs.json', {})[runKey];
  if (reusable(latest, planKey)) finish({ ok: true, reused: latest.at });
}

// ---------- Run ----------
// Background work (the full suite on master) waits while sessions are verifying: it reads this mark.
const markActivity = () => { if (!flag('--background')) writeJson('activity.json', { pid: process.pid, at: new Date().toISOString(), checkout }); };
markActivity();
process.on('exit', markActivity);
// The queue page reads each run's own plan, to show progress against every test it will do.
try {
  publishPlan(state, { checkout, subject: subject(), ui: Object.fromEntries(deviceTests.map(([device, tests]) => [DEVICES[device], tests])) });
} catch (error) { log(`  (could not save the plan for the queue page: ${error.message})`); }

const result = { ok: true, selection: digest(planKey), ...(part && { part }), tier: plan.tier, preflight: plan.preflight, base, head, tree, steps: [], uiTests: {}, failures: {}, preExisting: {}, flaky: {} };
const step = (name, fields) => { result.steps.push({ name, ...fields }); log(`\n=== ${name}: ${fields.ok === false ? 'FAILED' : fields.skipped ? 'skipped' : 'ok'}${fields.seconds !== undefined ? ` (${fields.seconds} s${fields.boot !== undefined ? `, simulator ready after ${fields.boot} s` : ''})` : ''}`); };

function fail(reason, infra = false) {
  result.ok = false;
  result.reason = reason;
  if (infra) result.infra = true;
  finish(result);
}

function finish(summary) {
  summary.seconds = seconds(started);
  if (summary.ok && !dirty && !unchanged(checkout, head)) {
    summary = { ok: false, infra: true, reason: 'The checkout changed during verification', seconds: summary.seconds };
  }
  overflow?.finish(summary.ok);
  if (recordable && !summary.route && summary.reused === undefined && !summary.infra && !summary.deferred) {
    const all = readJson('runs.json', {});
    const steps = summary.steps?.map(({ name, ok, seconds, tests }) => ({ name, ok, seconds, tests }));
    all[runKey] = {
      head, base, also: alsoTests, full: flag('--full'), steps, ok: summary.ok, plan: planKey,
      at: new Date().toISOString(), seconds: summary.seconds, tier: plan.tier, attempt, reason: summary.reason,
      failures: summary.failures, preExisting: summary.preExisting, flaky: summary.flaky,
    };
    // Keep the newest 200.
    writeJson('runs.json', Object.fromEntries(Object.entries(all).sort((a, b) => a[1].at.localeCompare(b[1].at)).slice(-200)));
  }
  // Every pass that needed a retry goes in the flake record, uncommitted runs and --only included.
  if (!summary.reused && summary.flaky && Object.values(summary.flaky).some((t) => t.length)) {
    writeJson('flaky.json', flakyRecord(readJson('flaky.json', []), summary.flaky, { at: new Date().toISOString(), head, checkout }));
    log(`\nPassed only on a retry (recorded in flaky.json): ${JSON.stringify(summary.flaky)}`);
  }
  const record = { ...summary, head, dirty, checkout, subject: subject(), at: new Date().toISOString() };
  if (claim?.publish) claim.publish(record);
  else if (summary.reused === undefined && !summary.deferred) publishAttempt(state, attempt, null, record);
  if (option('--json')) writeFileSync(option('--json'), `${JSON.stringify(summary, null, 1)}\n`);
  log(`\n${summary.ok ? 'verify passed' : summary.deferred ? `verify deferred: ${summary.reason}` : `verify FAILED: ${summary.reason}`} (${summary.seconds} s)`);
  log(`VERIFY_RESULT ${JSON.stringify({ ok: summary.ok, route: summary.route, infra: Boolean(summary.infra), deferred: summary.deferred, tier: plan.tier, reused: summary.reused, seconds: summary.seconds, failures: summary.failures, preExisting: summary.preExisting, flaky: summary.flaky, reason: summary.reason })}`);
  observer.finish(summary);
  process.exit(summary.ok ? 0 : summary.deferred ? 75 : summary.infra ? 2 : 1);
}

if (plan.tier === 'none') finish(result);
if (whole.preflight === 'native' && !Object.values(whole.ui ?? {}).some((tests) => tests.length)) fail('Native verification found no runnable UI cases', true);

let release;
if (needsHeavy && flag('--defer-heavy')) {
  // The report watcher should leave room for other work, rather than waiting or repeating quality.
  try {
    release = await tryHeavyLockNow({ task: `verify:${plan.tier}` }, { observer });
  } catch (error) {
    fail(`could not acquire AgentRunner heavy lock: ${error.message}`, true);
  }
  if (typeof release !== 'function') {
    finish({ ...result, ok: false, deferred: 'heavy_lock_busy', reason: 'another heavy job holds the Mac; iOS checks have not started' });
  }
  // tryHeavyLockNow owns the lock until this process exits, including during its child checks.
}

// If capacity is already occupied, move the whole plan before starting quality.
// Check again at the lock, since another request can arrive during quality.
function finishHosted(outcome) {
  const summary = hostedResult(outcome, { payload: overflow.payload, head, plan, requiredUi, checkout });
  if (summary.route.run) log('Hosted verification: https://github.com/EricCora/monopolyDeal/actions/runs/' + summary.route.run);
  if (summary.ok && recordable && unchanged(checkout, head)) {
    const recent = readJson('hosted-runs.json', {});
    const id = digest(JSON.stringify([runKey, head, planKey, overflow.payload]));
    recent[id] = { at: new Date().toISOString(), route: summary.route };
    writeJson('hosted-runs.json', Object.fromEntries(Object.entries(recent).sort((a,b) => a[1].at.localeCompare(b[1].at)).slice(-100)));
  }
  finish(summary);
}
if (needsHeavy && !flag('--defer-heavy')) {
  try {
    overflow = await overflowFor({ checkout, head, tree, plan, planKey, log,
      flags: { base, full: flag('--full'), only: onlyTests ?? [], device: option('--device'), also: alsoTests },
      localOnly: dirty || flag('--local') || flag('--background') || tools !== checkout });
    if (overflow) {
      const previous = await overflow.resume();
      if (previous) finishHosted(previous);
      const id = digest(JSON.stringify([runKey, head, planKey, overflow.payload]));
      const cached = recordable && !flag('--force') && readJson('hosted-runs.json', {})[id];
      const age = Date.now() - Date.parse(cached?.at);
      if (cached?.route?.backend === 'github-public' && Number.isSafeInteger(cached.route.run) && age >= 0 && age < 86400000) {
        log('Reusing verified public macOS run ' + cached.route.run);
        finish({ ok: true, reused: cached.at, route: cached.route });
      }
      const early = await overflow.beforeQuality?.();
      if (early) finishHosted(early);
    }
  } catch (error) { fail(error.message, true); }
}

if (plan.preflight !== 'none') {
  const t = Date.now();
  const command = preflightCommand(plan.preflight, checkout, base);
  const run = () => spawnSync('npm', command, { cwd: plan.preflight === 'docs' ? tools : checkout, stdio: 'inherit' });
  let check = run();
  if (check.status !== 0) { log(plan.preflight + ' failed; retrying once'); check = run(); }
  step(plan.preflight, { ok: check.status === 0, seconds: seconds(t) });
  if (check.status !== 0) fail('npm ' + command.join(' ') + ' failed');
  if (plan.replay) {
    const start = Date.now();
    const replay = spawnSync('npm', ['run', 'replay:verify'], { cwd: checkout, stdio: 'inherit' });
    step('replay', { ok: replay.status === 0, seconds: seconds(start) });
    if (replay.status !== 0) fail('npm run replay:verify failed');
  }
  // A selector change is checked by its output: master's recent plans under the base's rules and these.
  if (plan.planDiff) {
    const t2 = Date.now();
    const diff = spawnSync('node', [join(tools, 'scripts/verify/plan-diff.mjs'), '--checkout', checkout, '--base', base], { cwd: checkout, stdio: 'inherit' });
    step('plan diff (the last 50 master commits, base rules against these)', { ok: diff.status === 0, seconds: seconds(t2) });
    if (diff.status !== 0) fail('the selector broke on a real commit: see the plan diff');
  }
}

if (!needsHeavy) finish(result);

if (!flag('--defer-heavy')) {
  try {
    release = await takeHeavyLock({ task: `verify:${plan.tier}` }, { log, observer, overflow });
    if (release?.remote) finishHosted(release.remote);
  }
  catch (error) { fail(error.message, true); }
  if (!release) fail('could not confirm Mac availability within the lock deadline', true);
}
const { dir: cache, port } = cacheFor(checkout);
let server;
try {
  const t = Date.now();
  server = await startServer(checkout, Number(process.env.DEAL_VERIFY_PORT ?? port));
  step('room server', { ok: true, seconds: seconds(t) });
} catch (error) {
  fail(error.message, true);
}

if (plan.dealkit) {
  const dk = runDealKit(checkout, cache, server.url, { log: (out) => process.stdout.write(out.split('\n').filter((l) => /error|failed|Executed \d+ tests|warning: /i.test(l)).slice(-40).join('\n') + '\n') });
  step(`DealKit Swift tests (${dk.tests ?? '?'} tests)`, { ok: dk.ok, seconds: dk.seconds, failed: dk.failed, tests: dk.tests, errors: dk.errors });
  // A run that reports no tests proves nothing: it isn't a pass.
  if (dk.ok && !dk.tests) fail('DealKit reported no tests, so it proves nothing', true);
  if (!dk.ok) {
    result.failures.dealkit = dk.failed.length ? dk.failed : ['*'];
    if (!dk.failed.length) log(dk.output.slice(-4000));
    fail(`DealKit tests failed: ${dk.failed.join(', ') || 'see output'}`);
  }
}

if (deviceTests.length) {
  const problem = simulatorProblem(checkout);
  if (problem) fail(problem, true);
  claimSimulators(state);
  const t = Date.now();
  const build = buildForTesting(checkout, cache);
  step('app build (for testing)', { ok: build.ok, seconds: seconds(t) });
  if (!build.ok) { log(build.output.slice(-6000)); fail('The app or its UI tests did not build'); }

  const runnerProblems = [];
  for (const [device, tests] of deviceTests) {
    const name = DEVICES[device];
    // The runner's own check: the planted failures in RunnerSelfTests run only with a fresh id.
    const selfTest = tests.some((t) => RUNNER_SELF_TESTS.includes(t)) ? randomUUID() : undefined;
    const run = runUiTests({ checkout, cache, device: name, tests: allSelected(tests) ? 'all' : tests, serverUrl: server.url, selfTest });
    observer.ui(run.results, tests);
    if (run.failed.length || run.flaky.length) saveFailures(run.bundle, state, log);
    if (selfTest) {
      const problems = runnerCheckProblems(run.results);
      step(`the runner's check on itself, ${name}`, { ok: !problems.length, problems });
      runnerProblems.push(...problems.map((p) => `${name}: ${p}`));
      // Planted on purpose: they aren't the change's failures or flakes.
      run.failed = run.failed.filter((t) => !RUNNER_SELF_TESTS.includes(t));
      run.flaky = run.flaky.filter((t) => !RUNNER_SELF_TESTS.includes(t));
      for (const t of RUNNER_SELF_TESTS) delete run.results[t];
      run.ok = !run.failed.length;
    }
    result.uiTests[name] = run.results;
    step(`UI tests on ${name}`, { ok: run.ok, seconds: run.seconds, boot: run.bootSeconds, tests: Object.keys(run.results).length, failed: run.failed, flaky: run.flaky, bundle: run.bundle });
    for (const [test, r] of Object.entries(run.results).sort((a, b) => b[1].seconds - a[1].seconds)) log(`   ${String(r.seconds).padStart(6)} s  ${r.result.padEnd(7)} ${test}${r.flaky ? '  (passed on its retry: flaky)' : ''}`);
    if (run.flaky.length) result.flaky[name] = run.flaky;
    if (tests.some(t => !RUNNER_SELF_TESTS.includes(t) && !run.results[t]) || !Object.values(run.results).some(r => r.result === 'Passed' || r.result === 'Failed')) {
      result.failures[name] = ['*'];
      log('Missing or skipped-only simulator evidence on ' + name);
      continue;
    }
    if (run.failed.includes('*')) { log(run.output.slice(-4000)); result.failures[name] = ['*']; continue; }
    // Each failure was already retried inside the run (RETRY_ARGS): what's still failing failed twice.
    const still = [...new Set([...run.failed, ...requiredUiFailures(requiredUi[name], run.results)])];
    if (still.length) result.failures[name] = still;
  }
  server.stop();
  // A standalone verify has no reserved next chunk; return memory before releasing the lock.
  shutdownOtherSimulators();

  // The runner itself is broken: no comparison with master can excuse that.
  if (runnerProblems.length) fail(`the runner's check on itself failed: ${runnerProblems.join('; ')}`);
  // Skipping on master too is no excuse: the test still never ran.
  const never = skippedEverywhere(Object.fromEntries(deviceTests), Object.fromEntries(Object.entries(DEVICES).map(([kind, name]) => [kind, result.uiTests[name]])), plan.devices);
  if (never.length) fail(`Skipped on every device they are for, so nothing tested them: ${never.join(', ')}`);
  if (Object.keys(result.failures).length && onlyTests) fail(`--only: failed ${JSON.stringify(result.failures)}`);
  if (Object.keys(result.failures).length) {
    const fresh = await notOnMaster(result.failures);
    if (!Object.keys(fresh).length) {
      log(`\nThese fail on master too, so they don't count against this change: ${JSON.stringify(result.failures)}`);
      result.preExisting = result.failures;
      result.failures = {};
    } else {
      result.failures = fresh;
      recordMaster(result);
      fail(`Required or newly failing UI tests: ${JSON.stringify(fresh)}`);
    }
  }
}
release();
recordMaster(result);
finish(result);

// ---------- master's own results ----------

/**
 * Which failures master doesn't share. Master's results come first from the record (the background
 * run on master, and earlier comparisons), so the same master commit is never run twice for a test;
 * otherwise from a run of those tests on master, in a checkout kept for this so its build is incremental.
 */
async function notOnMaster(failures) {
  const known = readJson('master-results.json', {});
  const fresh = {};
  const toRun = {};
  for (const [device, tests] of Object.entries(failures)) {
    for (const test of tests) {
      const seen = known[masterKey]?.[device]?.[test];
      if (requiredUi[device]?.includes(test) || seen === 'pass' || test === '*') {
        (fresh[device] ??= []).push(test);
      } else if (seen !== 'fail') {
        (toRun[device] ??= []).push(test);
      }
    }
  }
  if (!Object.keys(toRun).length) return fresh;
  if (head === base) { for (const [d, t] of Object.entries(toRun)) (fresh[d] ??= []).push(...t); return fresh; }
  const baseline = join(state, 'baseline-checkout');
  const t = Date.now();
  if (!existsSync(baseline)) git(checkout, 'worktree', 'add', '-q', '--detach', baseline, base);
  else { git(baseline, 'checkout', '-q', '--detach', '-f', base); git(baseline, 'clean', '-qfd'); }
  const { dir: baseCache } = cacheFor(baseline);
  const build = buildForTesting(baseline, baseCache);
  step('master build, to compare failures', { ok: build.ok, seconds: seconds(t) });
  const lockHash = createHash('sha256').update(readFileSync(join(baseline, 'package-lock.json'))).digest('hex');
  const installed = join(baseline, 'node_modules/.verify-lock-hash');
  if (!existsSync(installed) || readFileSync(installed, 'utf8') !== lockHash) {
    const setup = spawnSync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: baseline, stdio: 'inherit' });
    if (setup.status !== 0) fail('Could not install dependencies to verify the baseline', true);
    writeFileSync(installed, lockHash);
  }
  const bServer = await startServer(baseline, Number(process.env.DEAL_VERIFY_PORT ?? cacheFor(checkout).port) + 1);
  for (const [device, tests] of Object.entries(toRun)) {
    const run = build.ok ? runUiTests({ checkout: baseline, cache: baseCache, device, tests, serverUrl: bServer.url }) : { results: {}, failed: ['*'] };
    step(`the same tests on master, ${device}`, { ok: true, seconds: run.seconds, failed: run.failed });
    for (const test of tests) {
      const onMaster = run.results[test]?.result;
      const failedOnMaster = onMaster === 'Failed';
      if (onMaster === 'Passed' || failedOnMaster) ((known[masterKey] ??= {})[device] ??= {})[test] = failedOnMaster ? 'fail' : 'pass';
      if (!failedOnMaster) (fresh[device] ??= []).push(test);
    }
  }
  bServer.stop();
  shutdownOtherSimulators();
  writeJson('master-results.json', trimMaster(known));
  return fresh;
}

/** A run of master itself (the background run) records each test's result for later comparisons. */
function recordMaster(summary) {
  if (head !== base || dirty) return;
  const known = readJson('master-results.json', {});
  for (const [device, results] of Object.entries(summary.uiTests)) {
    for (const [test, r] of Object.entries(results)) {
      // A pass, flaky or clean, counts as a pass; a failure here failed its retry too.
      const failedTwice = [...(summary.failures[device] ?? []), ...(summary.preExisting[device] ?? [])].includes(test);
      if (r.result === 'Passed' || r.result === 'Failed') ((known[masterKey] ??= {})[device] ??= {})[test] = failedTwice ? 'fail' : 'pass';
    }
  }
  writeJson('master-results.json', trimMaster(known));
}
