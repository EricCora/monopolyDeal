import { describe, expect, it } from 'vitest';
import {
  buildFromLog, failedTestNames, forbiddenPaths, isAppChange, makeThrottle, needsIosVerify, newFailures, nextWork, parseGitLog, parseIosFailures, readResult, stepFromEvent,
  missingResult, gateOutcome, capacityRetryState, capacityStatus, leftoverPids, sessionLeftovers, MAX_RETRIES, failureKind, retryStatus, placement, branchToDelete, isWatcherCommand,
  regressionChecks, regressionFiling, regressionTitle, resumeGate, MAX_REGRESSION_REPORTS_PER_DAY,
// @ts-expect-error plain JS module without types
} from '../../scripts/feedback/plan.mjs';

const empty = { reportIds: [], installRequests: [], replies: {}, platforms: {} };

describe('report watcher planning', () => {
  it('has nothing to do on an empty inbox', () => {
    expect(nextWork({ reports: {}, install: null }, empty)).toBeNull();
  });

  it('takes the oldest new report and skips test reports', () => {
    const work = nextWork({ reports: { '20261112-090000-aaaa': { state: 'fixed' } }, install: null }, {
      ...empty,
      reportIds: ['20261112-110000-cccc', '20261112-090000-aaaa', '20261112-100000-bbbb', '20261112-080000-tttt', 'README.md'],
      platforms: { '20261112-080000-tttt': 'test' },
    });
    expect(work).toEqual({ kind: 'report', id: '20261112-100000-bbbb' });
  });

  it('puts a new install request ahead of reports, and only once', () => {
    const inbox = { ...empty, reportIds: ['20261112-100000-bbbb'], installRequests: ['2026-11-12T10-00-00-000Z'] };
    expect(nextWork({ reports: {}, install: null }, inbox)).toEqual({ kind: 'install', request: '2026-11-12T10-00-00-000Z' });
    const done = { reports: {}, install: { state: 'installed', request: '2026-11-12T10-00-00-000Z' } };
    expect(nextWork(done, inbox)).toEqual({ kind: 'report', id: '20261112-100000-bbbb' });
  });

  it('retries an install that is waiting for the phone, after any new reports', () => {
    const index = { reports: {}, install: { state: 'waiting', request: 'r1' } };
    expect(nextWork(index, { ...empty, installRequests: ['r1'] })).toEqual({ kind: 'install', request: 'r1', retry: true });
    expect(nextWork(index, { ...empty, installRequests: ['r1'], reportIds: ['20261112-100000-bbbb'] }))
      .toEqual({ kind: 'report', id: '20261112-100000-bbbb' });
  });

  it('answers unread replies to a question before new reports', () => {
    const index = { reports: { '20261112-090000-aaaa': { state: 'needs_you', repliesSeen: ['a.json'] } }, install: null };
    const inbox = { ...empty, reportIds: ['20261112-090000-aaaa', '20261112-100000-bbbb'], replies: { '20261112-090000-aaaa': ['a.json', 'b.json'] } };
    expect(nextWork(index, inbox)).toEqual({ kind: 'reply', id: '20261112-090000-aaaa', replies: ['b.json'] });
  });

  it('stops resuming a fix that keeps hitting errors', () => {
    expect(nextWork({ reports: { '20261112-090000-aaaa': { state: 'fixing', errors: 1 } }, install: null }, empty))
      .toEqual({ kind: 'report', id: '20261112-090000-aaaa', resume: true });
    expect(nextWork({ reports: { '20261112-090000-aaaa': { state: 'fixing', errors: 2 } }, install: null }, empty)).toBeNull();
  });

  it('picks a half-finished fix back up', () => {
    expect(nextWork({ reports: { '20261112-090000-aaaa': { state: 'fixing' } }, install: null }, empty))
      .toEqual({ kind: 'report', id: '20261112-090000-aaaa', resume: true });
  });

  it('runs iOS checks only for app or rule changes', () => {
    expect(needsIosVerify(['src/ui/table/Hand.tsx'])).toBe(false);
    expect(needsIosVerify(['src/engine/rules.ts'])).toBe(true);
    expect(needsIosVerify(['apps/ios/App/Views/Table/TableView.swift'])).toBe(true);
  });

  it('treats a missing or malformed result as a failure', () => {
    expect(readResult(null).outcome).toBe('failed');
    expect(readResult({ outcome: 'merged' }).outcome).toBe('failed');
    expect(readResult({ outcome: 'needs_you', question: 'Blue or green?' })).toEqual({ outcome: 'needs_you', summary: '', question: 'Blue or green?' });
  });

  it('keeps a "no change needed" result apart from a failure', () => {
    expect(readResult({ outcome: 'no_change', summary: 'Looks like a test of the button.' }))
      .toEqual({ outcome: 'no_change', summary: 'Looks like a test of the button.', question: undefined });
  });

  it('does not pick a no-change report up again', () => {
    expect(nextWork({ reports: { '20261118-200336-7561': { state: 'no_change' } }, install: null }, {
      ...empty, reportIds: ['20261118-200336-7561'],
    })).toBeNull();
  });
});

