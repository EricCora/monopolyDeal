#!/usr/bin/env node
// Watches the private report inbox, runs a headless Claude Code session per report, checks the
// result, merges and pushes to master, and installs new builds on Eric's phone when he asks.
// Runs as a launchd agent: see scripts/feedback/README.md. One step at a time, never two.
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import {
  LOG_LENGTH, MAX_ERRORS, branchToDelete, gateOutcome, leftoverPids, sessionLeftovers, buildFromLog, forbiddenPaths, isWatcherCommand, makeThrottle, missingResult,
  capacityRetryState, capacityStatus, nextWork, parseGitLog, placement, readResult, regressionChecks, regressionFiling, regressionTitle, resumeGate, retryStatus, stepFromEvent,
} from './plan.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = process.env.FEEDBACK_CONFIG ?? join(homedir(), '.config/monopolydeal-feedback/config.json');
const config = {
  repo: join(homedir(), 'Developer/monopolyDeal'),
  inbox: join(homedir(), 'Library/Application Support/MonopolyDealFeedback/inbox'),
  inboxRemote: 'https://github.com/EricCora/monopolyDeal-feedback.git',
  worktrees: join(homedir(), 'Developer/monopolyDeal-feedback-work'),
  derivedData: join(homedir(), 'Library/Caches/MonopolyDealFeedback/device'),
  bundleId: 'com.ericcora.monopolydeal',
  apiBase: 'https://monopoly-deal-smoky.vercel.app/api/feedback',
  claude: join(homedir(), '.local/bin/claude'),
  pollSeconds: 30,
  /** A session's time limit. The watcher runs the full checks itself afterwards, so this only covers the fix. */
  fixTimeoutMinutes: 60,
  /** Time for the one wrap-up turn a session gets when it stopped without writing result.json. */
  wrapUpMinutes: 10,
  /** The gate's full iOS suite (iPhone and iPad). */
  iosVerifyMinutes: 180,
  /** Fewest seconds between two progress writes for one report: each is a commit to the inbox. */
  progressSeconds: 30,
  /** How often an idle watcher checks master for app changes to offer as a build. */
  buildCheckMinutes: 5,
  push: true,
  /** What a fix starts from and is checked against. Only a replay of an old report (with push off) changes it. */
  base: 'origin/master',
  /** Mac notifications (off for replays). */
  notify: true,
  /** Run the whole suite on master in the background, a chunk at a time between reports (scripts/verify/regression.mjs). */
  regression: true,
  ...JSON.parse(readFileSync(CONFIG_PATH, 'utf8')),
};
for (const key of ['deviceId', 'reportKey']) {
  if (!config[key]) throw new Error(`${CONFIG_PATH} needs "${key}"`);
}
const ONCE = process.argv.includes('--once');
const DRY = process.argv.includes('--no-push');
if (DRY) config.push = false;
if (config.base !== 'origin/master' && config.push) throw new Error('a different base is only for replays: set "push": false');
const BASE = config.base;

const log = (...parts) => console.log(new Date().toISOString(), ...parts);

// Long checks run in their own process group, all of which a timeout ends (spawnSync's own timeout ends only the
// direct child: seen 2026-11-28, an xcodebuild outlived the ios:verify it belonged to). Exit 124 means timed out.
// The group also ends if the watcher dies (a launchd restart mid-check would otherwise leave it running beside a new one).
const GROUP_TIMEOUT = 'my $s=shift; my $pp=getppid(); my $p=fork; if(!$p){setpgrp(0,0); exec @ARGV; exit 127} my $end=time+$s; while(1){ if(waitpid($p,1)==$p){exit($? & 127 ? 128+($? & 127) : $?>>8)} if(time>$end || getppid()!=$pp){ kill("TERM",-$p); sleep 10; kill("KILL",-$p); waitpid($p,0); exit(time>$end ? 124 : 143)} sleep 1 }';

function run(command, args, options = {}) {
  if (options.group) {
    const minutes = options.timeoutMinutes ?? 30;
    const r = run('/usr/bin/perl', ['-e', GROUP_TIMEOUT, String(minutes * 60), command, ...args], { ...options, group: false, check: false, timeoutMinutes: minutes + 2 });
    const timedOut = r.status === 124;
    if (options.check !== false && !r.ok) throw new Error(`${command} ${args.slice(0, 3).join(' ')} failed (${timedOut ? 'timed out' : r.status}): ${r.output.slice(-1500)}`);
    return { ...r, timedOut };
  }
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: (options.timeoutMinutes ?? 30) * 60_000,
    cwd: options.cwd,
    env: { ...process.env, ...options.env },
    input: options.input,
  });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  if (options.check !== false && result.status !== 0) {
    throw new Error(`${command} ${args.slice(0, 3).join(' ')} failed (${result.status ?? result.signal}): ${output.slice(-1500)}`);
  }
  return { ok: result.status === 0, output, stdout: result.stdout ?? '', status: result.status, timedOut: result.error?.code === 'ETIMEDOUT' };
}
const git = (cwd, ...args) => run('git', ['-C', cwd, ...args]).stdout.trim();

function notify(title, message) {
  if (config.notify === false) return;
  run('osascript', ['-e', `display notification ${JSON.stringify(message.slice(0, 200))} with title ${JSON.stringify(title)}`], { check: false });
}

// MARK: Inbox

