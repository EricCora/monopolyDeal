// Pure decisions for the report watcher, kept apart so they can be tested.

export const REPORT_ID = /^\d{8}-\d{6}-[a-z0-9]{4}$/;
/** A report whose handling throws this many times is marked failed instead of tried again. */
export const MAX_ERRORS = 2;

/**
 * What the watcher should do next, in priority order: an install Eric is waiting on, a reply
 * to a question, then the oldest new report.
 * @param {{ reports: Record<string, any>, install: any }} index
 * @param {{ reportIds: string[], installRequests: string[], replies: Record<string, string[]>, platforms: Record<string, string> }} inbox
 */
export function nextWork(index, inbox, now = Date.now()) {
  const latestRequest = [...inbox.installRequests].sort().at(-1);
  if (latestRequest && latestRequest !== index.install?.request) return { kind: 'install', request: latestRequest };

  for (const [id, status] of Object.entries(index.reports)) {
    if (status.state !== 'needs_you') continue;
    const unread = (inbox.replies[id] ?? []).filter((name) => !(status.repliesSeen ?? []).includes(name)).sort();
    if (unread.length) return { kind: 'reply', id, replies: unread };
  }

  const fresh = inbox.reportIds
    .filter((id) => REPORT_ID.test(id) && (index.reports[id]?.state ?? 'received') === 'received' && inbox.platforms[id] !== 'test')
    .sort();
  if (fresh.length) return { kind: 'report', id: fresh[0] };

  // A fix the watcher was part-way through when it stopped.
  const stuck = Object.entries(index.reports).find(([, status]) => status.state === 'fixing' && (status.errors ?? 0) < MAX_ERRORS
    && !(status.capacityAfter && Date.parse(status.capacityAfter) > now));
  if (stuck) return { kind: 'report', id: stuck[0], resume: true };
  // A fix the infrastructure stopped (out of time, crashed, a watcher error): tried again in place, by itself.
  const retry = Object.entries(index.reports).find(([, status]) => failureKind(status) === 'infra'
    && (status.retries ?? 0) < MAX_RETRIES && !(status.retryAfter && Date.parse(status.retryAfter) > now));
  if (retry) return { kind: 'report', id: retry[0], resume: true, retry: true };
  // An install waiting for the phone to come in range, tried again once the rest is done.
  if (index.install?.state === 'waiting') return { kind: 'install', request: index.install.request, retry: true };
  return null;
}

/** iOS needs its own verification when the change touches the app or the shared rules. */
export function needsIosVerify(changedFiles) {
  return changedFiles.some((file) => file.startsWith('apps/ios/') || file.startsWith('src/engine/'));
}

/** The result file the fix session writes, checked so a malformed one can't merge anything. */
export function readResult(json) {
  const outcome = json?.outcome;
  if (!['fixed', 'no_change', 'needs_you', 'failed'].includes(outcome)) return { outcome: 'failed', summary: 'The fix session ended without a result.', missing: true };
  return {
    outcome,
    summary: typeof json.summary === 'string' ? json.summary.slice(0, 600) : '',
    question: outcome === 'needs_you' && typeof json.question === 'string' ? json.question.slice(0, 1000) : undefined,
  };
}

/** Resume checks only when their pending fix survived the interruption. */
export function resumeGate(status, commitsAhead) {
  return status?.checksOnly && commitsAhead > 0
    ? { outcome: 'fixed', summary: status.fixSummary ?? '' }
    : null;
}

/**
 * What to do when a session ends without writing result.json: it ran out of time or crashed.
 * Committed work gets one short wrap-up turn rather than being thrown away; otherwise the report
 * fails with a reason that says what happened and where the work is.
 * @param {{ timedOut: boolean, commitsAhead: number, wrappedUp: boolean, minutes: number, branch: string }} session
 */
export function missingResult({ timedOut, commitsAhead, wrappedUp, minutes, branch }) {
  if (commitsAhead > 0 && !wrappedUp) return { action: 'wrap_up' };
  const why = timedOut ? `The fix session ran past its ${minutes} minutes and was stopped` : 'The fix session stopped unexpectedly';
  const where = commitsAhead > 0 ? ` Its work is kept on the branch ${branch}.` : '';
  return { action: 'fail', summary: `${why} before reporting back.${where}` };
}

