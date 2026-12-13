// Local scheduler integration. Never import project code into AgentRunner's trusted
// worker or forward environment variables, working files or command lines to CI.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { verificationToolchain } from './ios.mjs';
import { git, readSources } from './changes.mjs';
import { DEVICES, indexUiTests, RUNNER_SELF_TESTS } from './select.mjs';

export const digest = input => createHash('sha256').update(input).digest('hex');
export const repository = 'EricCora/monopolyDeal';
const testName = /^[A-Za-z_]\w*\/test\w+$/;
const revision = /^[a-f0-9]{40}$/;
export function argumentsFor({ base, full, only, device, also, ios, skipUi }) {
  if (typeof base !== 'string' || !revision.test(base) || !Array.isArray(only) || !Array.isArray(also)
      || [full, ios, skipUi].some(flag => flag !== undefined && typeof flag !== 'boolean')
      || (device !== undefined && (typeof device !== 'string' || !Object.hasOwn(DEVICES, device)))
      || !only.every(t => typeof t === 'string' && testName.test(t))
      || !also.every(t => {
        if (typeof t !== 'string') return false;
        if (t === 'dealkit' || testName.test(t)) return true;
        const parts = t.split('|');
        return parts.length === 2 && Object.values(DEVICES).includes(parts[0]) && testName.test(parts[1]);
      })) throw Error('Unsupported verification input');
  const args = ios ? ['scripts/ios_verify.mjs'] : ['scripts/verify/run.mjs', '--force', '--base', base];
  if (full) args.push('--full');
  if (only.length) args.push('--only', only.join(','));
  if (device) args.push('--device', device);
  if (also.length) args.push('--also', also.join(','));
  if (skipUi) args.push('--skip-ui');
  return args;
}

export async function overflowFor({ checkout, head, tree, plan, planKey, flags, log, localOnly }) {
  if (localOnly || process.env.GITHUB_ACTIONS || process.env.AR_WHERE || process.env.MD_HEAVY_HELD
      || process.env.AR_HELD || process.env.MD_SIMCTL || process.env.MD_KEEP_SIMULATOR || process.env.DEAL_VERIFY_PORT) return;
  const file = process.env.AR_LOCK_MODULE ?? join(homedir(), 'Library/Application Support/AgentRunner/bin/lock.mjs');
  if (!existsSync(file)) return;
  const locks = await import(pathToFileURL(file).href);
  if (!locks.projectOverflow) return;
  try { argumentsFor(flags); } catch { return; }
  const devices = Object.entries(plan.ui ?? {}).filter(([, tests]) => tests.length).map(([kind]) => DEVICES[kind]);
  let toolchain;
  try { toolchain = verificationToolchain(devices); } catch { return; }
  const payload = { tree, plan: digest(planKey), flags, toolchain };
  const task = flags.ios ? 'ios:verify' : 'verify:' + plan.tier;
  const scheduler = await locks.projectOverflow({ checkout, repo: repository, task, sha: head, payload }, log);
  if (!scheduler) return;
  return { ...scheduler, payload };
}

