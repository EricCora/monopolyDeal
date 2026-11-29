#!/usr/bin/env node
/**
 * Replays a real report through the whole pipeline without production:
 *
 *   node scripts/feedback/replay.mjs <name> --report <report folder> --base <commit> [--port 8795]
 *
 * 1. Makes a test inbox (a local bare git repo) under ~/Library/Caches/MonopolyDealReplay/<name>.
 * 2. Starts the local inbox (scripts/feedback/local-inbox.ts: the same request handling as the Vercel
 *    function) and submits the report's note, screenshot, game and logs to it, as the app's button does.
 * 3. Writes a watcher config with "push": false and that inbox, and runs this checkout's watcher once:
 *    it picks the report up, starts a fix session in its own worktree, verifies, and records the result.
 * 4. Prints the status the phone would show (GET /status) and the timeline from the watcher's log.
 *
 * Nothing is pushed to GitHub, deployed or installed. The worktree and branch stay for inspection.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

const config = {
  deviceId: 'replay-no-device', reportKey: key, apiBase: api,
  inbox: join(dir, 'inbox'), inboxRemote: join(dir, 'remote.git'), worktrees: join(homedir(), 'Developer/monopolyDeal-replays', name),
  gatePasses: join(dir, 'gate-passes.json'), base, push: false, notify: false, regression: false,
};
writeFileSync(join(dir, 'config.json'), `${JSON.stringify(config, null, 1)}\n`, { mode: 0o600 });
stamp('watcher starting (one report, no push)');
const started = Date.now();
const watcher = spawnSync('node', [join(here, 'scripts/feedback/watcher.mjs'), '--once', '--no-push'], { cwd: here, env: { ...process.env, FEEDBACK_CONFIG: join(dir, 'config.json') }, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
writeFileSync(join(dir, 'watcher.log'), `${watcher.stdout}${watcher.stderr}`);
const minutes = Math.round((Date.now() - started) / 600) / 100;
stamp(`watcher finished after ${minutes} min (exit ${watcher.status})`);
console.log(watcher.stdout.split('\n').filter((l) => /^\d{4}-/.test(l)).map((l) => `  ${l.slice(0, 400)}`).join('\n'));
const status = await (await fetch(`${api}/status`, { headers: { 'X-Report-Key': key } })).json();
console.log('\nWhat the phone would show:', JSON.stringify(status.reports[id], null, 1));
writeFileSync(join(dir, 'result.json'), `${JSON.stringify({ original: original.id, id, base, minutes, status: status.reports[id] }, null, 1)}\n`);
process.exit(0);