/** The failures `ios:verify` names on its last line, or null when it failed before the UI tests. */
export function parseIosFailures(output) {
  const line = output.split('\n').reverse().find((row) => row.startsWith('IOS_VERIFY_UI_FAILURES '));
  if (!line) return null;
  try {
    return JSON.parse(line.slice('IOS_VERIFY_UI_FAILURES '.length));
  } catch {
    return null;
  }
}

/** Failures that aren't also failing on master. "*" (a run that named no tests) always counts. */
export function newFailures(branch, base) {
  const result = {};
  for (const [device, tests] of Object.entries(branch ?? {})) {
    const known = new Set(base?.[device] ?? []);
    const fresh = tests.filter((test) => test === '*' || !known.has(test));
    if (fresh.length) result[device] = fresh;
  }
  return result;
}

export function failedTestNames(failures) {
  return [...new Set(Object.values(failures ?? {}).flat())];
}

// MARK: Builds

/** How many master commits the inbox publishes, so a build made by hand can find itself. */
export const LOG_LENGTH = 60;

/** Code that ships in the app, as opposed to tests, docs and tooling. */
export function isAppChange(files) {
  return files.some((file) => (file.startsWith('src/') || file.startsWith('apps/ios/') || file.startsWith('public/') || file === 'index.html')
    && !file.startsWith('src/test/') && !file.startsWith('apps/ios/AppUITests/') && !file.startsWith('apps/ios/DealKit/Tests/'));
}

/** Reads `git log --format=%x1e%h%x09%cI%x09%s --name-only`. */
export function parseGitLog(output) {
  return output.split('\x1e').filter((chunk) => chunk.trim()).map((chunk) => {
    const [header, ...rest] = chunk.split('\n');
    const [commit, at, ...subject] = header.split('\t');
    return { commit, at, subject: subject.join('\t'), files: rest.map((line) => line.trim()).filter(Boolean) };
  });
}

/**
 * The build to offer: the newest commit that changed the app, plus the recent log the apps use to
 * place themselves and list what's new. Null when nothing in the log changed the app.
 */
export function buildFromLog(entries, reports, pendingReports) {
  const byCommit = new Map();
  for (const [id, status] of Object.entries(reports ?? {})) {
    for (const commit of status.commits ?? []) byCommit.set(commit.slice(0, 7), id);
  }
  const log = entries.map((entry) => ({
    commit: entry.commit,
    at: entry.at,
    subject: entry.subject.slice(0, 160),
    app: isAppChange(entry.files),
    report: byCommit.get(entry.commit.slice(0, 7)),
  }));
  const newest = log.find((entry) => entry.app);
  if (!newest) return null;
  return { commit: newest.commit, committedAt: newest.at, reports: pendingReports, log };
}

// MARK: Live progress

const fileName = (path) => (typeof path === 'string' ? path.split('/').pop() : '') || 'a file';

/** The command a shell line runs, skipping `FOO=bar` and paths. */
function commandOf(line) {
  const words = String(line ?? '').trim().split(/\s+/).filter((word) => !/^[A-Z_][A-Z0-9_]*=/.test(word));
  const name = (words[0] ?? '').split('/').pop();
  if (name === 'npm' && words[1] === 'run' && /^[\w:.-]+$/.test(words[2] ?? '')) return `Running npm run ${words[2]}`;
  if ((name === 'npx' && words[1] === 'vitest') || name === 'vitest') return 'Running tests';
  if (name === 'git') return 'Using git';
  if (/^[\w.-]+$/.test(name)) return `Running ${name}`;
  return 'Running a command';
}

const TOOL_STEPS = {
  Read: (input) => `Reading ${fileName(input.file_path)}`,
  Edit: (input) => `Editing ${fileName(input.file_path)}`,
  MultiEdit: (input) => `Editing ${fileName(input.file_path)}`,
  Write: (input) => `Writing ${fileName(input.file_path)}`,
  NotebookEdit: (input) => `Editing ${fileName(input.notebook_path)}`,
  Bash: (input) => commandOf(input.command),
  Grep: () => 'Searching the code',
  Glob: () => 'Searching the code',
  Task: () => 'Asking a helper agent',
  Agent: () => 'Asking a helper agent',
  TodoWrite: () => 'Planning',
  WebFetch: () => 'Looking something up',
  WebSearch: () => 'Looking something up',
};

/**
 * One line on what the fix session is doing, from a `stream-json` event. Only the action and a
 * file or command name: never arguments, file contents or output.
 */