function pullInbox() {
  if (!existsSync(join(config.inbox, '.git'))) {
    mkdirSync(dirname(config.inbox), { recursive: true });
    run('git', ['clone', '-q', config.inboxRemote, config.inbox]);
  }
  // Explicit fetch and rebase (seen 2026-11-20: `git pull --rebase` failed with "Cannot rebase onto multiple branches"
  // every 30 s for hours), and a notification when syncing keeps failing, instead of failing silently.
  const fetched = run('git', ['-C', config.inbox, 'fetch', '-q', 'origin'], { check: false });
  const rebased = fetched.ok && run('git', ['-C', config.inbox, 'rebase', '-q', '@{u}'], { check: false });
  if (!rebased?.ok) {
    run('git', ['-C', config.inbox, 'rebase', '--abort'], { check: false });
    syncFailures += 1;
    if (syncFailures === 20) notify('Monopoly Deal reports', 'The Mac has not reached the report inbox for 10 minutes. It keeps trying.');
    throw new Error(`inbox sync failed: ${(fetched.ok ? rebased.output : fetched.output).slice(-400)}`);
  }
  syncFailures = 0;
}
let syncFailures = 0;

function readIndex() {
  const path = join(config.inbox, 'index.json');
  const parsed = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
  return { reports: parsed.reports ?? {}, build: parsed.build ?? null, install: parsed.install ?? null };
}

/** Changes index.json and pushes it, retrying if a new report arrived in between. */
function updateIndex(change, message) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    pullInbox();
    const index = readIndex();
    change(index);
    writeFileSync(join(config.inbox, 'index.json'), `${JSON.stringify(index, null, 2)}\n`);
    run('git', ['-C', config.inbox, 'add', 'index.json']);
    if (!run('git', ['-C', config.inbox, 'diff', '--cached', '--quiet'], { check: false }).ok) {
      run('git', ['-C', config.inbox, 'commit', '-q', '-m', message]);
    }
    if (run('git', ['-C', config.inbox, 'push', '-q'], { check: false }).ok) return index;
    run('git', ['-C', config.inbox, 'reset', '-q', '--hard', '@{u}']);
  }
  throw new Error('could not push the inbox index');
}

/** Progress lines only mean something while a report is being fixed. */
const DONE = { phase: undefined, step: undefined, stepAt: undefined, checksOnly: undefined, fixSummary: undefined, capacityAfter: undefined, capacityRetry: undefined };

function setStatus(id, status) {
  const progress = status.state && status.state !== 'fixing' ? DONE : {};
  return updateIndex((index) => {
    index.reports[id] = { ...index.reports[id], ...progress, ...status, updatedAt: new Date().toISOString() };
  }, `${id}: ${status.state ?? status.phase ?? 'progress'}`);
}

/** Where a fix has got: one of the PHASE_LABELS in src/ui/report/buildNotes.ts. */
function setPhase(id, phase) {
  setStatus(id, { phase, step: undefined, stepAt: undefined });
}

const listDir = (path) => (existsSync(path) ? readdirSync(path).filter((name) => !name.startsWith('.')) : []);

function scanInbox() {
  const reportIds = listDir(join(config.inbox, 'reports'));
  const platforms = {};
  const replies = {};
  for (const id of reportIds) {
    try {
      platforms[id] = JSON.parse(readFileSync(join(config.inbox, 'reports', id, 'report.json'), 'utf8')).platform;
    } catch {
      platforms[id] = 'unknown';
    }
    replies[id] = listDir(join(config.inbox, 'reports', id, 'replies'));
  }
  const installRequests = listDir(join(config.inbox, 'control/install-requests')).map((name) => name.replace(/\.json$/, ''));
  return { reportIds, platforms, replies, installRequests };
}

// MARK: Fixing

const worktreeFor = (id) => join(config.worktrees, `fix-${id}`);
const branchFor = (id) => `fix/report-${id}`;

function prepareWorktree(id) {
  const path = worktreeFor(id);
  const branch = branchFor(id);
  mkdirSync(config.worktrees, { recursive: true });
  git(config.repo, 'fetch', '-q', 'origin', 'master');
  // Never throw work away: an existing worktree is reused, a kept branch is checked out again.
  const branchExists = run('git', ['-C', config.repo, 'rev-parse', '--verify', '-q', `refs/heads/${branch}`], { check: false }).ok;
  const commitsAhead = branchExists ? Number(run('git', ['-C', config.repo, 'rev-list', '--count', `${BASE}..${branch}`], { check: false }).stdout.trim() || 0) : 0;
  const where = placement({ worktreeExists: existsSync(join(path, '.git')), branchExists, commitsAhead });
  log(id, `worktree: ${where}${commitsAhead ? ` (${commitsAhead} commits kept)` : ''}`);
  if (where === 'readd') {
    run('git', ['-C', config.repo, 'worktree', 'prune'], { check: false });
    git(config.repo, 'worktree', 'add', '-q', path, branch);
  } else if (where === 'fresh') {
    if (existsSync(path)) run('git', ['-C', config.repo, 'worktree', 'remove', '--force', path], { check: false });
    git(config.repo, 'worktree', 'add', '-q', '-B', branch, path, BASE);
  }
  // Clone node_modules (copy-on-write) when the lock file matches and the main checkout really has
  // everything it lists (it can lag behind a pull), otherwise install fresh.
  const sameLock = existsSync(join(config.repo, 'node_modules'))
    && readFileSync(join(config.repo, 'package-lock.json'), 'utf8') === readFileSync(join(path, 'package-lock.json'), 'utf8')
    && run('npm', ['ls', '--depth=0', '--silent'], { cwd: config.repo, check: false, timeoutMinutes: 2 }).ok;
  const haveDeps = where !== 'fresh' && existsSync(join(path, 'node_modules'))
    && run('npm', ['ls', '--depth=0', '--silent'], { cwd: path, check: false, timeoutMinutes: 2 }).ok;
  if (!haveDeps) {
    if (existsSync(join(path, 'node_modules'))) rmSync(join(path, 'node_modules'), { recursive: true, force: true });
    if (!sameLock || !run('cp', ['-cR', join(config.repo, 'node_modules'), join(path, 'node_modules')], { check: false }).ok) {
      run('npm', ['ci', '--silent'], { cwd: path, timeoutMinutes: 15 });
    }
  }
  const reportDir = join(path, '.feedback', id);
  cpSync(join(config.inbox, 'reports', id), reportDir, { recursive: true });
  return { path, branch, reportDir, kept: commitsAhead, where };
}