describe('report watcher iOS gate', () => {
  it('reads the failures ios:verify names', () => {
    {
      const out = 'noise\nIOS_VERIFY_UI_FAILURES {"iPhone 18 Pro Max":["PlaytestRoundTests/testA","SmokeTests/testB"]}\n';
      const branch = parseIosFailures(out);
      expect(branch).toEqual({ 'iPhone 18 Pro Max': ['PlaytestRoundTests/testA', 'SmokeTests/testB'] });
      expect(parseIosFailures('swift test failed')).toBeNull();
      expect(newFailures(branch, { 'iPhone 18 Pro Max': ['PlaytestRoundTests/testA'] })).toEqual({ 'iPhone 18 Pro Max': ['SmokeTests/testB'] });
      expect(newFailures({ iPad: ['*'] }, { iPad: ['*'] })).toEqual({ iPad: ['*'] });
      expect(newFailures(branch, branch)).toEqual({});
      expect(failedTestNames({ a: ['x', 'y'], b: ['x'] })).toEqual(['x', 'y']);
      expect(forbiddenPaths(['src/a.ts', '.feedback/1/screenshot.jpg'])).toEqual(['.feedback/1/screenshot.jpg']);
    }
  });
});

describe('report watcher build notes', () => {
  // `git log --format=%x1e%h%x09%cI%x09%s --name-only`, as the watcher runs it.
  const raw = [
    '\x1e132fe35\t2026-11-18T13:36:04-08:00\tGive each deck picker card its own identifier\n\napps/ios/App/Views/DeckPicker.swift\n',
    '\x1e53115cf\t2026-11-18T13:35:13-08:00\tTest holding and dragging a seat\n\napps/ios/AppUITests/NearbyTests.swift\n',
    '\x1eaaaa111\t2026-11-18T12:30:00-08:00\tOpen the match in progress\n\nsrc/ui/Home.tsx\nsrc/test/home.test.tsx\n',
    '\x1e6291017\t2026-11-18T12:13:03-08:00\tShow "No change needed"\n\nscripts/feedback/watcher.mjs\n',
  ].join('');

  it('counts only app code, not tests or tooling, as an app change', () => {
    expect(isAppChange(['src/ui/Home.tsx'])).toBe(true);
    expect(isAppChange(['apps/ios/App/Views/Home.swift'])).toBe(true);
    expect(isAppChange(['src/test/home.test.tsx', 'apps/ios/AppUITests/A.swift', 'apps/ios/DealKit/Tests/B.swift'])).toBe(false);
    expect(isAppChange(['scripts/feedback/watcher.mjs', 'docs/a.md'])).toBe(false);
  });

  it('reads the log with each commit\'s files', () => {
    const entries = parseGitLog(raw);
    expect(entries).toHaveLength(4);
    expect(entries[2]).toEqual({ commit: 'aaaa111', at: '2026-11-18T12:30:00-08:00', subject: 'Open the match in progress', files: ['src/ui/Home.tsx', 'src/test/home.test.tsx'] });
  });

  it('offers the newest app change, tagging commits that fixed a report', () => {
    const reports = { '20261118-235940-rno7': { state: 'fixed', commits: ['aaaa111'] } };
    const build = buildFromLog(parseGitLog(raw), reports, ['20261118-235940-rno7']);
    expect(build).toMatchObject({ commit: '132fe35', committedAt: '2026-11-18T13:36:04-08:00', reports: ['20261118-235940-rno7'] });
    expect(build.log.map((entry: { commit: string; app: boolean; report?: string }) => [entry.commit, entry.app, entry.report])).toEqual([
      ['132fe35', true, undefined], ['53115cf', false, undefined], ['aaaa111', true, '20261118-235940-rno7'], ['6291017', false, undefined],
    ]);
    expect(buildFromLog(parseGitLog(raw).slice(3), {}, [])).toBeNull();
  });
});

