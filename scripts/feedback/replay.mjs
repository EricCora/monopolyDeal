#!/usr/bin/env node
/**
 * Replays a real report through the whole pipeline without production:
 *
 *   node scripts/feedback/replay.mjs <name> --report <report folder> --base <commit> [--port 8795] [--mirror]
 *
 * 1. Makes a test inbox (a local bare git repo) under ~/Library/Caches/MonopolyDealReplay/<name>.
 * 2. Starts the local inbox (scripts/feedback/local-inbox.ts: the same request handling as the Vercel
 *    function) and submits the report's note, screenshot, game and logs to it, as the app's button does.
 * 3. Writes a watcher config with "push": false and that inbox, and runs this checkout's watcher once:
 *    it picks the report up, starts a fix session in its own worktree, verifies, and records the result.
 * 4. Prints the status the phone would show (GET /status) and the timeline from the watcher's log.
 *
 * With --mirror, the watcher works in its own clone whose origin is a local bare mirror with master at <commit>,
 * and push is on: the real rebase, push to master, branch clean-up and build offer all run, against the mirror.
 *
 * Nothing is pushed to GitHub, deployed or installed. Verification state (MD_VERIFY_STATE) is the replay's own.
 */
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const argv = process.argv.slice(2);
const option = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const name = argv[0];
const reportDir = option('--report');
const base = option('--base');
const port = Number(option('--port') ?? 8795);
if (!name || !reportDir || !base) throw new Error('usage: replay.mjs <name> --report <dir> --base <commit>');
const here = resolve(import.meta.dirname, '../..');
const dir = join(homedir(), 'Library/Caches/MonopolyDealReplay', name);
const key = `replay-${name}`;
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim();
const stamp = (...parts) => console.log(new Date().toISOString(), ...parts);

// The session verifies with the base's scripts/verify and the gate with this checkout's. They must match, or the
// gate can't reuse the session's pass and the replay would measure verification twice.
for (const file of ['scripts/verify/select.mjs', 'scripts/verify/run.mjs', 'scripts/verify/ios.mjs', 'scripts/verify/changes.mjs']) {
  let atBase = null;
  try { atBase = execFileSync('git', ['-C', here, 'show', `${base}:${file}`], { encoding: 'utf8' }); } catch { /* missing */ }
  if (atBase !== readFileSync(join(here, file), 'utf8')) throw new Error(`${file} differs between ${base} and this checkout: rebuild the replay base first`);
}
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
execFileSync('git', ['init', '-q', '--bare', '-b', 'main', join(dir, 'remote.git')]);
const seed = join(dir, 'seed');
execFileSync('git', ['clone', '-q', join(dir, 'remote.git'), seed]);
writeFileSync(join(seed, 'index.json'), '{\n  "reports": {}\n}\n');
git(seed, 'add', '.');
git(seed, 'commit', '-qm', 'Test inbox for a replay');
git(seed, 'push', '-q', 'origin', 'main');
rmSync(seed, { recursive: true, force: true });

const server = spawn('node', ['--import', 'tsx/esm', join(here, 'scripts/feedback/local-inbox.ts'), '--remote', join(dir, 'remote.git'), '--key', key, '--port', String(port)], { cwd: here, stdio: ['ignore', 'pipe', 'inherit'] });
process.on('exit', () => server.kill());
const api = `http://127.0.0.1:${port}/api/feedback`;
for (let i = 0; i < 60; i += 1) {
  try { if ((await fetch(`${api}/status`, { headers: { 'X-Report-Key': key } })).ok) break; } catch { /* starting */ }
  await new Promise((r) => setTimeout(r, 500));
}