function checksForReport(id, path) {
  try {
    const report = JSON.parse(readFileSync(join(path, '.feedback', id, 'report.json'), 'utf8'));
    return regressionChecks(report);
  } catch {
    return [];
  }
}

/**
 * Runs the fix session, streaming its events so the app can show what it's doing. Resolves when
 * the session exits, with its id (known from the first event) and its final reply.
 */
/** The running session's process group, ended with the watcher so a restart can't run two at once. */
let activeGroup = null;

function runClaude(id, cwd, prompt, sessionId, minutes = config.fixTimeoutMinutes) {
  const args = ['-p', prompt, '--permission-mode', 'auto', '--output-format', 'stream-json', '--verbose'];
  if (sessionId) args.push('--resume', sessionId);
  log('claude', sessionId ? `resuming ${sessionId}` : 'starting', 'in', cwd);
  setPhase(id, 'working');
  return new Promise((resolve) => {
    // Its own process group, so a stop also ends the builds and simulators it started in the background.
    // The session and gate verify against the same base and require the same regression checks.
    const env = { ...process.env, MD_VERIFY_BASE: BASE, MD_VERIFY_ALSO: checksForReport(id, cwd).join(',') };
    const child = spawn(config.claude, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], detached: true, env });
    let timedOut = false;
    let events = 0;
    const startedAt = Date.now();
    activeGroup = child.pid;
    let current = sessionId;
    let text = '';
    let stderr = '';
    let savedSession = Boolean(sessionId);
    const throttle = makeThrottle((step) => {
      try {
        setStatus(id, { step, stepAt: new Date().toISOString() });
      } catch (error) {
        log(id, 'progress write failed:', error.message);
      }
    }, config.progressSeconds * 1000);
    const ticker = setInterval(() => throttle.tick(), 5000);
    const stopGroup = (signal) => {
      try {
        process.kill(-child.pid, signal);
      } catch {
        child.kill(signal);
      }
    };
    const timeout = setTimeout(() => {
      log(id, `claude ran past ${minutes} minutes, stopping it`);
      timedOut = true;
      stopGroup('SIGTERM');
      setTimeout(() => stopGroup('SIGKILL'), 15_000).unref();
    }, minutes * 60_000);
    child.stderr.on('data', (chunk) => {
      stderr = `${stderr}${chunk}`.slice(-4000);
    });
    createInterface({ input: child.stdout }).on('line', (line) => {
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        return;
      }
      events += 1;
      if (event.session_id) current = event.session_id;
      // Saved straight away, so a watcher restart can resume this session.
      if (current && !savedSession) {
        savedSession = true;
        setStatus(id, { sessionId: current });
      }
      if (event.type === 'result' && typeof event.result === 'string') text = event.result;
      const step = stepFromEvent(event);
      if (step) throttle.push(step);
    });
    child.on('close', (code) => {
      clearInterval(ticker);
      clearTimeout(timeout);
      activeGroup = null;
      if (code !== 0) log(id, `claude exited ${code}:`, stderr.slice(-800));
      resolve({ sessionId: current, text, timedOut, minutes, code, events, startedAt });
    });
    child.on('error', (error) => {
      clearInterval(ticker);
      clearTimeout(timeout);
      activeGroup = null;
      log(id, 'claude failed to start:', error.message);
      resolve({ sessionId: current, text: '', timedOut });
    });
  });
}

function takeResult(reportDir) {
  const path = join(reportDir, 'result.json');
  if (!existsSync(path)) return readResult(null);
  let parsed = null;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    parsed = null;
  }
  rmSync(path);
  return readResult(parsed);
}

/** The fix's own commits, recorded before the push so the build notes can list them under the report. */
let shippedCommits = [];

/** Checks the fix the way CI would, then merges and pushes. Returns null, or what went wrong. */
function verifyAndShip(id, path) {
  git(path, 'fetch', '-q', 'origin', 'master');
  const ahead = git(path, 'rev-list', '--count', `${BASE}..HEAD`);
  if (ahead === '0') return 'The session committed no changes.';
  const dirty = git(path, 'status', '--porcelain', '--', '.', ':!.feedback');
  if (dirty) return `Uncommitted changes were left behind:\n${dirty}`;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (!run('git', ['-C', path, 'rebase', '-q', BASE], { check: false }).ok) {
      run('git', ['-C', path, 'rebase', '--abort'], { check: false });
      return 'The change no longer applies on top of master (a rebase conflict). Rebase onto origin/master and resolve it.';
    }
    const changed = git(path, 'diff', '--name-only', `${BASE}...HEAD`).split('\n').filter(Boolean);
    const forbidden = forbiddenPaths(changed);
    if (forbidden.length) return `The branch commits report files, which must never reach the public repo: ${forbidden.join(', ')}. Remove them from the commits.`;
    // A pass for this exact code, base, rules and environment is reused inside run.mjs (scripts/verify).
    const problem = gate(id, path);
    if (problem) return problem;
    if (!config.push) {
      log('--no-push: verified, not pushing');
      return null;
    }
    setPhase(id, 'merging');
    shippedCommits = git(path, 'rev-list', '--abbrev-commit', 'origin/master..HEAD').split('\n').filter(Boolean);
    if (run('git', ['-C', path, 'push', '-q', 'origin', 'HEAD:master'], { check: false }).ok) return null;
    git(path, 'fetch', '-q', 'origin', 'master');
  }
  return 'Could not push to master after three tries.';
}