export function stepFromEvent(event) {
  if (event?.type !== 'assistant') return null;
  const uses = (event.message?.content ?? []).filter((part) => part?.type === 'tool_use');
  const last = uses.at(-1);
  if (!last) return null;
  const describe = TOOL_STEPS[last.name];
  return describe ? describe(last.input ?? {}) : 'Working';
}

/** Passes on the latest step at most once per interval. `tick` sends one that was held back. */
export function makeThrottle(write, intervalMs, now = Date.now) {
  let lastAt = -Infinity;
  let latest = null;
  let sent = null;
  const flush = () => {
    if (latest === null || latest === sent || now() - lastAt < intervalMs) return;
    lastAt = now();
    sent = latest;
    write(latest);
  };
  return {
    push(step) {
      latest = step;
      flush();
    },
    tick: flush,
  };
}

/** Paths a fix must never commit: copied-in reports hold screenshots, and the repo is public. */
export function forbiddenPaths(changedFiles) {
  return changedFiles.filter((file) => file === '.feedback' || file.startsWith('.feedback/'));
}

/** How many times a fix the infrastructure stopped is tried again before it stays failed. */
export const MAX_RETRIES = 3;
/** Minutes before a retry: long enough for whatever was busy (a build, the simulators) to settle. */
export const RETRY_MINUTES = 15;
const INFRA_SUMMARY = /ended without a result|ran past its|stopped unexpectedly|watcher hit an error|kept failing its checks/;

/**
 * Why a report failed: "infra" when the session never got to decide (time, crash, watcher error, a check gate that
 * kept failing), "decided" when the session itself wrote "failed". Records from before this field are read by summary.
 */
export function failureKind(status) {
  if (status?.state !== 'failed') return null;
  if (status.failure) return status.failure;
  return INFRA_SUMMARY.test(status.summary ?? '') ? 'infra' : 'decided';
}

/** The status for an infrastructure failure: when it will be tried again, in words for the phone. */
export function retryStatus({ summary, retries = 0, now = Date.now() }) {
  const last = retries >= MAX_RETRIES - 1;
  const retryAfter = new Date(now + RETRY_MINUTES * 60_000).toISOString();
  const note = last ? ' It stopped retrying; the work is kept on its branch.' : ` It will try again by itself in ${RETRY_MINUTES} minutes.`;
  return { state: 'failed', failure: 'infra', retries: last ? MAX_RETRIES : retries, retryAfter, summary: `${summary}${note}` };
}

/** Runner contention is not a failed check: leave the committed fix queued on its branch. */
export function capacityStatus({ now = Date.now() } = {}) {
  return {
    state: 'fixing', phase: 'ios_checks', step: 'Waiting for AgentRunner capacity; checks will resume automatically.',
    stepAt: new Date(now).toISOString(), capacityAfter: new Date(now + 5 * 60_000).toISOString(),
  };
}

/** A checks-only retry has not really started if it could not get capacity. */
export function capacityRetryState(retries, charged) {
  return { retries: Math.max(0, retries - Number(charged)), capacityRetry: charged || undefined };
}

/** Where a fix works: its existing worktree, the kept branch in a new worktree, or a fresh branch from master. */
export function placement({ worktreeExists, branchExists, commitsAhead }) {
  if (worktreeExists) return 'reuse';
  if (branchExists && commitsAhead > 0) return 'readd';
  return 'fresh';
}

/** A report's branch is deleted only when master already has everything on it. */
export const branchToDelete = ({ commitsAhead }) => commitsAhead === 0;

/** The lock holder is a watcher only if its command line says so (a reused pid after a reboot isn't). */
export const isWatcherCommand = (command) => /scripts\/feedback\/watcher\.mjs/.test(command ?? '');

/** What a check's run means for the fix: passed, ran out of time (the infrastructure's problem), named UI failures, or a problem in the fix. */
export function gateOutcome({ ok, timedOut, output = '' }) {
  if (ok) return { kind: 'pass' };
  if (timedOut) return { kind: 'infra' };
  const line = output.split('\n').reverse().find((row) => row.startsWith('VERIFY_RESULT '));
  if (line) {
    try {
      const summary = JSON.parse(line.slice('VERIFY_RESULT '.length));
      if (summary?.ok === false && summary.deferred === 'heavy_lock_busy') return { kind: 'deferred' };
      if (summary?.infra === true) return { kind: 'infra' };
    } catch { /* malformed output is an ordinary verification problem */ }
  }
  return parseIosFailures(output) ? { kind: 'ui_failures' } : { kind: 'problem' };
}

