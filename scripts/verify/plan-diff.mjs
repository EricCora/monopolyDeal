/**
 * The selector's own check: what it would choose for the last N master commits, under the base's rules and
 * under this checkout's, with every plan that changed listed. A selector change is tested by its output.
 *
 *   node scripts/verify/plan-diff.mjs [--base <ref>] [--count 50] [--checkout <dir>]
 *
 * Fails (exit 1) when the new rules throw on a real commit, or give a commit that changed files no checks at
 * all. A plan that only changed is not a failure: it is listed for the reader (and the reviewer) to judge.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { git, diffBetween, baseSourcesFor } from './changes.mjs';

/** The app's Swift sources and UI tests as they were at a commit, read from git. */
export function sourcesAt(cwd, commit, cache = new Map()) {
  // Most files are identical across commits. Read each blob only once during a replay.
  const files = git(cwd, '-c', 'core.quotePath=false', 'ls-tree', '-r', commit, '--', 'apps/ios/App', 'apps/ios/AppUITests');
  const appSources = {};
  const uiTestFiles = {};
  for (const line of files.split('\n')) {
    const [entry, file] = line.split('\t');
    if (!file?.endsWith('.swift')) continue;
    const hash = entry.split(' ')[2];
    if (!cache.has(hash)) cache.set(hash, show(cwd, commit, file));
    (file.startsWith('apps/ios/App/') ? appSources : uiTestFiles)[file] = cache.get(hash);
  }
  return { appSources, uiTestFiles };
}

export function inputAt(cwd, parent, sha, cache) {
  const changes = diffBetween(cwd, parent, sha);
  return { changes, ...sourcesAt(cwd, sha, cache), baseSources: baseSourcesFor(cwd, parent, changes) };
}