describe('report watcher live progress', () => {
  const tool = (name: string, input: Record<string, unknown>) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } });

  it('turns agent tool calls into short steps, without paths, arguments or output', () => {
    expect(stepFromEvent(tool('Edit', { file_path: '/Users/x/fix/apps/ios/App/Views/HomeView.swift', old_string: 'secret' }))).toBe('Editing HomeView.swift');
    expect(stepFromEvent(tool('Read', { file_path: '/a/b/src/ui/Home.tsx' }))).toBe('Reading Home.tsx');
    expect(stepFromEvent(tool('Bash', { command: 'npm run quality 2>&1 | tail', description: 'Run checks' }))).toBe('Running npm run quality');
    expect(stepFromEvent(tool('Bash', { command: 'npx vitest run src/test/home.test.tsx' }))).toBe('Running tests');
    expect(stepFromEvent(tool('Bash', { command: 'git commit -m "token=abc"' }))).toBe('Using git');
    expect(stepFromEvent(tool('Bash', { command: 'FOO=bar /usr/bin/xcrun simctl list' }))).toBe('Running xcrun');
    expect(stepFromEvent(tool('Grep', { pattern: 'x' }))).toBe('Searching the code');
    expect(stepFromEvent({ type: 'user', message: { content: [{ type: 'tool_result', content: 'output' }] } })).toBeNull();
    expect(stepFromEvent({ type: 'result', result: 'done' })).toBeNull();
  });

  it('writes at most once per interval, and always the latest step', () => {
    let clock = 0;
    const written: string[] = [];
    const throttle = makeThrottle((step: string) => written.push(step), 30_000, () => clock);
    throttle.push('Reading a.ts');
    clock = 5_000;
    throttle.push('Editing a.ts');
    throttle.push('Editing b.ts');
    expect(written).toEqual(['Reading a.ts']);
    clock = 31_000;
    throttle.tick();
    expect(written).toEqual(['Reading a.ts', 'Editing b.ts']);
    clock = 70_000;
    throttle.tick();
    expect(written).toHaveLength(2);
  });
});

describe('report watcher when a session ends without a result', () => {
  it('asks a session that committed work to wrap up once, instead of throwing the work away', () => {
    expect(missingResult({ timedOut: true, commitsAhead: 1, wrappedUp: false, minutes: 60, branch: 'fix/report-x' }).action).toBe('wrap_up');
    expect(missingResult({ timedOut: false, commitsAhead: 2, wrappedUp: false, minutes: 60, branch: 'fix/report-x' }).action).toBe('wrap_up');
  });

  it('fails with a reason Eric can act on when there is nothing to wrap up', () => {
    const timedOut = missingResult({ timedOut: true, commitsAhead: 0, wrappedUp: false, minutes: 60, branch: 'fix/report-x' });
    expect(timedOut.action).toBe('fail');
    expect(timedOut.summary).toMatch(/60 minutes/);
    const crashed = missingResult({ timedOut: false, commitsAhead: 0, wrappedUp: false, minutes: 60, branch: 'fix/report-x' });
    expect(crashed.action).toBe('fail');
    expect(crashed.summary).not.toBe('The fix session ended without a result.');
  });

  it('keeps the branch name in the failure once a wrap-up also gave no result', () => {
    const result = missingResult({ timedOut: true, commitsAhead: 3, wrappedUp: true, minutes: 60, branch: 'fix/report-x' });
    expect(result.action).toBe('fail');
    expect(result.summary).toContain('fix/report-x');
  });

  it('marks a missing result.json as missing, so the watcher can tell it from a real failure', () => {
    expect(readResult(null).missing).toBe(true);
    expect(readResult({ outcome: 'failed', summary: 'Needs a rule change.' }).missing).toBeUndefined();
  });
});

