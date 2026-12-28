import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module without types
import { failureMessages, failureMoment } from '../../scripts/verify/failures.mjs';
// @ts-expect-error plain JS module without types
import { dealKitErrors } from '../../scripts/verify/ios.mjs';

const message = (name: string, line?: number) => ({ name, nodeType: 'Failure Message', ...(line ? { sourceLocation: { filePath: '/x/AppUITests/Prompt.swift', lineNumber: line } } : {}) });
const attempt = (name: string, ...children: object[]) => ({ name, nodeType: 'Repetition', children });
const suite = (...children: object[]) => ({ testNodes: [{ name: 'PromptUITests', nodeType: 'Test Suite', children }] });

describe('what a failed UI test looked like', () => {
  it('keeps the last attempt’s first message and its line', () => {
    const json = suite({ name: 'testA()', nodeType: 'Test Case', children: [attempt('First Run', message('early', 9)), attempt('Retry 1', message('XCTAssertTrue failed', 50), message('later', 51))] });
    expect(failureMessages(json)).toEqual({ 'PromptUITests/testA': { message: 'XCTAssertTrue failed', at: 'Prompt.swift:50' } });
  });

  it('keeps a flaky test’s failed attempt, a crash without a line, and nothing for a clean pass', () => {
    const json = suite(
      { name: 'testFlaky()', nodeType: 'Test Case', children: [attempt('First Run', message('slow', 3)), attempt('Retry 1')] },
      { name: 'testCrash()', nodeType: 'Test Case', children: [message('the app crashed')] },
      { name: 'testClean()', nodeType: 'Test Case' },
    );
    expect(failureMessages(json)).toEqual({ 'PromptUITests/testFlaky': { message: 'slow', at: 'Prompt.swift:3' }, 'PromptUITests/testCrash': { message: 'the app crashed' } });
  });

  it('drops the screen’s element list from a message', () => {
    expect(failureMessages(suite({ name: 'testA()', nodeType: 'Test Case', children: [message('No matches found for "hand" from input {(\n Window')] }))['PromptUITests/testA'].message).toBe('No matches found for "hand"');
  });

  it('finds the moment of failure in the failed attempt’s recording', () => {
    const video = (n: number, timestamp: number) => ({ suggestedHumanReadableName: 'Screen Recording 2026.mp4', exportedFileName: `${n}.mp4`, repetitionNumber: n, timestamp, isAssociatedWithFailure: false });
    const failed = (n: number, timestamp?: number) => ({ suggestedHumanReadableName: 'UI Snapshot', exportedFileName: 's', repetitionNumber: n, timestamp, isAssociatedWithFailure: true });
    expect(failureMoment([video(1, 100), failed(1, 112), video(2, 200), failed(2, 215)])).toEqual({ file: '2.mp4', seconds: 15 });
    expect(failureMoment([video(1, 100), failed(1, 112), video(2, 200)])).toEqual({ file: '1.mp4', seconds: 12 });
    expect(failureMoment([video(1, 100), failed(1)])).toEqual({ file: '1.mp4', seconds: null });
    expect(failureMoment([failed(1, 5)])).toBeNull();
    expect(failureMoment([])).toBeNull();
  });

  it('reads why a DealKit test failed from the log', () => {
    const log = '/x/Tests/a.swift:12: error: -[DealKitTests.StatsTests testLoss] : XCTAssertEqual failed: ("1") is not equal to ("2")\n/x/a.swift:13: error: -[DealKitTests.StatsTests testLoss] : second\n';
    expect(dealKitErrors(log)).toEqual({ 'StatsTests/testLoss': { message: 'XCTAssertEqual failed: ("1") is not equal to ("2")', at: 'a.swift:12' } });
  });
});

describe('what each run will do', () => {
  it('keeps one plan per run, removes it at exit, and clears those of dead runs', () => {
    const state = mkdtempSync(join(tmpdir(), 'md-plan-')), dir = join(state, 'verification-plans');
    try {
      mkdirSync(dir);
      const dead = spawnSync(process.execPath, ['-e', '']).pid;
      writeFileSync(join(dir, `${dead}.json`), '{}');
      writeFileSync(join(dir, `${process.pid}.json`), '{}');
      const child = `import { publishPlan } from './scripts/verify/claim.mjs'; import { readdirSync, readFileSync } from 'node:fs';
        publishPlan(${JSON.stringify(state)}, { ui: { phone: ['A/testB'] } });
        console.log(JSON.stringify([readdirSync(${JSON.stringify(dir)}).length, JSON.parse(readFileSync(${JSON.stringify(dir)} + '/' + process.pid + '.json')).ui]));`;
      const run = spawnSync(process.execPath, ['--input-type=module', '-e', child], { cwd: join(import.meta.dirname, '../..'), encoding: 'utf8' });
      expect(JSON.parse(run.stdout)).toEqual([2, { phone: ['A/testB'] }]);
      expect(readdirSync(dir)).toEqual([`${process.pid}.json`]);
    } finally { rmSync(state, { recursive: true, force: true }); }
  });
});