function show(cwd, commit, file) {
  return execFileSync('git', ['-C', cwd, 'show', `${commit}:${file}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

/** What a plan amounts to, for comparing: the tier, DealKit, and the UI tests on each device. */
export function summarize(plan) {
  const all = plan.allTests?.length ?? 0;
  const preflight = plan.preflight ?? (plan.tier === 'none' ? 'none' : 'quality');
  const count = (tests) => (tests ? (tests.length === all && plan.allTests.every(t => tests.includes(t)) ? `all ${all}` : String(tests.length)) : '0');
  return {
    tier: plan.tier, preflight, replay: Boolean(plan.replay),
    required: plan.required ?? { phone: [], pad: [] },
    dealkit: Boolean(plan.dealkit),
    phone: plan.ui?.phone ?? [],
    pad: plan.ui?.pad ?? [],
    text: `${plan.tier}${plan.tier === preflight ? '' : ' + ' + preflight}${plan.replay ? ' + replay' : ''}${plan.dealkit ? ' + DealKit' : ''}, iPhone ${count(plan.ui?.phone)}, iPad ${count(plan.ui?.pad)}`,
  };
}

/** How two summaries differ, in words, or null when they choose the same checks. */
export function difference(before, after) {
  const same = (a, b) => a.length === b.length && a.every((t, i) => t === b[i]);
  const required = !same(before.required.phone, after.required.phone) || !same(before.required.pad, after.required.pad);
  if (!required && before.preflight === after.preflight && before.replay === after.replay && before.tier === after.tier && before.dealkit === after.dealkit && same(before.phone, after.phone) && same(before.pad, after.pad)) return null;
  const moved = (a, b) => ({ added: b.filter((t) => !a.includes(t)), dropped: a.filter((t) => !b.includes(t)) });
  const describe = (device, { added, dropped }) => [
    added.length ? `${device} +${added.length}` : '',
    dropped.length ? `${device} -${dropped.length}` : '',
  ].filter(Boolean).join(', ');
  const detail = [required && 'required cases changed', describe('iPhone', moved(before.phone, after.phone)), describe('iPad', moved(before.pad, after.pad))].filter(Boolean).join('; ');
  return `${before.text}  →  ${after.text}${detail ? `  (${detail})` : ''}`;
}

/** A changed commit must do real work. A required case must be scheduled on that device. */
export function problem(changes, after) {
  if (!changes.length) return null;
  if (!after.tier || after.tier === 'none' || after.preflight === 'none') return 'no checks for a change';
  if (after.preflight === 'native' && !after.phone.length && !after.pad.length) return 'no simulator checks for native changes';
  for (const device of ['phone', 'pad']) {
    const missing = after.required[device].find(t => !after[device].includes(t));
    if (missing) return 'missing required test on ' + device + ': ' + missing;
  }
  return null;
}

/**
 * Plans for the last `count` first-parent commits of `base`, under `oldPlan` and `newPlan`.
 * @returns {{ rows: { sha: string, subject: string, change: string|null, problem: string|null }[], failed: boolean }}
 */
export function compareHistory({ cwd, base, count, oldPlan, newPlan }) {
  const commits = git(cwd, 'log', '--first-parent', `-${count}`, '--format=%H%x09%s', base).split('\n').filter(Boolean);
  const rows = [];
  const cache = new Map();
  let failed = false;
  for (const line of commits) {
    const [sha, subject] = line.split('\t');
    let parent;
    try { parent = git(cwd, 'rev-parse', `${sha}^1`); } catch { continue; } // the first commit
    const input = inputAt(cwd, parent, sha, cache);
    let after;
    try { after = summarize(newPlan(input)); } catch (error) {
      rows.push({ sha, subject, change: null, problem: `the new rules threw: ${error.message}` });
      failed = true;
      continue;
    }
    let before;
    try { before = summarize(oldPlan(input)); } catch (error) { before = { ...summarize({ tier: 'error' }), text: `old rules threw (${error.message})` }; }
    const issue = problem(input.changes, after);
    if (issue) failed = true;
    rows.push({ sha, subject, before, after, change: difference(before, after), problem: issue });
  }
  return { rows, failed };
}

async function main() {
  const argv = process.argv.slice(2);
  const option = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const checkout = resolve(option('--checkout') ?? process.cwd());
  const tools = resolve(import.meta.dirname, '../..');
  const base = git(checkout, 'rev-parse', option('--base') ?? 'origin/master');
  const count = Number(option('--count') ?? 50);
  if (!Number.isSafeInteger(count) || count < 1) throw Error('Expected a positive number of commits');
  // The base's selector, loaded from git: select.mjs imports nothing, so one file is enough.
  const dir = mkdtempSync(join(tmpdir(), 'plan-diff-'));
  try {
    const oldFile = join(dir, 'select-at-base.mjs');
    writeFileSync(oldFile, show(checkout, base, 'scripts/verify/select.mjs'));
    const { plan: oldPlan } = await import(pathToFileURL(oldFile).href);
    const { plan: newPlan } = await import(pathToFileURL(join(tools, 'scripts/verify/select.mjs')).href);
    const { rows, failed } = compareHistory({ cwd: checkout, base, count, oldPlan, newPlan });
    if (!rows.length) throw Error('No comparable commits in history');
    if (option('--json')) writeFileSync(option('--json'), JSON.stringify(rows, null, 2) + '\n');
    const changed = rows.filter((r) => r.change);
    console.log(`Plans for the last ${rows.length} commits on ${base.slice(0, 9)}: ${changed.length} change under the new rules.`);
    for (const side of ['before', 'after']) {
      const plans = rows.map(r => r[side]).filter(Boolean);
      const wide = plans.filter(p => ['broad', 'full'].includes(p.tier)).length;
      const calls = plans.reduce((sum, p) => sum + p.phone.length + p.pad.length, 0);
      console.log('  ' + side + ': ' + wide + ' broad/full, ' + calls + ' scheduled simulator cases');
    }
    for (const r of rows) if (r.change || r.problem) console.log(`  ${r.sha.slice(0, 9)} ${r.subject.slice(0, 60)}\n      ${r.problem ? `PROBLEM: ${r.problem}` : r.change}`);
    console.log(failed ? 'FAIL  plan diff: the new rules broke on a real commit' : 'PASS  plan diff');
    process.exitCode = failed ? 1 : 0;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