// 2026-11-27: two reports (rno7, vpgu) ran out of time and stayed "failed" for good, with their work on a branch.
// Eric shouldn't have to resubmit: a failure the infrastructure caused is retried by itself, in place.
describe('report watcher recovery', () => {
  const at = Date.parse('2026-11-28T12:00:00Z');
  const failed = (extra: object) => ({ reports: { '20261127-080654-vpgu': { state: 'failed', ...extra } }, install: null });

  it('tells a failure the infrastructure caused from one the session decided', () => {
    expect(failureKind({ state: 'failed', failure: 'infra' })).toBe('infra');
    expect(failureKind({ state: 'failed', failure: 'decided' })).toBe('decided');
    // Records written before this existed: a missing result, a timeout, a crash, a watcher error.
    expect(failureKind({ state: 'failed', summary: 'The fix session ended without a result.' })).toBe('infra');
    expect(failureKind({ state: 'failed', summary: 'The fix session ran past its 60 minutes and was stopped before reporting back.' })).toBe('infra');
    expect(failureKind({ state: 'failed', summary: 'The watcher hit an error and stopped: boom' })).toBe('infra');
    expect(failureKind({ state: 'failed', summary: 'This needs a change to the rules.' })).toBe('decided');
    expect(failureKind({ state: 'fixed' })).toBeNull();
  });

  it('retries an infrastructure failure by itself, in place, once its cool-down has passed', () => {
    expect(nextWork(failed({ failure: 'infra', retries: 0, retryAfter: '2026-11-28T11:00:00Z' }), empty, at))
      .toEqual({ kind: 'report', id: '20261127-080654-vpgu', resume: true, retry: true });
    expect(nextWork(failed({ failure: 'infra', retries: 0, retryAfter: '2026-11-28T13:00:00Z' }), empty, at)).toBeNull();
    // The legacy record has neither field: retried straight away.
    expect(nextWork(failed({ summary: 'The fix session ended without a result.' }), empty, at))
      .toEqual({ kind: 'report', id: '20261127-080654-vpgu', resume: true, retry: true });
  });

  it('defers checks on the kept fix without ever charging a failure retry', () => {
    const id = '20261127-080654-vpgu';
    const pending = { state: 'fixing', checksOnly: true, fixSummary: 'Committed fix', retries: MAX_RETRIES - 1 };
    let status = pending;
    for (let i = 0; i < MAX_RETRIES + 2; i += 1) {
      const now = at + i * 5 * 60_000;
      status = { ...status, ...capacityStatus({ now }) };
      expect(status).toMatchObject({ state: 'fixing', checksOnly: true, retries: pending.retries });
      expect(failureKind(status)).toBeNull();
      const index = { reports: { [id]: status }, install: null };
      expect(nextWork(index, empty, now)).toBeNull();
      expect(nextWork(index, { ...empty, installRequests: ['install-now'] }, now))
        .toEqual({ kind: 'install', request: 'install-now' });
      expect(nextWork(index, empty, now + 5 * 60_000))
        .toEqual({ kind: 'report', id, resume: true });
      expect(resumeGate(status, 1)).toEqual({ outcome: 'fixed', summary: 'Committed fix' });
    }
  });

  it('does not charge a retry when a checks-only retry encounters a busy runner', () => {
    expect(capacityRetryState(2, true)).toEqual({ retries: 1, capacityRetry: true });
    expect(capacityRetryState(2, false)).toEqual({ retries: 2, capacityRetry: undefined });
  });

  it('distinguishes a structured lock deferral from a failed or incomplete verification', () => {
    const result = (summary: object) => ({ ok: false, timedOut: false, output: `VERIFY_RESULT ${JSON.stringify(summary)}` });
    expect(gateOutcome(result({ ok: false, deferred: 'heavy_lock_busy' }))).toEqual({ kind: 'deferred' });
    expect(gateOutcome({ ...result({ ok: false, deferred: 'heavy_lock_busy' }), timedOut: true })).toEqual({ kind: 'infra' });
    expect(gateOutcome(result({ ok: false, infra: true, reason: 'room server did not start' }))).toEqual({ kind: 'infra' });
    expect(gateOutcome(result({ ok: false, reason: 'busy' }))).toEqual({ kind: 'problem' });
  });

  it('gives up after a few retries, and never retries a failure the session decided', () => {
    expect(nextWork(failed({ failure: 'infra', retries: MAX_RETRIES }), empty, at)).toBeNull();
    expect(nextWork(failed({ failure: 'decided', summary: 'Needs a rule change.' }), empty, at)).toBeNull();
  });

  it('takes new reports and replies before a retry', () => {
    const index = failed({ failure: 'infra', retries: 0 });
    expect(nextWork(index, { ...empty, reportIds: ['20261128-090000-aaaa'] }, at)).toEqual({ kind: 'report', id: '20261128-090000-aaaa' });
  });

  it('says on the phone that it will try again by itself, and when', () => {
    const status = retryStatus({ summary: 'The fix session ran past its 60 minutes and was stopped before reporting back.', retries: 0, now: at });
    expect(status).toMatchObject({ state: 'failed', failure: 'infra', retries: 0 });
    expect(Date.parse(status.retryAfter)).toBeGreaterThan(at);
    expect(status.summary).toMatch(/try again by itself/);
    const last = retryStatus({ summary: 'x', retries: MAX_RETRIES - 1, now: at });
    expect(last.summary).not.toMatch(/try again by itself/);
    expect(last.summary).toMatch(/kept on its branch|branch/);
  });
});

