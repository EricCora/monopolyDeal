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
import { resolve } from 'node:path';
import { buildForTesting, cacheFor, runDealKit, runUiTests, shutdownSimulator, simulatorId, simulatorProblem, startServer, takeHeavyLock, verifierObserver } from './verify/ios.mjs';
import { DEVICES } from './verify/select.mjs';

const root = resolve(import.meta.dirname, '..');
const { dir: cache, port } = cacheFor(root);
const skipUi = process.argv.includes('--skip-ui');
const onlyIndex = process.argv.indexOf('--only');
const onlyTests = onlyIndex >= 0 ? (process.argv[onlyIndex + 1] ?? '').split(',').filter(Boolean) : [];
const step = (title) => console.log(`\n=== ${title}`);
const echo = (output) => process.stdout.write(output);

const observer = verifierObserver();
if (!(await takeHeavyLock({ task: 'ios:verify' }, { observer }))) {
  // Not run yet (EX_TEMPFAIL, as `ar lock --wait-min` uses): a busy Mac is never a pass or a failure.
  console.log('\nios:verify did not run: another heavy job held the Mac.');
  process.exit(75);
}

step('Starting a room server');
const server = await startServer(root, Number(process.env.DEAL_VERIFY_PORT ?? port));

let unverified = false;
if (onlyTests.length === 0) {
  step('Swift package tests');
  const dealkit = runDealKit(root, cache, server.url, { log: echo });
  console.log(`(${dealkit.seconds} s)`);
  unverified = dealkit.ok && !dealkit.tests;
  if (!dealkit.ok) {
    observer.finish({ ok: false }, 'exit');
    console.error('\nFAILED: swift test');
    process.exit(dealkit.status ?? 1);
  }
}

step('App build');
const build = buildForTesting(root, cache, { log: echo });
console.log(`(${build.seconds} s)`);
if (!build.ok) {
  observer.finish({ ok: false }, 'exit');
  console.error('\nFAILED: xcodebuild build-for-testing');
  process.exit(build.status ?? 1);
}

if (skipUi) {
  console.log('\nSkipped: UI tests (--skip-ui).');
} else {
  step('UI tests');
  const problem = simulatorProblem(root);
  if (problem) {
    observer.finish({ infra: true });
    console.error(`\n${problem}\nThen run this again. \`npm run ios:verify -- --skip-ui\` skips the UI tests.`);
    process.exit(1);
  }
  const failures = {};
  for (const device of Object.values(DEVICES)) {
    console.log(`\n--- ${device}`);
    const run = runUiTests({ checkout: root, cache, device, tests: onlyTests.length ? onlyTests : 'all', serverUrl: server.url, log: echo });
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
    server.stop();
    console.log(`\nIOS_VERIFY_UI_FAILURES ${JSON.stringify(failures)}`);
    process.exit(1);
  }
}

server.stop();
console.log('\nios:verify passed.');
observer.finish(unverified ? {} : { ok: true }, 'exit');
process.exit(0);
