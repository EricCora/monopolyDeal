// Portable checks shared by the foreground verifier and Linux CI.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { changesSince } from './changes.mjs';
import { preflightFor } from './select.mjs';

export function preflightCommand(preflight, checkout, base) {
  if (preflight === 'docs') return ['run', 'verify:docs', '--', checkout, base];
  if (preflight === 'native') return ['run', 'test', '--', 'src/test/verify-select.test.ts', 'src/test/verify-scope.test.ts', 'src/test/verify-policy.test.ts'];
  if (preflight === 'quality') return ['run', 'quality'];
  throw Error('Unknown preflight: ' + preflight);
}

/** Check the changed lines of prose. Existing examples and external links are outside this check. */
export function checkDocs(checkout, base) {
  const changes = changesSince(checkout, base);
  if (preflightFor(changes) !== 'docs') throw Error('Expected a documentation-only diff');
  const errors = [];
  for (const { file, lines, deleted } of changes) {
    if (deleted) continue;
    const path = join(checkout, file);
    const text = readFileSync(path, 'utf8');
    if (!text.trim() || text.includes('\0')) errors.push(file + ' is empty or binary');
    const changed = new Set(lines);
    let fence;
    text.split('\n').forEach((line, i) => {
      const marker = /^\s{0,3}(\x60{3,}|~{3,})/.exec(line)?.[1];
      if (marker && !fence) { fence = marker; return; }
      if (fence) { if (marker?.startsWith(fence)) fence = undefined; return; }
      if (!changed.has(i + 1)) return;
      const where = file + ':' + (i + 1);
      if (/^(?:<{7}|={7}|>{7})(?:\s|$)/.test(line)) errors.push(where + ' unresolved conflict');
      for (const [, link] of line.replace(/\x60[^\x60]*\x60/g, '').matchAll(/\]\(<?([^)<>\s?#]+)/g)) {
        if (/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(link)) continue;
        const target = resolve(dirname(path), decodeURIComponent(link));
        if (relative(checkout, target).startsWith('..') || !existsSync(target)) errors.push(where + ' missing local link ' + link);
      }
    });
    if (fence) errors.push(file + ' unclosed code fence');
  }
  if (errors.length) throw Error(errors.join('\n'));
  console.log('Documentation checked. Changed files: ' + changes.length);
}

export function ciPreflight(checkout, base) {
  if (!/^[a-f0-9]{40}$/.test(base ?? '') || /^0+$/.test(base)) return 'quality';
  try {
    const scope = preflightFor(changesSince(checkout, base));
    return scope === 'none' ? 'quality' : scope;
  } catch { return 'quality'; } // Missing or ambiguous history must never reduce CI.
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [mode, checkout, base] = process.argv.slice(2);
  if (mode === '--docs') checkDocs(resolve(checkout), base);
  else if (mode === '--ci') {
    const cwd = process.cwd();
    const scope = ciPreflight(cwd, process.env.CI_BASE);
    console.log('CI preflight: ' + scope);
    const lane = process.argv[3];
    if (lane && !['static', 'test-1', 'test-2', 'test-3'].includes(lane)) throw Error('Invalid CI lane');
    if (scope !== 'quality' && lane && lane !== 'static') process.exit(0);
    const npm = args => {
      const result = spawnSync('npm', args, { stdio: 'inherit' });
      if (result.status !== 0) process.exit(result.status ?? 1);
    };
    if (scope !== 'docs') npm(['ci']);
    const command = preflightCommand(scope, cwd, process.env.CI_BASE);
    if (scope === 'quality' && lane) command.push('--', lane);
    npm(command);
    if (scope === 'quality' && (!lane || lane === 'static')) npm(['run', 'replay:verify']);
  } else throw Error('Expected --docs or --ci');
}