/**
 * The checks a fix needs, chosen from its change by the watcher's own copy of `npm run verify`
 * (scripts/verify/run.mjs here, not the fix's: a fix doesn't choose its own checks). It runs the selected
 * preflight and native checks. Required regressions must pass even when master also fails. When the fix session already ran the same checks on this exact code, it
 * reuses that result instead of running them again. Returns null, a problem for the session, or { infra }.
 */
function gate(id, path) {
  const verify = join(HERE, '../verify/run.mjs');
  // A regression report's fix must pass the tests that failed on master, whatever else it changed.
  const also = checksForReport(id, path);
  const alsoArgs = also.length ? ['--also', also.join(',')] : [];
  const planned = run('node', [verify, '--checkout', path, '--base', BASE, '--plan', ...alsoArgs], { cwd: path, check: false, timeoutMinutes: 5 });
  const tier = /tier (\w+)\./.exec(planned.output)?.[1] ?? 'unknown';
  const what = planned.output.split('\n').find((l) => l.trim().startsWith('→'))?.trim().replace(/^→ /, '') ?? '';
  log(id, `checks: ${tier} (${what})`);
  setStatus(id, { phase: ['docs', 'quality', 'none'].includes(tier) ? 'checks' : 'ios_checks', step: `${tier} checks: ${what}`.slice(0, 160), stepAt: new Date().toISOString() });
  const result = run('node', [verify, '--checkout', path, '--base', BASE, '--defer-heavy', ...alsoArgs], { cwd: path, check: false, timeoutMinutes: config.iosVerifyMinutes, group: true });
  const line = result.output.split('\n').reverse().find((l) => l.startsWith('VERIFY_RESULT '));
  const summary = line ? JSON.parse(line.slice('VERIFY_RESULT '.length)) : null;
  const outcome = gateOutcome(result).kind;
  if (outcome === 'deferred') return { deferred: true };
  if (outcome === 'infra' || summary?.infra) return { infra: summary?.reason ? `The checks couldn't run: ${summary.reason}.` : `The checks ran past ${config.iosVerifyMinutes} minutes.` };
  if (summary?.ok) {
    log(id, summary.reused ? `checks already passed on this exact code (${summary.reused})` : `checks passed in ${summary.seconds} s (${tier})`);
    if (Object.keys(summary.preExisting ?? {}).length) log(id, "these also fail on master, so they don't block:", JSON.stringify(summary.preExisting));
    return null;
  }
  if (!summary) return `npm run verify failed before reporting a result:\n${result.output.slice(-3000)}`;
  return `npm run verify failed (${tier} checks): ${summary.reason}\n${result.output.slice(-2500)}`;
}

function cleanUp(id) {
  const commitsAhead = Number(run('git', ['-C', config.repo, 'rev-list', '--count', `origin/master..${branchFor(id)}`], { check: false }).stdout.trim() || 0);
  if (!branchToDelete({ commitsAhead })) {
    log(id, `keeping ${branchFor(id)}: ${commitsAhead} commits master doesn't have`);
    return;
  }
  run('git', ['-C', config.repo, 'worktree', 'remove', '--force', worktreeFor(id)], { check: false });
  run('git', ['-C', config.repo, 'branch', '-D', branchFor(id)], { check: false });
}

const WRAP_UP_PROMPT = 'You were stopped before writing result.json. Stop testing now: the watcher runs `npm run verify` itself after you. Commit any finished work (discard half-done edits), then write result.json straight away.';

/** Ends whatever a finished session left running in its worktree (a background ios:verify would share the gate's server and build cache). */
function stopLeftovers(id, path, sessionStart) {
  const inTree = leftoverPids(run('lsof', ['-d', 'cwd', '-Fpn'], { check: false }).stdout, path, process.pid);
  const rows = inTree.map((pid) => {
    const [tty, ...lstart] = run('ps', ['-o', 'tty=,lstart=', '-p', String(pid)], { check: false }).stdout.trim().split(/\s+/);
    return { pid, tty, startedAt: Date.parse(lstart.join(' ')) };
  }).filter((r) => r.tty);
  const pids = sessionLeftovers(rows, sessionStart);
  if (!pids.length) return;
  log(id, `stopping ${pids.length} process(es) the session left running: ${pids.join(' ')}`);
  for (const pid of pids) { try { process.kill(pid, 'SIGTERM'); } catch {} }
  run('sleep', ['5'], { check: false });
  for (const pid of pids) { try { process.kill(pid, 'SIGKILL'); } catch {} }
}

