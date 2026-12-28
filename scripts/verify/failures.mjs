#!/usr/bin/env node
/**
 * Keeps what a failed UI test looked like, as plain files the queue page can read: the message, the line
 * and a picture from Xcode's screen recording at the moment it failed. Result bundles hold all of that,
 * but in a private format, and only the last few are kept.
 *
 *   node scripts/verify/failures.mjs <bundle.xcresult>...   save them for bundles from earlier runs
 *
 * Written to failures/<bundle name>/index.json in the verify state folder. It never affects a result:
 * without ffmpeg, or when a recording can't be read, the message is kept without a picture.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const KEEP_MS = 7 * 86400_000;
const MOST = 12; // a broken build can fail everything: the first few pictures say enough

/** Class/test → { message, at } for each test with a failed attempt, from `get test-results tests`. */
export function failureMessages(json) {
  const out = {};
  const walk = (node, suite, test) => {
    if (node.nodeType === 'Test Case') test = `${suite}/${node.name.replace(/\(\)$/, '')}`;
    // Later attempts replace earlier ones; within an attempt the first message is the cause.
    if (node.nodeType === 'Repetition' && node.children?.some((c) => c.nodeType === 'Failure Message')) delete out[test];
    if (node.nodeType === 'Failure Message' && test && !out[test]) {
      const { filePath, lineNumber } = node.sourceLocation ?? {};
      // Xcode appends the whole screen's element list to some messages.
      out[test] = { message: node.name.split(/ from input \{/)[0].slice(0, 400), ...(filePath ? { at: `${basename(filePath)}:${lineNumber}` } : {}) };
    }
    for (const child of node.children ?? []) walk(child, node.nodeType === 'Test Suite' ? node.name : suite, test);
  };
  for (const node of json.testNodes ?? []) walk(node, '');
  return out;
}

/** The last failed attempt's recording and how many seconds into it the test failed (null: at its end). */
export function failureMoment(attachments) {
  const videos = attachments.filter((a) => /^Screen Recording/.test(a.suggestedHumanReadableName ?? ''));
  const failed = attachments.filter((a) => a.isAssociatedWithFailure);
  const attempt = Math.max(...(failed.length ? failed : videos).map((a) => a.repetitionNumber ?? 1));
  const video = videos.find((a) => (a.repetitionNumber ?? 1) === attempt);
  if (!video) return null;
  const at = Math.min(...failed.filter((a) => (a.repetitionNumber ?? 1) === attempt && a.timestamp).map((a) => a.timestamp));
  return { file: video.exportedFileName, seconds: Number.isFinite(at) && at > video.timestamp ? at - video.timestamp : null };
}

function picture(bundle, test, target) {
  const dir = mkdtempSync(join(tmpdir(), 'md-failure-'));
  try {
    const got = spawnSync('xcrun', ['xcresulttool', 'export', 'attachments', '--path', bundle, '--output-path', dir, '--test-id', `${test}()`], { stdio: 'ignore', timeout: 30_000 });
    if (got.status !== 0) return false;
    const moment = failureMoment(JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')).flatMap((t) => t.attachments ?? []));
    if (!moment) return false;
    const video = join(dir, moment.file);
    // A still screen records no new frames, so take the last frame of a short stretch, not one at an exact time.
    for (const stretch of [2, 15]) {
      const from = moment.seconds === null ? ['-sseof', `-${stretch}`] : ['-ss', String(Math.max(0, moment.seconds - stretch)), '-t', String(Math.min(stretch, moment.seconds))];
      spawnSync('ffmpeg', ['-v', 'error', '-y', ...from, '-i', video, '-vf', "scale='if(gt(iw,ih),1000,-2)':'if(gt(iw,ih),-2,1000)'", '-q:v', '5', '-update', '1', target], { stdio: 'ignore', timeout: 30_000 });
      if (existsSync(target)) break;
    }
    return existsSync(target);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Saves every failure in a result bundle. Best effort: any problem leaves the run's result alone. */
export function saveFailures(bundle, state, log = () => {}) {
  try {
    const root = join(state, 'failures');
    mkdirSync(root, { recursive: true, mode: 0o700 });
    for (const old of readdirSync(root)) if (Date.now() - statSync(join(root, old)).mtimeMs > KEEP_MS) rmSync(join(root, old), { recursive: true, force: true });
    const json = spawnSync('xcrun', ['xcresulttool', 'get', 'test-results', 'tests', '--path', bundle], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 30_000 });
    if (json.status !== 0) return;
    const tests = failureMessages(JSON.parse(json.stdout));
    if (!Object.keys(tests).length) return;
    const dir = join(root, basename(bundle, '.xcresult'));
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    Object.entries(tests).slice(0, MOST).forEach(([test, saved], i) => {
      if (picture(bundle, test, join(dir, `${i + 1}.jpg`))) saved.picture = `${i + 1}.jpg`;
    });
    writeFileSync(join(dir, 'index.json'), JSON.stringify({ tests }));
  } catch (error) { log(`  (could not save the failure pictures: ${error.message})`); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const state = process.env.MD_VERIFY_STATE ?? join(homedir(), 'Library/Application Support/MonopolyDealVerify');
  for (const bundle of process.argv.slice(2)) saveFailures(bundle, state, console.log);
}