const original = JSON.parse(readFileSync(join(reportDir, 'report.json'), 'utf8'));
const shot = join(reportDir, 'screenshot.jpg');
const body = { note: original.note, platform: original.platform, meta: original.meta, game: original.game, logs: original.logs, screenshot: existsSync(shot) ? readFileSync(shot).toString('base64') : undefined };
const submitted = await fetch(`${api}/report`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Report-Key': key }, body: JSON.stringify(body) });
const { id } = await submitted.json();
stamp(`submitted ${original.id} as ${id} (HTTP ${submitted.status})`);

const mirror = argv.includes('--mirror');
let repo;
if (mirror) {
  // A stand-in for GitHub: a bare copy of this repo whose master is the replay's base.
  execFileSync('git', ['clone', '-q', '--bare', '--no-tags', here, join(dir, 'origin.git')]);
  git(join(dir, 'origin.git'), 'update-ref', 'refs/heads/master', git(here, 'rev-parse', base));
  repo = join(dir, 'repo');
  execFileSync('git', ['clone', '-q', join(dir, 'origin.git'), repo]);
  if (/github\.com/.test(git(repo, 'remote', 'get-url', 'origin'))) throw new Error('the mirror must not point at GitHub');
  execFileSync('npm', ['ci', '--silent', '--no-audit', '--no-fund'], { cwd: repo });
}
const state = join(dir, 'verify-state');
const config = {
  deviceId: 'replay-no-device', reportKey: key, apiBase: api,
  inbox: join(dir, 'inbox'), inboxRemote: join(dir, 'remote.git'), worktrees: join(homedir(), 'Developer/monopolyDeal-replays', name),
  notify: false, regression: false,
  ...(mirror ? { repo, base: 'origin/master', push: true } : { base, push: false }),
};
writeFileSync(join(dir, 'config.json'), `${JSON.stringify(config, null, 1)}\n`, { mode: 0o600 });
stamp(`watcher starting (one report, ${mirror ? 'pushing to the local mirror' : 'no push'})`);
const started = Date.now();
const watcherLog = join(dir, 'watcher.log');
writeFileSync(watcherLog, '');
const child = spawn('node', [join(here, 'scripts/feedback/watcher.mjs'), '--once', ...(mirror ? [] : ['--no-push'])], {
  cwd: here,
  env: { ...process.env, FEEDBACK_CONFIG: join(dir, 'config.json'), MD_VERIFY_STATE: state },
  stdio: ['ignore', 'pipe', 'pipe'],
});
const stopWatcher = () => child.kill();
process.on('SIGTERM', stopWatcher);
process.on('SIGINT', stopWatcher);
for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => appendFileSync(watcherLog, chunk));
const watcherCode = await new Promise((done, fail) => {
  child.once('close', done);
  child.once('error', fail);
});
process.off('SIGTERM', stopWatcher);
process.off('SIGINT', stopWatcher);
const watchOutput = readFileSync(watcherLog, 'utf8');
const minutes = Math.round((Date.now() - started) / 600) / 100;
stamp(`watcher finished after ${minutes} min (exit ${watcherCode})`);
console.log(watchOutput.split('\n').filter((l) => /^\d{4}-/.test(l)).map((l) => `  ${l.slice(0, 400)}`).join('\n'));
const status = await (await fetch(`${api}/status`, { headers: { 'X-Report-Key': key } })).json();
console.log('\nWhat the phone would show:', JSON.stringify(status.reports[id], null, 1));

// Where the time went, from the watcher's log and the verification record.
const at = (re) => { const line = watchOutput.split('\n').find((l) => re.test(l)); return line ? Date.parse(line.slice(0, 24)) : null; };
const minutesBetween = (a, b) => (a && b ? Math.round((b - a) / 600) / 100 : null);
const received = Date.parse(JSON.parse(execFileSync('git', ['-C', join(dir, 'remote.git'), 'show', `main:reports/${id}/report.json`], { encoding: 'utf8' })).receivedAt);
const picked = at(/ work: /);
const sessionStart = at(/claude (starting|resuming)/);
const sessionEnd = at(/session result:/);
const gateStart = at(/ checks: /);
const done = at(/ fixed and (pushed|verified)| failed \(infrastructure\):| needs_you| no_change/);
let sessionVerifySeconds = 0;
try {
  for (const r of Object.values(JSON.parse(readFileSync(join(state, 'runs.json'), 'utf8')))) {
    if (Date.parse(r.at) >= sessionStart && Date.parse(r.at) <= sessionEnd) sessionVerifySeconds += r.seconds ?? 0;
  }
} catch { /* the session didn't verify */ }
const timing = {
  queueMinutes: minutesBetween(received, picked),
  sessionMinutes: minutesBetween(sessionStart, sessionEnd),
  sessionVerifyMinutes: Math.round(sessionVerifySeconds / 0.6) / 100,
  gateMinutes: minutesBetween(gateStart, done),
  pickupToDoneMinutes: minutesBetween(picked, done),
  receivedToDoneMinutes: minutesBetween(received, done),
};
timing.implementationMinutes = timing.sessionMinutes === null ? null : Math.round((timing.sessionMinutes - timing.sessionVerifyMinutes) * 100) / 100;
console.log('Timing:', JSON.stringify(timing));
let pushed = null;
if (mirror) pushed = git(join(dir, 'origin.git'), 'log', '--oneline', `${git(here, 'rev-parse', base)}..master`);
if (pushed) console.log('Pushed to the mirror\'s master (not GitHub):\n' + pushed);
writeFileSync(join(dir, 'result.json'), `${JSON.stringify({ original: original.id, id, base, mirror, minutes, timing, pushed, status: status.reports[id] }, null, 1)}\n`);
process.exit(0);