/** Runs (or resumes) the session until it fixes, asks, or gives up. */
async function driveFix(id, { path, branch, reportDir }, firstPrompt, sessionId, alreadyRan = null, chargedGateRetry = false) {
  let prompt = firstPrompt;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const sessionStart = alreadyRan?.startedAt ?? Date.now();
    let session = attempt === 0 && alreadyRan ? alreadyRan : await runClaude(id, path, prompt, sessionId);
    sessionId = session.sessionId;
    stopLeftovers(id, path, session.startedAt ?? sessionStart);
    setStatus(id, { state: 'fixing', sessionId, branch });
    let result = takeResult(reportDir);
    let wrappedUp = false;
    while (result.missing) {
      const commitsAhead = Number(run('git', ['-C', path, 'rev-list', '--count', `${BASE}..HEAD`], { check: false }).stdout.trim() || 0);
      const next = missingResult({ timedOut: session.timedOut, commitsAhead, wrappedUp, minutes: session.minutes ?? config.fixTimeoutMinutes, branch });
      if (next.action === 'fail' || !sessionId) {
        result = { outcome: 'failed', summary: next.summary ?? result.summary, infra: true };
        break;
      }
      log(id, 'no result.json, asking the session to wrap up');
      wrappedUp = true;
      session = await runClaude(id, path, WRAP_UP_PROMPT, sessionId, config.wrapUpMinutes);
      sessionId = session.sessionId ?? sessionId;
      result = takeResult(reportDir);
    }
    log(id, 'session result:', result.outcome, `(resume: mkdir -p ${path} && cd ${path} && claude --resume ${sessionId})`, '-', result.summary.slice(0, 200));
    if (result.outcome === 'needs_you') {
      const seen = listDir(join(config.inbox, 'reports', id, 'replies'));
      setStatus(id, { state: 'needs_you', question: result.question, summary: result.summary, sessionId, repliesSeen: seen });
      notify('Monopoly Deal: question for you', result.question ?? result.summary);
      return;
    }
    if (result.outcome === 'no_change') {
      setStatus(id, { state: 'no_change', summary: result.summary, sessionId });
      cleanUp(id);
      return;
    }
    if (result.outcome === 'failed' && result.infra) {
      failInfra(id, result.summary, { sessionId, branch });
      return;
    }
    if (result.outcome === 'failed') {
      setStatus(id, { state: 'failed', failure: 'decided', summary: result.summary, sessionId });
      notify('Monopoly Deal: fix failed', result.summary);
      return;
    }
    setStatus(id, { checksOnly: true, fixSummary: result.summary });
    const problem = verifyAndShip(id, path);
    if (problem?.deferred) {
      setStatus(id, {
        ...capacityStatus(), ...capacityRetryState(readIndex().reports[id]?.retries ?? 0, chargedGateRetry),
        sessionId, branch, checksOnly: true, fixSummary: result.summary,
      });
      log(id, 'checks deferred: AgentRunner heavy lock is busy');
      return;
    }
    if (problem?.infra) {
      // Not the fix's fault: try the checks again later, with the work kept, instead of sending the session after it.
      failInfra(id, `${problem.infra} The fix itself is kept on its branch.`, { sessionId, branch, checksOnly: true, fixSummary: result.summary });
      return;
    }
    if (!problem) {
      const commit = git(path, 'rev-parse', 'HEAD');
      const commits = config.push ? shippedCommits : [];
      updateIndex((index) => {
        index.reports[id] = { ...index.reports[id], ...DONE, state: 'fixed', summary: result.summary, commit, commits, question: undefined, updatedAt: new Date().toISOString() };
      }, `${id}: fixed in ${commit.slice(0, 8)}`);
      // A dry run's commit was never pushed, so there's no build to offer.
      if (config.push) refreshBuild();
      log(id, 'fixed and', config.push ? `pushed ${commit.slice(0, 8)}` : 'verified (not pushed)');
      notify('Monopoly Deal: fixed', result.summary);
      if (config.push) cleanUp(id);
      return;
    }
    setStatus(id, { ...DONE, phase: 'starting' });
    log(id, 'verification problem:', problem.slice(0, 400));
    prompt = `The watcher checked your work and it can't merge yet:\n\n${problem}\n\nFix this on the same branch, commit, and write result.json again.`;
  }
  failInfra(id, 'The fix kept failing its checks. The work is kept on its branch.', { sessionId, branch });
}

/** A failure the session didn't decide: recorded with when it will be tried again (in place, work kept). */
function failInfra(id, summary, extra = {}) {
  const status = retryStatus({ summary, retries: readIndex().reports[id]?.retries ?? 0 });
  setStatus(id, { ...status, ...extra });
  log(id, 'failed (infrastructure):', status.summary);
  if (!/try again by itself/.test(status.summary)) notify('Monopoly Deal: fix stopped', status.summary.slice(0, 160));
}

const RETRY_PROMPT = (summary) => `The watcher is trying this report again by itself. Last time: "${summary}". Your earlier commits are on this branch and any uncommitted edits are still in the worktree: keep what is good. Use focused checks while editing. Commit and write result.json so the watcher can run the final gate within its own time limit. If a gesture-based UI test is unreliable on one device, test the same behaviour another way (for example an accessibility action or a button the gesture also has), never by weakening the test.`;

