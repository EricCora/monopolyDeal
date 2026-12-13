// Local measurements only. Never upload the run log or execute historical code.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEVICES, plan, withRequests } from './select.mjs';
import { inputAt } from './plan-diff.mjs';

export function stats(runs) {
  const tiers = {};
  for (const r of runs) {
    const t = tiers[r.tier] ??= { runs: 0, passed: 0, seconds: 0, failedAt: {}, failedCases: {} };
    t.runs++;
    if (r.ok) t.passed++;
    t.seconds = Math.round((t.seconds + r.seconds) * 10) / 10;
    if (r.ok) continue;
    const stage = r.steps?.find(s => !s.ok)?.name ?? r.reason?.split(':')[0] ?? 'unknown';
    t.failedAt[stage] = (t.failedAt[stage] ?? 0) + 1;
    for (const [device, tests] of Object.entries(r.failures ?? {})) {
      for (const name of tests) {
        const label = device + ' | ' + name;
        t.failedCases[label] = (t.failedCases[label] ?? 0) + 1;
      }
    }
  }
  return tiers;
}

/** Would this plan exercise a previously failed check? No claim that the test would still fail. */
export function compareFailure(record, selected) {
  const prior = JSON.parse(record.plan);
  const also = record.also ?? Object.entries(prior.requiredUi ?? {}).flatMap(([d, tests]) => tests.map(t => d + '|' + t));
  const requested = withRequests(selected, { also, full: record.full });
  const checks = [];
  const check = (name, automatic, pinned = false) => checks.push({ name, automatic, pinned, covered: automatic || pinned });
  for (const [device, names] of Object.entries(record.failures ?? {})) {
    for (const name of names) {
      const kind = Object.keys(DEVICES).find(k => DEVICES[k] === device);
      if (device === 'dealkit') check('DealKit | ' + name, selected.dealkit, requested.dealkit && !selected.dealkit);
      else if (kind && name !== '*') check(device + ' | ' + name, Boolean(selected.ui?.[kind]?.includes(name)),
        Boolean(requested.ui?.[kind]?.includes(name) && !selected.ui?.[kind]?.includes(name)));
      else check(device + ' | ' + name, false);
    }
  }
  if (!checks.length) {
    const failed = record.steps?.find(s => !s.ok)?.name;
    if (failed === 'replay') check('replay', selected.replay, requested.replay && !selected.replay);
    else if (['native', 'docs'].includes(failed)) check(failed, selected.preflight === failed);
    else if (failed === 'quality' || record.reason === 'npm run quality failed') check('web quality', selected.preflight === 'quality', selected.preflight !== 'quality' && requested.preflight === 'quality');
    else if (record.reason === 'The app or its UI tests did not build') check('app build', Boolean(selected.ui));
    else if (failed?.startsWith('plan diff')) check('plan diff', selected.planDiff);
    else if (failed?.startsWith('the runner')) check('runner self-test', selected.runnerCheck);
    else checks.push({ name: record.reason ?? 'no failure detail', unknown: true });
  }
  return checks;
}

export function replayFailures(cwd, entries) {
  const cache = new Map();
  const results = [];
  for (const [key, record] of entries) {
    if (record.ok) continue;
    const [tree, base] = key.split(':');
    try {
      if (![tree, base].every(s => /^[a-f0-9]{40}$/.test(s))) throw Error('invalid record key');
      const selected = plan(inputAt(cwd, base, tree, cache));
      results.push({ tree, base, checks: compareFailure(record, selected) });
    } catch (error) {
      results.push({ tree, base, error: error.message });
    }
  }
  return results;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const file = join(process.env.MD_VERIFY_STATE ?? join(homedir(), 'Library/Application Support/MonopolyDealVerify'), 'runs.json');
  const time = (flag, fallback) => {
    const i = process.argv.indexOf(flag);
    if (i < 0) return fallback;
    const value = Date.parse(process.argv[i + 1]);
    if (!Number.isFinite(value)) throw Error('Expected ' + flag + ' YYYY-MM-DD or an ISO timestamp');
    return value;
  };
  const since = time('--since', 0), until = time('--until', Infinity);
  if (until <= since) throw Error('Expected --until later than --since');
  const runs = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const entries = Object.entries(runs).filter(([, r]) => Date.parse(r.at) >= since && Date.parse(r.at) < until && r.tier !== 'none');
  const report = { records: entries.length, tiers: stats(entries.map(([, r]) => r)) };
  if (process.argv.includes('--replay')) {
    report.failures = replayFailures(process.cwd(), entries);
    const checks = report.failures.flatMap(r => r.checks ?? []);
    report.coverage = { checks: checks.length, automatic: checks.filter(c => c.automatic).length,
      pinnedOnly: checks.filter(c => !c.automatic && c.pinned).length, missed: checks.filter(c => c.covered === false).length,
      unknown: checks.filter(c => c.unknown).length,
      unreadable: report.failures.filter(r => r.error).length };
    if (report.coverage.missed || report.coverage.unknown || report.coverage.unreadable || !checks.length) process.exitCode = 1;
  }
  console.log(JSON.stringify(report, null, 2));
}