describe('report watcher never discards work', () => {
  it('reuses the worktree, re-adds it on the kept branch, or starts fresh only when nothing is kept', () => {
    expect(placement({ worktreeExists: true, branchExists: true, commitsAhead: 1 })).toBe('reuse');
    expect(placement({ worktreeExists: false, branchExists: true, commitsAhead: 2 })).toBe('readd');
    expect(placement({ worktreeExists: false, branchExists: true, commitsAhead: 0 })).toBe('fresh');
    expect(placement({ worktreeExists: false, branchExists: false, commitsAhead: 0 })).toBe('fresh');
  });

  it('deletes a branch only when master already has everything on it', () => {
    expect(branchToDelete({ commitsAhead: 0 })).toBe(true);
    expect(branchToDelete({ commitsAhead: 3 })).toBe(false);
  });
});

describe('report watcher lock', () => {
  // After a crash or reboot the old pid can belong to another program; launchd would then restart a watcher that
  // exits at once, forever.
  it('counts only a running watcher as holding the lock', () => {
    expect(isWatcherCommand('/opt/homebrew/opt/node@22/bin/node /Users/x/Developer/monopolyDeal/scripts/feedback/watcher.mjs')).toBe(true);
    expect(isWatcherCommand('/usr/libexec/trustd')).toBe(false);
    expect(isWatcherCommand('')).toBe(false);
  });
});

// 2026-11-28 replay of the See All report: the gate's full iOS suite took 67 minutes on iPhone alone, ran past its
// 90-minute cap on iPad, and the watcher sent "ios:verify failed before the UI tests" back to the session as if the
// fix were at fault (and left xcodebuild running). A check that runs out of time is the infrastructure's problem.
describe('report watcher check outcomes', () => {
  it('treats a check that ran out of time as an infrastructure problem, never as the fix failing', () => {
    expect(gateOutcome({ ok: false, timedOut: true, output: 'partial' })).toEqual({ kind: 'infra' });
    expect(gateOutcome({ ok: true, timedOut: false, output: '' })).toEqual({ kind: 'pass' });
    expect(gateOutcome({ ok: false, timedOut: false, output: 'IOS_VERIFY_UI_FAILURES {"iPhone":["A/b"]}' }).kind).toBe('ui_failures');
    expect(gateOutcome({ ok: false, timedOut: false, output: 'build error' }).kind).toBe('problem');
  });
});

// Reuse of a passed gate moved into scripts/verify/run.mjs, keyed also by rules and environment (verify-select tests).

// 2026-11-29, vpgu dry run: the session reported "fixed" while its own background ios:verify still ran in the
// worktree; the gate's ios:verify then shared its room server and build cache, and 17 DealKit tests failed.
describe('report watcher leftovers', () => {
  it('finds every process still working in the worktree once the session has ended, but not the watcher', () => {
    const lsof = ['p100', 'fcwd', 'n/Users/x/work/fix-a', 'p200', 'fcwd', 'n/Users/x/work/fix-a/apps/ios', 'p300', 'fcwd', 'n/Users/x/work/fix-ab', 'p42', 'fcwd', 'n/Users/x/work/fix-a'].join('\n');
    expect(leftoverPids(lsof, '/Users/x/work/fix-a', 42)).toEqual([100, 200]);
  });
});

describe('report watcher leftovers, narrowly', () => {
  // The first version also stopped two unrelated shells whose working folder was the worktree. Only what the session
  // could have started counts: begun after it started, with no terminal.
  it('keeps processes from before the session, and anything attached to a terminal', () => {
    const start = Date.parse('2026-11-29T08:28:58Z');
    const rows = [
      { pid: 1, startedAt: Date.parse('2026-11-29T08:30:00Z'), tty: '??' },
      { pid: 2, startedAt: Date.parse('2026-11-29T07:00:00Z'), tty: '??' },
      { pid: 3, startedAt: Date.parse('2026-11-29T08:31:00Z'), tty: 'ttys004' },
    ];
    expect(sessionLeftovers(rows, start)).toEqual([1]);
  });
});