async function handleReport(id, resume, retry) {
  const existing = readIndex().reports[id];
  if (retry || (resume && existing?.checksOnly)) {
    const chargeRetry = Boolean(retry || existing?.capacityRetry);
    setStatus(id, { state: 'fixing', phase: 'starting', failure: undefined, retryAfter: undefined, capacityAfter: undefined, capacityRetry: undefined, retries: (existing?.retries ?? 0) + Number(chargeRetry) });
    const place = prepareWorktree(id);
    const last = existing?.summary?.replace(/ It will try again.*$/, '') ?? '';
    const pendingFix = resumeGate(existing, place.kept);
    if (pendingFix) {
      log(id, 'retrying the checks only');
      writeFileSync(join(place.reportDir, 'result.json'), JSON.stringify(pendingFix));
      await driveFix(id, place, null, existing.sessionId, { sessionId: existing.sessionId, timedOut: false, events: 0, code: 0 }, chargeRetry);
      return;
    }
    setStatus(id, { checksOnly: undefined, fixSummary: undefined });
    if (existing?.sessionId) {
      // The same session, if Claude still has it (it keeps what it learned); otherwise a fresh one on the kept work.
      const first = await runClaude(id, place.path, RETRY_PROMPT(last), existing.sessionId);
      if (first.events > 0 || first.code === 0) {
        await driveFix(id, place, null, first.sessionId ?? existing.sessionId, first);
        return;
      }
      log(id, 'could not resume the earlier session; starting a fresh one on the kept work');
    }
    const prompt = `${readFileSync(join(HERE, 'fix-prompt.md'), 'utf8').replaceAll('{{REPORT_DIR}}', place.reportDir).replaceAll('{{BRANCH}}', place.branch)}\n\n${RETRY_PROMPT(last)}`;
    await driveFix(id, place, prompt, null);
    return;
  }
  if (resume && existing?.sessionId && existsSync(worktreeFor(id))) {
    const reportDir = join(worktreeFor(id), '.feedback', id);
    await driveFix(id, { path: worktreeFor(id), branch: branchFor(id), reportDir },
      'The watcher restarted while you were working. Carry on from where you were, then write result.json.', existing.sessionId);
    return;
  }
  setStatus(id, { state: 'fixing', phase: 'starting' });
  const place = prepareWorktree(id);
  const prompt = readFileSync(join(HERE, 'fix-prompt.md'), 'utf8')
    .replaceAll('{{REPORT_DIR}}', place.reportDir)
    .replaceAll('{{BRANCH}}', place.branch);
  await driveFix(id, place, prompt, null);
}

async function handleReply(id, replyNames) {
  const status = readIndex().reports[id];
  const texts = replyNames.map((name) => JSON.parse(readFileSync(join(config.inbox, 'reports', id, 'replies', name), 'utf8')).text);
  setStatus(id, { state: 'fixing', phase: 'starting', question: undefined, repliesSeen: [...(status.repliesSeen ?? []), ...replyNames] });
  const path = worktreeFor(id);
  const place = existsSync(path) ? { path, branch: branchFor(id), reportDir: join(path, '.feedback', id) } : prepareWorktree(id);
  const prompt = `Eric answered your question ("${status.question ?? ''}"):\n\n${texts.join('\n\n')}\n\nCarry on with the fix, then write result.json again.`;
  await driveFix(id, place, prompt, status.sessionId);
}

// MARK: Installing

function phoneReachable() {
  const listing = run('xcrun', ['devicectl', 'list', 'devices'], { check: false }).output;
  const line = listing.split('\n').find((row) => row.includes(config.deviceId)) ?? '';
  return /\b(available|connected)\b/.test(line) && !/unavailable/.test(line);
}

function handleInstall(request, retry) {
  const index = readIndex();
  if (!phoneReachable()) {
    const since = retry && index.install?.since ? index.install.since : new Date().toISOString();
    const hours = (Date.now() - Date.parse(since)) / 3_600_000;
    const state = hours > 6 ? 'failed' : 'waiting';
    updateIndex((next) => {
      next.install = { state, request, since, at: new Date().toISOString(), message: state === 'failed' ? 'Your phone never came in range of the Mac. Tap Install again.' : 'Waiting for your phone to be on the same Wi-Fi as the Mac (or plugged in).' };
    }, `install ${state}`);
    if (!retry || state === 'failed') notify('Monopoly Deal install', state === 'failed' ? 'Gave up waiting for the phone.' : 'Waiting for your phone to be on the same Wi-Fi.');
    return;
  }
  updateIndex((next) => {
    next.install = { state: 'installing', request, at: new Date().toISOString() };
  }, 'install started');
  try {
    const path = join(config.worktrees, 'install');
    mkdirSync(config.worktrees, { recursive: true });
    git(config.repo, 'fetch', '-q', 'origin', 'master');
    if (!existsSync(path)) git(config.repo, 'worktree', 'add', '-q', '--detach', path, 'origin/master');
    else git(path, 'checkout', '-q', '--detach', '-f', 'origin/master');
    const commit = git(path, 'rev-parse', 'HEAD');
    const committedAt = git(path, 'log', '-1', '--format=%cI');
    run('xcodebuild', [
      '-project', 'MonopolyDeal.xcodeproj', '-scheme', 'MonopolyDeal', '-configuration', 'Release',
      '-destination', 'generic/platform=iOS', '-derivedDataPath', config.derivedData, '-allowProvisioningUpdates', '-quiet', 'build',
      `DEAL_BUILD_COMMIT=${commit}`, `DEAL_BUILD_DATE=${committedAt}`, `DEAL_REPORT_KEY=${config.reportKey}`, `DEAL_REPORT_API=${config.apiBase}`,
    ], { cwd: join(path, 'apps/ios'), timeoutMinutes: 30 });
    const app = join(config.derivedData, 'Build/Products/Release-iphoneos/MonopolyDeal.app');
    run('xcrun', ['devicectl', 'device', 'install', 'app', '--device', config.deviceId, app], { timeoutMinutes: 10 });
    run('xcrun', ['devicectl', 'device', 'process', 'launch', '--device', config.deviceId, config.bundleId], { check: false, timeoutMinutes: 2 });
    updateIndex((next) => {
      next.install = { state: 'installed', request, commit, committedAt, at: new Date().toISOString() };
    }, `installed ${commit.slice(0, 8)}`);
    refreshBuild();
    notify('Monopoly Deal', 'New build installed on your phone.');
  } catch (error) {
    log('install failed', error.message);
    updateIndex((next) => {
      next.install = { state: 'failed', request, at: new Date().toISOString(), message: error.message.slice(0, 400) };
    }, 'install failed');
    notify('Monopoly Deal install failed', error.message.slice(0, 160));
  }
}

// MARK: Builds

let lastBuildCheck = 0;

/**
 * Offers the newest app change on master as a build, with the recent log the apps use to place
 * themselves and list what's new. Writes only when the offered commit or its fixes change.
 */