// Check the selected tests here as well as in CI. A GitHub green check alone
// cannot replace the verifier's result. Never use an unchecked baseline exception.
export function hostedResult(outcome, { payload, head, plan, requiredUi = {}, checkout, index }) {
  const route = { backend: 'github-public', run: outcome.id, queue: outcome.queue, work: outcome.work };
  const error = reason => ({ ok: false, infra: true, route, reason });
  if (outcome.state === 'pending') return { ...error(outcome.reason), deferred: 'remote_pending' };
  if (outcome.state === 'cancelled') return { ...error('Hosted verification was cancelled'), cancelled: true };
  const receipt = outcome.receipt, summary = receipt?.summary;
  if (!summary || !Number.isSafeInteger(outcome.id) || outcome.id <= 0
      || receipt.sha !== head || receipt.run !== outcome.id || receipt.selection !== payload.plan
      || (Object.hasOwn(summary, 'selection') && summary.selection !== receipt.selection)
      || JSON.stringify(receipt.toolchain) !== JSON.stringify(payload.toolchain)
      || summary.tree !== payload.tree || summary.base !== payload.flags.base || summary.head !== head
      || summary.tier !== plan.tier || typeof summary.ok !== 'boolean' || summary.reused
      || outcome.state !== (summary.ok ? 'passed' : 'failed')) return error('Hosted result does not match the requested verification');
  if (!summary.ok) return { ...summary, route };
  const devices = Object.entries(plan.ui ?? {}).filter(([, tests]) => tests.length);
  const step = name => summary.steps.find(s => s.name === name);
  const provenBaseline = (name, test) => {
    const known = summary.preExisting?.[name], failed = step('the same tests on master, ' + name)?.failed;
    return !payload.flags.ios && !payload.flags.only.length && !requiredUi[name]?.includes(test)
      && Array.isArray(known) && known.includes(test) && Array.isArray(failed) && failed.includes(test);
  };
  if (summary.infra || summary.cancelled || summary.deferred || !Array.isArray(summary.steps)
      || !summary.failures || typeof summary.failures !== 'object' || Array.isArray(summary.failures)
      || Object.keys(summary.failures).length || summary.steps.some(s => typeof s?.name !== 'string' || s.skipped)
      || new Set(summary.steps.map(s => s.name)).size !== summary.steps.length) return error('Inconsistent hosted verification');
  for (const s of summary.steps) {
    if (s.ok === true) continue;
    const device = devices.find(([kind]) => s.name === 'UI tests on ' + DEVICES[kind]);
    if (s.ok !== false || !device || !Array.isArray(s.failed) || !s.failed.length
        || !s.failed.every(t => device[1].includes(t) && provenBaseline(DEVICES[device[0]], t)
          && summary.uiTests?.[DEVICES[device[0]]]?.[t]?.result === 'Failed')) return error('Unresolved hosted failure');
  }
  if ((!payload.flags.ios && !payload.flags.only.length && ((plan.preflight !== 'none' && !step(plan.preflight ?? 'quality'))
       || (plan.replay && !step('replay')) || (plan.planDiff && !summary.steps.some(s => s.name.startsWith('plan diff (')))))
      || !step('room server') || (plan.dealkit && !summary.steps.some(s => /^DealKit Swift tests/.test(s.name) && Number.isSafeInteger(s.tests) && s.tests > 0))
      || ((devices.length || payload.flags.ios) && !step('app build (for testing)'))) return error('Missing required verification steps');
  const testsByName = index ?? indexUiTests(readSources(checkout).uiTestFiles);
  for (const [kind, tests] of devices) {
    const name = DEVICES[kind];
    const results = summary.uiTests?.[name];
    if (!results || !step('UI tests on ' + name) || !tests.some(t => !RUNNER_SELF_TESTS.includes(t) && results[t]?.result === 'Passed'))
      return error('Missing simulator evidence for ' + name);
    if (tests.some(t => RUNNER_SELF_TESTS.includes(t)) && !step("the runner's check on itself, " + name))
      return error('Missing runner self-test');
    for (const t of tests) {
      if (RUNNER_SELF_TESTS.includes(t)) continue;
      const status = results[t]?.result;
      if (status === 'Passed') continue;
      if (!requiredUi[name]?.includes(t)) {
        if (status === 'Skipped' && testsByName[t]?.device && testsByName[t].device !== kind) continue;
        if (status === 'Failed' && provenBaseline(name, t)) continue;
      }
      return error('Missing or unsuccessful required test ' + t + ' on ' + name);
    }
  }
  return { ...summary, route };
}

export function unchanged(checkout, head) {
  return git(checkout, 'rev-parse', 'HEAD') === head
    && !git(checkout, 'status', '--porcelain', '--', '.', ':!.ar', ':!.feedback');
}