describe('filing reports for failures the background run finds on master', () => {
  const now = Date.parse('2026-11-29T12:00:00Z');
  const ago = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
  const failing = { 'iPhone 18 Pro Max': ['GameplayUITests/testMenusOpen'] };
  const key = 'iPhone 18 Pro Max|GameplayUITests/testMenusOpen';

  it('files a report for a new failure', () => {
    expect(regressionFiling(failing, [], now)).toEqual({ file: [key], held: [] });
  });

  it('files nothing while a report for that test is still open', () => {
    for (const status of [undefined, { state: 'fixing' }, { state: 'needs_you' }, { state: 'failed', summary: 'The fix session ended without a result.', retries: 1 }]) {
      const result = regressionFiling(failing, [{ id: 'r1', tests: [key], at: ago(2), status }], now);
      expect(result.file).toEqual([]);
      expect(result.held[0].why).toContain('already on it');
    }
  });

  it('names a report for the apps, and is picked up although it is already listed as received', () => {
    expect(regressionTitle([key])).toBe('iPhone test failed: menus open');
    expect(regressionTitle(['iPad Pro 13-inch (M5)|T/testAIPlaysOn', key])).toBe('iPad test failed: ai plays on (and 1 more)');
    expect(regressionTitle(['dealkit|*'])).toBe('Swift test failed: the whole suite');
    expect(regressionTitle(['build|the app or its UI tests do not build on master'])).toBe('The app no longer builds');
    const id = '20261231-090000-aaaa';
    const inbox = { installRequests: [], replies: {}, reportIds: [id], platforms: { [id]: 'ios' } };
    expect(nextWork({ reports: { [id]: { state: 'received', source: 'regression' } }, install: null }, inbox)).toEqual({ kind: 'report', id });
    expect(nextWork({ reports: { [id]: { state: 'needs_you', source: 'regression' } }, install: null }, inbox)).toBeNull();
  });

  it('files a failure once per commit, however far its report got before the watcher was interrupted', () => {
    for (const state of [undefined, 'fixing', 'fixed']) {
      const earlier = [{ id: 'r1', tests: [key], at: ago(1), commit: 'abc', status: state && { state } }];
      const result = regressionFiling(failing, earlier, now, 'abc');
      expect(result.file).toEqual([]);
      expect(result.held).toEqual([{ test: key, why: 'report r1 already covers this commit' }]);
    }
  });

  it('holds a test that fails again soon after its report ended, for Eric, instead of looping', () => {
    for (const state of ['fixed', 'no_change']) {
      const result = regressionFiling(failing, [{ id: 'r1', tests: [key], at: ago(30), status: { state } }], now);
      expect(result.file).toEqual([]);
      expect(result.held[0].why).toContain('needs you');
    }
    // A week later it's a new regression.
    expect(regressionFiling(failing, [{ id: 'r1', tests: [key], at: ago(24 * 8), status: { state: 'fixed' } }], now).file).toEqual([key]);
  });

  it('files at most two automatic reports a day', () => {
    const others = [1, 2].map((n) => ({ id: `r${n}`, tests: [`dealkit|T/t${n}`], at: ago(n), status: { state: 'fixed' } }));
    const result = regressionFiling(failing, others, now);
    expect(result.file).toEqual([]);
    expect(result.held[0].why).toContain('2 automatic reports today');
    expect(MAX_REGRESSION_REPORTS_PER_DAY).toBe(2);
  });
});

describe('interrupted gate', () => {
  it('recovers a finished session only when its committed fix was kept', () => {
    expect(resumeGate({ checksOnly: true, fixSummary: 'Fixed the bug' }, 2))
      .toEqual({ outcome: 'fixed', summary: 'Fixed the bug' });
    expect(resumeGate({ checksOnly: true, fixSummary: 'Fixed the bug' }, 0)).toBeNull();
    expect(resumeGate({ phase: 'fixing', sessionId: 'a' }, 2)).toBeNull();
  });
});

describe('regression verification context', () => {
  it('keeps the device for UI checks and requires DealKit for Swift failures', () => {
    expect(regressionChecks({ source: 'regression', tests: ['iPad Pro 13-inch (M5)|GameplayUITests/testMenusOpen', 'dealkit|ExampleTests/testSave', 'dealkit|ExampleTests/testLoad'] }))
      .toEqual(['iPad Pro 13-inch (M5)|GameplayUITests/testMenusOpen', 'dealkit']);
    expect(regressionChecks({ source: 'web', tests: ['dealkit|ExampleTests/testSave'] })).toEqual([]);
  });
});