function refreshBuild() {
  lastBuildCheck = Date.now();
  // Never lets a failure here undo the fix or install that called it: the next check retries.
  try {
    offerBuild();
  } catch (error) {
    log('build check failed:', error.message);
  }
}

function offerBuild() {
  git(config.repo, 'fetch', '-q', 'origin', 'master');
  const raw = git(config.repo, 'log', `-${LOG_LENGTH}`, '--format=%x1e%h%x09%cI%x09%s', '--name-only', 'origin/master');
  const entries = parseGitLog(raw);
  const index = readIndex();
  const installed = index.install?.commit ?? '';
  // Fixed reports not on the phone yet, for older apps that only count these.
  const installedAt = entries.findIndex((entry) => installed.startsWith(entry.commit));
  const newer = new Set((installedAt >= 0 ? entries.slice(0, installedAt) : entries).map((entry) => entry.commit));
  const pending = Object.entries(index.reports)
    .filter(([, status]) => status.state === 'fixed' && (status.commits ?? []).some((commit) => newer.has(commit.slice(0, 7))))
    .map(([id]) => id);
  const next = buildFromLog(entries, index.reports, pending);
  if (!next) return;
  const same = index.build?.commit === next.commit && JSON.stringify(index.build?.reports ?? []) === JSON.stringify(pending)
    && JSON.stringify(index.build?.log ?? []) === JSON.stringify(next.log);
  if (same) return;
  updateIndex((latest) => {
    latest.build = { ...next, at: new Date().toISOString() };
  }, `build ${next.commit}`);
  log('build offered:', next.commit, pending.length ? `with fixes ${pending.join(', ')}` : '');
}

// MARK: The full suite on master, in the background

/**
 * Fixes ship after the checks their change needs. Between reports, the watcher runs the whole suite on
 * master a chunk at a time (DealKit, then a few UI tests on one device), so a report never waits more
 * than one chunk. A test that newly fails twice on master becomes a report like one from the phone:
 * it is fixed the same way, and both apps list it under Found by Automatic Tests.
 */
let regressionPausedUntil = 0;
/** AgentRunner's admission rules for heavy work (on power, memory not under pressure), or just power without it. */
async function backgroundBlocker() {
  const module = join(homedir(), 'Library/Application Support/AgentRunner/bin/admission.mjs');
  if (existsSync(module)) {
    try { return (await import(module)).blocker({ heavy: true }); } catch { /* fall through */ }
  }
  return /AC Power/.test(run('pmset', ['-g', 'batt'], { check: false }).stdout) ? null : 'on battery';
}
async function regressionChunk() {
  if (!config.regression || Date.now() < regressionPausedUntil) return false;
  const blocked = await backgroundBlocker();
  if (blocked) { log(`regression waits: ${blocked}`); regressionPausedUntil = Date.now() + 15 * 60_000; return false; }
  const script = join(HERE, '../verify/regression.mjs');
  // regressionArgs and regressionState are for experiments only (a planted regression on a few tests, in its own state folder).
  const env = config.regressionState ? { MD_VERIFY_STATE: config.regressionState } : undefined;
  const r = run('node', [script, '--repo', config.repo, '--ref', BASE, ...(config.regressionArgs ?? [])], { check: false, timeoutMinutes: 60, group: true, env });
  const line = r.output.split('\n').reverse().find((l) => l.startsWith('REGRESSION '));
  if (!line) {
    log('regression: no result', r.timedOut ? '(timed out)' : '', r.output.slice(-600));
    regressionPausedUntil = Date.now() + 30 * 60_000;
    return false;
  }
  const result = JSON.parse(line.slice('REGRESSION '.length));
  if (result.state === 'idle') { regressionPausedUntil = Date.now() + 5 * 60_000; return false; }
  if (result.state === 'deferred') { log(`regression waits: ${result.why}`); regressionPausedUntil = Date.now() + 5 * 60_000; return false; }
  log(`regression on ${result.sha.slice(0, 8)}: ${result.state}${result.chunk ? ` ${result.chunk} (${result.seconds} s, ${result.remaining} left)` : ''}${result.carried ? ' (no iOS change since the last run)' : ''}`);
  if (result.state === 'complete' && Object.keys(result.newFailures ?? {}).length) {
    fileRegressionReport(result);
    // Only now may the run forget them: anything that stopped the filing (a restart, no network) repeats it.
    run('node', [script, '--repo', config.repo, '--filed', result.sha], { env });
  }
  return true;
}

/** Regression reports filed so far, with their status, for regressionFiling(). */
function earlierRegressionReports() {
  const index = readIndex();
  return listDir(join(config.inbox, 'reports')).flatMap((id) => {
    try {
      const report = JSON.parse(readFileSync(join(config.inbox, 'reports', id, 'report.json'), 'utf8'));
      return report.source === 'regression' ? [{ id, tests: report.tests ?? [], at: report.receivedAt, commit: report.meta?.commit, status: index.reports[id] }] : [];
    } catch { return []; }
  });
}

function fileRegressionReport(result) {
  const { file, held } = regressionFiling(result.newFailures, earlierRegressionReports(), Date.now(), result.sha);
  for (const h of held) log(`regression on ${result.sha.slice(0, 8)}: not filing ${h.test}: ${h.why}`);
  const forEric = held.filter((h) => /needs you|reports today/.test(h.why)).map((h) => h.test);
  if (file.length) writeRegressionReport(result, file, null);
  if (forEric.length) writeRegressionReport(result, forEric, 'These failed on master again after an automatic fix, or past the daily limit of automatic fixes, so the watcher stopped. Reply "try again" to let it fix them, or look yourself.');
}

