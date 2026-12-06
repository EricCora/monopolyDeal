#!/usr/bin/env node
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
import { git, parseDiff } from './changes.mjs';

/** The app's Swift sources and UI tests as they were at a commit, read from git. */
export function sourcesAt(cwd, commit) {
  const files = git(cwd, 'ls-tree', '-r', '--name-only', commit, '--', 'apps/ios/App', 'apps/ios/AppUITests').split('\n').filter((f) => f.endsWith('.swift'));
  const appSources = {};
  const uiTestFiles = {};
  for (const file of files) (file.startsWith('apps/ios/App/') ? appSources : uiTestFiles)[file] = show(cwd, commit, file);
  return { appSources, uiTestFiles };
}

function show(cwd, commit, file) {
  return execFileSync('git', ['-C', cwd, 'show', `${commit}:${file}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

/** What a plan amounts to, for comparing: the tier, DealKit, and the UI tests on each device. */
export function summarize(plan) {
  const all = plan.allTests?.length ?? 0;
  const count = (tests) => (tests ? (tests.length === all ? `all ${all}` : String(tests.length)) : '0');
  return {
    tier: plan.tier,
    dealkit: Boolean(plan.dealkit),
    phone: plan.ui?.phone ?? [],
    pad: plan.ui?.pad ?? [],
    text: `${plan.tier}${plan.dealkit ? ' + DealKit' : ''}, iPhone ${count(plan.ui?.phone)}, iPad ${count(plan.ui?.pad)}`,
  };
}

/** How two summaries differ, in words, or null when they choose the same checks. */
export function difference(before, after) {
  const same = (a, b) => a.length === b.length && a.every((t, i) => t === b[i]);
  if (before.tier === after.tier && before.dealkit === after.dealkit && same(before.phone, after.phone) && same(before.pad, after.pad)) return null;
  const moved = (a, b) => ({ added: b.filter((t) => !a.includes(t)), dropped: a.filter((t) => !b.includes(t)) });
  const describe = (device, { added, dropped }) => [
    added.length ? `${device} +${added.length}` : '',
    dropped.length ? `${device} -${dropped.length}` : '',
  ].filter(Boolean).join(', ');
  const detail = [describe('iPhone', moved(before.phone, after.phone)), describe('iPad', moved(before.pad, after.pad))].filter(Boolean).join('; ');
  return `${before.text}  →  ${after.text}${detail ? `  (${detail})` : ''}`;
}

/** A commit that changed files must get at least `quality`. */
export const problem = (changes, after) => (changes.length && (after.tier === 'none' || !after.tier) ? 'no checks for a change' : null);

/**
 * Plans for the last `count` first-parent commits of `base`, under `oldPlan` and `newPlan`.
 * @returns {{ rows: { sha: string, subject: string, change: string|null, problem: string|null }[], failed: boolean }}
 */
export function compareHistory({ cwd, base, count, oldPlan, newPlan }) {
  const commits = git(cwd, 'log', '--first-parent', `-${count}`, '--format=%H%x09%s', base).split('\n').filter(Boolean);
  const rows = [];
  let failed = false;
  for (const line of commits) {
    const [sha, subject] = line.split('\t');
    let parent;
    try { parent = git(cwd, 'rev-parse', `${sha}^1`); } catch { continue; } // the first commit
    const changes = parseDiff(git(cwd, 'diff', '-U0', '--no-color', '--no-ext-diff', parent, sha));
    const sources = sourcesAt(cwd, sha);
    const baseSources = {};
    for (const { file } of changes) {
      if (!file.startsWith('apps/ios/App/') || !file.endsWith('.swift')) continue;
      try { baseSources[file] = show(cwd, parent, file); } catch { /* new in this commit */ }
    }
    const input = { changes, ...sources, baseSources };
    let after;
    try { after = summarize(newPlan(input)); } catch (error) {
      rows.push({ sha, subject, change: null, problem: `the new rules threw: ${error.message}` });
      failed = true;
      continue;
    }
    let before;
    try { before = summarize(oldPlan(input)); } catch (error) { before = { tier: 'error', dealkit: false, phone: [], pad: [], text: `old rules threw (${error.message})` }; }
    const issue = problem(changes, after);
    if (issue) failed = true;
    rows.push({ sha, subject, change: difference(before, after), problem: issue });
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
  // The base's selector, loaded from git: select.mjs imports nothing, so one file is enough.
  const dir = mkdtempSync(join(tmpdir(), 'plan-diff-'));
  try {
    const oldFile = join(dir, 'select-at-base.mjs');
    writeFileSync(oldFile, show(checkout, base, 'scripts/verify/select.mjs'));
    const { plan: oldPlan } = await import(pathToFileURL(oldFile).href);
    const { plan: newPlan } = await import(pathToFileURL(join(tools, 'scripts/verify/select.mjs')).href);
    const { rows, failed } = compareHistory({ cwd: checkout, base, count, oldPlan, newPlan });
    const changed = rows.filter((r) => r.change);
    console.log(`Plans for the last ${rows.length} commits on ${base.slice(0, 9)}: ${changed.length} change under the new rules.`);
    for (const r of rows) if (r.change || r.problem) console.log(`  ${r.sha.slice(0, 9)} ${r.subject.slice(0, 60)}\n      ${r.problem ? `PROBLEM: ${r.problem}` : r.change}`);
    console.log(failed ? 'FAIL  plan diff: the new rules broke on a real commit' : 'PASS  plan diff');
    process.exit(failed ? 1 : 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
