/**
 * The whole iOS suite: `npm run ios:verify`. Day to day, `npm run verify` picks what a change needs
 * instead; this is the "full" tier, used by the background run on master and for risky changes.
 *
 *  1. Swift package tests: conformance with the TypeScript engine, 4,000 fuzzed games,
 *     saves, stats, bots, and full online matches against a real room server.
 *  2. The app and its UI tests build once for the simulator.
 *  3. UI tests play games through the screen on iPhone, then iPad, without rebuilding.
 *
 * `--skip-ui` leaves out step 3. `--only Class/method,Class/method` runs just those UI tests
 * (and skips step 1), to recheck failures. UI tests run on every device even after one fails,
 * and the last line names the failures: `IOS_VERIFY_UI_FAILURES {"<device>": ["Class/method"]}`,
 * with "*" when a run failed without naming tests. Build output stays out of the repo, because
 * this folder may sync to iCloud.
 */
import { writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { claimRun } from './verify/claim.mjs';
import { git, readSources } from './verify/changes.mjs';
import { digest, hostedResult, overflowFor, unchanged } from './verify/overflow.mjs';
import { resolve } from 'node:path';
import { buildForTesting, cacheFor, environmentFingerprint, runDealKit, runUiTests, shutdownSimulator, simulatorId, simulatorProblem, startServer, takeHeavyLock, verifierObserver } from './verify/ios.mjs';
import { DEVICES, indexUiTests } from './verify/select.mjs';

const root = resolve(import.meta.dirname, '..');
const { dir: cache, port } = cacheFor(root);
const skipUi = process.argv.includes('--skip-ui');
const onlyIndex = process.argv.indexOf('--only');
const onlyTests = onlyIndex >= 0 ? (process.argv[onlyIndex + 1] ?? '').split(',').filter(Boolean) : [];
const step = (title) => console.log(`\n=== ${title}`);
const echo = (output) => process.stdout.write(output);

const observer = verifierObserver();
const evidence = { tier: 'ios', steps: [], uiTests: {}, failures: {} };
let claim, overflow, plan;
const record = (name, fields = {}) => evidence.steps.push({ name, ok: true, ...fields });
const receipt = process.env.GITHUB_ACTIONS === 'true' && process.env.MD_IOS_RECEIPT;
const localOnly = process.argv.includes('--local');
const standalone = !process.env.AR_WHERE && !process.env.GITHUB_ACTIONS && !process.env.MD_HEAVY_HELD
  && !process.env.AR_HELD && !process.env.DEAL_VERIFY_PORT && !process.env.MD_KEEP_SIMULATOR;
if (receipt || standalone) {
  // A standalone copy without .git (for example the sandbox checkout) remains local.
  let head;
  try { head = git(root, 'rev-parse', 'HEAD'); } catch { /* no Git identity */ }
  if (head && unchanged(root, head)) {
    const tree = git(root, 'rev-parse', 'HEAD^{tree}');
    const tests = onlyTests.length ? onlyTests : Object.keys(indexUiTests(readSources(root).uiTestFiles)).sort();
    plan = { tier: 'ios', dealkit: !onlyTests.length, ui: skipUi ? null : { phone: tests, pad: tests } };
    const planKey = JSON.stringify(plan);
    Object.assign(evidence, { head, tree, base: head, selection: digest(planKey) });
    if (!receipt) {
      const state = process.env.MD_VERIFY_STATE ?? resolve(homedir(), 'Library/Application Support/MonopolyDealVerify');
      claim = await claimRun(state, ['ios', head, tree, planKey, environmentFingerprint(), localOnly], { log: console.log });
      if (claim.joined) report(claim.joined, claim.joined.code);
    }
    overflow = await overflowFor({ checkout: root, head, tree, plan, planKey, log: console.log, localOnly,
      flags: { base: head, ios: true, only: onlyTests, skipUi, also: [] } });
  }
}
function finish(code, summary = evidence) {
  if (code === 0 && evidence.head && !unchanged(root, evidence.head)) {
    console.error('Checkout changed during verification');
    summary = { ...summary, infra: true, reason: 'Checkout changed during verification' };
    code = 2;
  }
  overflow?.finish(code === 0);
  const result = { ...summary, ok: code === 0, code };
  if (receipt) writeFileSync(receipt, JSON.stringify(result));
  claim?.publish?.(result);
  if (!code) {
    console.log('ios:verify passed.');
    observer.finish({ ok: true }, 'exit');
  }
  process.exit(code);
}
function report(summary, code) {
  if (summary.route?.run) console.log('Hosted verification: https://github.com/EricCora/monopolyDeal/actions/runs/' + summary.route.run);
  if (Object.keys(summary.failures ?? {}).length) console.log('IOS_VERIFY_UI_FAILURES ' + JSON.stringify(summary.failures));
  if (!summary.ok) console.error(summary.reason ?? 'ios:verify failed.');
  finish(code, summary);
}
let acquired;
try { acquired = await takeHeavyLock({ task: 'ios:verify' }, { observer, overflow }); }
catch (error) { console.error(error.message); finish(2, { ...evidence, infra: true, reason: error.message }); }
if (acquired?.remote) {
  const summary = hostedResult(acquired.remote, { payload: overflow.payload, head: evidence.head, plan, checkout: root });
  report(summary, summary.ok ? 0 : summary.deferred ? 75 : summary.infra ? 2 : 1);
}
if (!acquired) {
  console.log('\nios:verify did not run: another heavy job held the Mac.');
  finish(75, { ...evidence, deferred: 'heavy_lock_busy' });
}

step('Starting a room server');
const server = await startServer(root, Number(process.env.DEAL_VERIFY_PORT ?? port));

record('room server');
if (onlyTests.length === 0) {
  step('Swift package tests');
  const dealkit = runDealKit(root, cache, server.url, { log: echo });
  console.log(`(${dealkit.seconds} s)`);
  if (dealkit.ok && !dealkit.tests) {
    observer.finish({ infra: true });
    console.error('DealKit produced no test results.');
    finish(2);
  }
  record('DealKit Swift tests', { tests: dealkit.tests, ok: dealkit.ok });
  if (!dealkit.ok) {
    observer.finish({ ok: false }, 'exit');
    console.error('\nFAILED: swift test');
    finish(dealkit.status ?? 1);
  }
}

step('App build');
const build = buildForTesting(root, cache, { log: echo });
console.log(`(${build.seconds} s)`);
record('app build (for testing)', { ok: build.ok });
if (!build.ok) {
  observer.finish({ ok: false }, 'exit');
  console.error('\nFAILED: xcodebuild build-for-testing');
  finish(build.status ?? 1);
}

if (skipUi) {
  console.log('\nSkipped: UI tests (--skip-ui).');
} else {
  step('UI tests');
  const problem = simulatorProblem(root);
  if (problem) {
    observer.finish({ infra: true });
    console.error(`\n${problem}\nThen run this again. \`npm run ios:verify -- --skip-ui\` skips the UI tests.`);
    finish(1);
  }
  const failures = {};
  for (const device of Object.values(DEVICES)) {
    console.log(`\n--- ${device}`);
    const run = runUiTests({ checkout: root, cache, device, tests: onlyTests.length ? onlyTests : 'all', serverUrl: server.url, log: echo });
    evidence.uiTests[device] = run.results;
    record('UI tests on ' + device, { ok: run.ok });
    observer.ui(run.results, onlyTests);
    console.log(`(${run.seconds} s, simulator ready in ${run.bootSeconds} s)`);
    for (const [test, r] of Object.entries(run.results).sort((a, b) => b[1].seconds - a[1].seconds)) console.log(`   ${String(r.seconds).padStart(6)} s  ${r.result.padEnd(7)} ${test}`);
    if (run.failed.length) {
      failures[device] = run.failed;
      console.error(`\nFAILED on ${device}: ${run.failed.join(', ')}`);
    }
  }
  if (!process.env.MD_KEEP_SIMULATOR) for (const device of Object.values(DEVICES)) shutdownSimulator(simulatorId(device).udid);
  if (Object.keys(failures).length) {
    observer.finish({ ok: false }, 'exit');
    evidence.failures = failures;
    server.stop();
    console.log(`\nIOS_VERIFY_UI_FAILURES ${JSON.stringify(failures)}`);
    finish(1);
  }
}

server.stop();
finish(0);