/** One report for these tests (where|Class/test). With a question, it waits for Eric instead of starting a session. */
function writeRegressionReport(result, tests, question) {
  const now = new Date();
  const id = `${now.toISOString().slice(0, 10).replaceAll('-', '')}-${now.toISOString().slice(11, 19).replaceAll(':', '')}-${Math.random().toString(36).slice(2, 6).padEnd(4, '0')}`;
  const failing = tests.map((t) => t.replace('|', ': ')).join('; ');
  const commits = result.previous ? git(config.repo, 'log', '--format=%h %s', `${result.previous}..${result.sha}`).split('\n').slice(0, 20) : [];
  const note = [
    `Found by the background run of the full test suite on master ${result.sha.slice(0, 9)}: these fail twice there and passed on the previous full run (${(result.previous ?? 'none').slice(0, 9)}).`,
    `Failing: ${failing}.`,
    commits.length ? `Commits since that run:\n${commits.join('\n')}` : '',
    'Find which change broke them and fix the code (not the tests). Run them with `npm run verify -- --only <Class/test>`. The watcher ships the fix only when these tests pass.',
  ].filter(Boolean).join('\n\n');
  const dir = join(config.inbox, 'reports', id);
  let pushed = false;
  for (let attempt = 0; attempt < 5 && !pushed; attempt += 1) {
    pullInbox();
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'report.json'), `${JSON.stringify({ id, receivedAt: now.toISOString(), note, platform: 'ios', source: 'regression', tests, meta: { commit: result.sha }, game: null, logs: [], hasScreenshot: false }, null, 2)}\n`);
    // In the same push, so the apps can list it by name, and one with a question never starts a session.
    const index = existsSync(join(config.inbox, 'index.json')) ? JSON.parse(readFileSync(join(config.inbox, 'index.json'), 'utf8')) : {};
    const status = question ? { state: 'needs_you', question, summary: note.slice(0, 600) } : { state: 'received' };
    index.reports = { ...index.reports, [id]: { ...status, source: 'regression', title: regressionTitle(tests), updatedAt: now.toISOString() } };
    writeFileSync(join(config.inbox, 'index.json'), `${JSON.stringify(index, null, 2)}\n`);
    run('git', ['-C', config.inbox, 'add', dir, 'index.json']);
    run('git', ['-C', config.inbox, 'commit', '-q', '-m', `${id}: regression found on master`]);
    pushed = run('git', ['-C', config.inbox, 'push', '-q'], { check: false }).ok;
    if (!pushed) run('git', ['-C', config.inbox, 'reset', '-q', '--hard', '@{u}']);
  }
  if (!pushed) throw new Error(`could not file the failures on ${result.sha.slice(0, 8)}; they are kept and tried again`);
  log(id, `regression report filed${question ? ' (waiting for Eric)' : ''}:`, failing);
  notify(question ? 'Monopoly Deal: tests on master need you' : 'Monopoly Deal: a test broke on master', question ? failing : `${failing}. The watcher is fixing it as report ${id}.`);
}

// MARK: Loop

async function step() {
  pullInbox();
  const work = nextWork(readIndex(), scanInbox());
  if (!work) {
    if (config.push && Date.now() - lastBuildCheck > config.buildCheckMinutes * 60_000) refreshBuild();
    // Nothing waiting: one chunk of the full suite on master. Returning true checks the inbox again first.
    return await regressionChunk();
  }
  log('work:', JSON.stringify(work));
  if (work.kind === 'install') {
    handleInstall(work.request, work.retry);
    return !work.retry;
  }
  try {
    if (work.kind === 'reply') await handleReply(work.id, work.replies);
    else await handleReport(work.id, work.resume, work.retry);
  } catch (error) {
    // Without this, a fix that hits the same error would be resumed every 30 seconds forever.
    const errors = (readIndex().reports[work.id]?.errors ?? 0) + 1;
    log(work.id, `error ${errors} of ${MAX_ERRORS}:`, error.message);
    if (errors >= MAX_ERRORS) {
      setStatus(work.id, { errors: 0 });
      failInfra(work.id, `The watcher hit an error and stopped: ${error.message.slice(0, 300)}`);
    } else {
      setStatus(work.id, { state: 'fixing', errors });
    }
  }
  return true;
}

const lock = join(dirname(config.inbox), 'watcher.pid');
mkdirSync(dirname(lock), { recursive: true });
if (existsSync(lock)) {
  const pid = Number(readFileSync(lock, 'utf8'));
  let alive = false;
  try {
    process.kill(pid, 0);
    alive = true;
  } catch {
    alive = false;
  }
  // A pid reused after a crash or reboot isn't a watcher: only a real one holds the lock.
  if (alive && pid !== process.pid && isWatcherCommand(run('ps', ['-p', String(pid), '-o', 'command='], { check: false }).stdout)) {
    log(`another watcher is running (pid ${pid})`);
    process.exit(0);
  }
}
writeFileSync(lock, String(process.pid));
process.on('exit', () => rmSync(lock, { force: true }));
process.on('SIGTERM', () => {
  // The session runs in its own process group, which launchd no longer ends with ours.
  if (activeGroup) {
    try {
      process.kill(-activeGroup, 'SIGTERM');
    } catch {
      // Already gone.
    }
  }
  process.exit(0);
});

log('watching', config.inboxRemote, config.push ? '' : '(no push)');
for (;;) {
  let busy = false;
  try {
    busy = await step();
  } catch (error) {
    log('step failed:', error.message);
  }
  if (ONCE) break;
  if (!busy) await new Promise((resolve) => setTimeout(resolve, config.pollSeconds * 1000));
}