/** Pids whose working folder is inside the worktree (from `lsof -d cwd -Fpn`), other than the watcher itself. */
export function leftoverPids(lsofOutput, worktree, self) {
  const pids = []; let pid = null;
  for (const line of lsofOutput.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1));
    else if (line.startsWith('n') && pid && pid !== self && (line.slice(1) === worktree || line.slice(1).startsWith(`${worktree}/`))) pids.push(pid);
  }
  return [...new Set(pids)];
}

/** Of the processes in the worktree, the ones the session could have started: begun after it, with no terminal. */
export const sessionLeftovers = (rows, sessionStart) => rows.filter((r) => r.startedAt >= sessionStart && r.tty === '??').map((r) => r.pid);

/** At most this many reports a day are filed by the background run on master; past it, Eric is told instead. */
export const MAX_REGRESSION_REPORTS_PER_DAY = 2;
// Keep the reporting device for UI tests. A DealKit failure requires the whole Swift package suite.
export function regressionChecks(report) {
  if (report?.source !== 'regression' || !Array.isArray(report.tests)) return [];
  return [...new Set(report.tests.filter((test) => typeof test === 'string')
    .map((test) => test.startsWith('dealkit|') ? 'dealkit' : test))];
}

/** A test whose regression report ended within this many days, and that fails again, goes to Eric, not to a new session. */
export const REGRESSION_REFILE_DAYS = 7;

/** What the apps call an automatic report, from its "where|Class/testName" entries. */
export function regressionTitle(tests) {
  const [where, test] = tests[0].split('|');
  if (where === 'build') return 'The app no longer builds';
  const name = (test.split('/').pop() ?? '').replace(/^test/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').toLowerCase().trim().replace('*', '');
  const place = where === 'dealkit' ? 'Swift' : where.startsWith('iPad') ? 'iPad' : 'iPhone';
  const more = tests.length > 1 ? ` (and ${tests.length - 1} more)` : '';
  return `${place} test failed: ${name || 'the whole suite'}${more}`;
}

/**
 * Which of master's new failures become reports. The background run must not start a loop of
 * automatic fixes: a failing test gets one open report at a time, a test that fails again soon after
 * its report ended (fixed or not) is held for Eric, and only a few reports are filed a day.
 * @param {Record<string, string[]>} newFailures where ('dealkit' or a device) → tests
 * @param {{ id: string, tests: string[], at: string, status?: any }[]} earlier regression reports, with their index status
 * @returns {{ file: string[], held: { test: string, why: string }[] }} tests as "where|Class/test"
 */
export function regressionFiling(newFailures, earlier, now = Date.now(), commit = undefined) {
  const keys = Object.entries(newFailures).flatMap(([where, tests]) => tests.map((t) => `${where}|${t}`));
  const open = (r) => !r.status || ['received', 'fixing', 'needs_you'].includes(r.status.state)
    || (r.status.state === 'failed' && failureKind(r.status) === 'infra' && (r.status.retries ?? 0) < MAX_RETRIES);
  const recent = (r, days) => now - Date.parse(r.at) < days * 86_400_000;
  const filedToday = earlier.filter((r) => recent(r, 1)).length;
  const file = [];
  const held = [];
  for (const key of keys) {
    const mine = earlier.filter((r) => r.tests.includes(key));
    // The watcher was interrupted after filing: the same run's failures come back, whatever became of the report.
    const same = commit && mine.find((r) => r.commit === commit);
    if (same) { held.push({ test: key, why: `report ${same.id} already covers this commit` }); continue; }
    if (mine.some(open)) { held.push({ test: key, why: `report ${mine.find(open).id} is already on it` }); continue; }
    const ended = mine.find((r) => recent(r, REGRESSION_REFILE_DAYS));
    if (ended) { held.push({ test: key, why: `it failed again after report ${ended.id} (${ended.status?.state ?? 'ended'}), so it needs you` }); continue; }
    file.push(key);
  }
  if (file.length && filedToday >= MAX_REGRESSION_REPORTS_PER_DAY) {
    return { file: [], held: [...held, ...file.map((test) => ({ test, why: `already ${filedToday} automatic reports today` }))] };
  }
  return { file, held };
}
