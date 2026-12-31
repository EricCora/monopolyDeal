// The background run of the whole suite: what each piece is called, and what survives an interruption.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module without types
import { chunkLabel, keepReport, writeState } from '../../scripts/verify/sweep.mjs';

const chunks = [
  { kind: 'dealkit', key: 'dealkit' },
  { kind: 'ui', key: 'phone:0' }, { kind: 'ui', key: 'phone:1' },
  { kind: 'ui', key: 'pad:0' }, { kind: 'ui', key: 'pad:1' }, { kind: 'ui', key: 'pad:2' },
];

describe('naming a piece of the full test', () => {
  it('says which device and which part, counting from one', () => {
    expect(chunks.map((c) => chunkLabel(c, chunks))).toEqual([
      'Full test of the Swift game code',
      'Full test on iPhone, part 1 of 2', 'Full test on iPhone, part 2 of 2',
      'Full test on iPad, part 1 of 3', 'Full test on iPad, part 2 of 3', 'Full test on iPad, part 3 of 3',
    ]);
  });
});

describe('a failure report that was interrupted', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'md-sweep-')); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });
  const summary = { state: 'complete', sha: 'abc', newFailures: { dealkit: ['T/testA'] } };
  const saved = () => JSON.parse(readFileSync(join(dir, 'regression.json'), 'utf8'));
  /** An empty folder is no repository, so getting any further than the saved report fails. */
  const step = (...args: string[]) => {
    const r = spawnSync(process.execPath, ['scripts/verify/regression.mjs', '--repo', dir, ...args], {
      cwd: join(import.meta.dirname, '../..'), encoding: 'utf8', timeout: 20_000, env: { ...process.env, MD_VERIFY_STATE: dir },
    });
    expect(r.status, r.stderr).toBe(0);
    return JSON.parse(r.stdout.split('REGRESSION ')[1]);
  };

  it('is handed over again on every call until the watcher says it is filed', () => {
    writeState(join(dir, 'regression.json'), keepReport({ sha: 'abc', done: {}, lastComplete: { sha: 'abc' } }, summary));
    expect(step()).toEqual(summary);
    expect(step()).toEqual(summary);
    expect(step('--filed', 'other')).toEqual({ state: 'idle', sha: 'abc', newFailures: {} });
    expect(step()).toEqual(summary);
    step('--filed', 'abc');
    expect(saved()).toEqual({ sha: 'abc', done: {}, lastComplete: { sha: 'abc' } });
  });

  it('keeps nothing when nothing new failed', () => {
    expect(keepReport({ sha: 'abc' }, { ...summary, newFailures: {} })).toEqual({ sha: 'abc' });
  });

  it('replaces the saved progress in one step, never in place', () => {
    const file = join(dir, 'regression.json');
    writeFileSync(file, '{"sha":"old"}');
    writeState(file, { sha: 'new' });
    expect(saved()).toEqual({ sha: 'new' });
    expect(readdirSync(dir)).toEqual(['regression.json']);
  });
});
