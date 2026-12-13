// Reads what changed in a checkout, for select.mjs. Kept apart from select.mjs so that stays pure.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const rawGit = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
export const git = (cwd, ...args) => rawGit(cwd, ...args).trim();

/** Parses `git diff -U0` into the changed lines of each file, as numbered in the new version. */
export function parseDiff(diff) {
  const files = new Map();
  let current = null;
  for (const line of diff.split('\n')) {
    const header = /^diff --git a\/(.+) b\/\1$/.exec(line);
    if (line.startsWith('diff --git ') && !header) throw Error('Cannot safely read path: ' + line);
    if (header) { current = { file: header[1], lines: [], deleted: false }; files.set(current.file, current); continue; }
    if (!current) continue;
    if (line.startsWith('deleted file mode')) current.deleted = true;
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (hunk) {
      const start = Number(hunk[1]);
      const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
      // A pure deletion (count 0) is placed at the line after it, in the new file.
      if (count === 0) current.lines.push(Math.max(start, 1));
      for (let n = 0; n < count; n += 1) current.lines.push(start + n);
    }
  }
  return [...files.values()];
}

/** The branch point with master: what this checkout's change is measured against. */
export function baseOf(cwd, base) {
  if (base) return git(cwd, 'rev-parse', base);
  for (const ref of ['origin/master', 'master']) {
    try { return git(cwd, 'merge-base', 'HEAD', ref); } catch { /* try the next */ }
  }
  throw new Error('No master to compare with; pass --base.');
}

/** Folders that are never part of a change: a report's files (.feedback) and AgentRunner's results (.ar). */
export const notPartOfAChange = (file) => /^\.(feedback|ar)\//.test(file);

/** Keep the deleted path of a rename. Otherwise code moved into docs looks like prose. */
export function diffBetween(cwd, base, head) {
  const refs = head ? [base, head] : [base, '--', '.', ':!.feedback', ':!.ar'];
  return parseDiff(rawGit(cwd, '-c', 'core.quotePath=false', 'diff', '-U0', '--no-renames', '--no-color', '--no-ext-diff', ...refs));
}

/** Committed and uncommitted changes since `base`, plus untracked files. */
export function changesSince(cwd, base) {
  const changes = diffBetween(cwd, base);
  const untracked = rawGit(cwd, 'ls-files', '-z', '--others', '--exclude-standard').split('\0').filter((f) => f && !notPartOfAChange(f));
  for (const file of untracked) {
    const n = readFileSync(join(cwd, file), 'utf8').split('\n').length;
    changes.push({ file, lines: Array.from({ length: n }, (_, i) => i + 1), deleted: false });
  }
  return changes;
}

function swiftFiles(dir, root) {
  if (!existsSync(dir)) return {};
  const out = {};
  const walk = (d) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (entry.name.endsWith('.swift')) out[relative(root, p)] = readFileSync(p, 'utf8');
    }
  };
  walk(dir);
  return out;
}

/** The app's Swift sources and its UI tests, as they are in the checkout now. */
export function readSources(cwd) {
  return {
    appSources: swiftFiles(join(cwd, 'apps/ios/App'), cwd),
    uiTestFiles: swiftFiles(join(cwd, 'apps/ios/AppUITests'), cwd),
  };
}

/** The changed app and UI test files as they were at `base`, to tell new declarations from changed ones. */
export function baseSourcesFor(cwd, base, changes) {
  const out = {};
  for (const { file } of changes) {
    if (!/^apps\/ios\/(App|AppUITests)\/.*\.swift$/.test(file)) continue;
    if (git(cwd, 'ls-tree', '--name-only', base, '--', file)) out[file] = rawGit(cwd, 'show', `${base}:${file}`);
  }
  return out;
}
