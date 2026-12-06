import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module without types
import { failedTests, flakyRecord, resultsFromTestNodes, RETRY_ARGS, runnerCheckProblems } from '../../scripts/verify/ios.mjs';

// The shape `xcresulttool get test-results tests` gives for a run with -retry-tests-on-failure
// (recorded from RunnerSelfTests on the iPhone 18 Pro Max simulator, Xcode 27, 2026-12-06).
const caseNode = (name: string, result: string, attempts: [string, string, number][]) => ({
  name: `${name}()`, nodeType: 'Test Case', result, durationInSeconds: 0.05,
  children: attempts.map(([n, r, s]) => ({ name: n, nodeType: 'Repetition', result: r, durationInSeconds: s })),
});
const bundle = {
  testNodes: [{
    name: 'MonopolyDeal', nodeType: 'Test Plan', result: 'Failed', children: [{
      name: 'MonopolyDealUITests', nodeType: 'UI test bundle', result: 'Failed', children: [{
        name: 'RunnerSelfTests', nodeType: 'Test Suite', result: 'Failed', children: [
          caseNode('testAlwaysFails', 'Failed', [['First Run', 'Failed', 3.7], ['Retry 1', 'Failed', 0.2]]),
          caseNode('testFailsOnceThenPasses', 'Passed', [['First Run', 'Failed', 1.5], ['Retry 1', 'Passed', 2.5]]),
          { name: 'testClean()', nodeType: 'Test Case', result: 'Passed', durationInSeconds: 12.34 },
          { name: 'testSkipped()', nodeType: 'Test Case', result: 'Skipped', durationInSeconds: 0 },
        ],
      }],
    }],
  }],
};

describe('reading UI test results with in-run retries', () => {
  const results = resultsFromTestNodes(bundle);

  it('retries a failure inside the same run instead of starting another', () => {
    expect(RETRY_ARGS).toEqual(['-retry-tests-on-failure', '-test-iterations', '2']);
  });

  it('marks a pass that needed a retry as flaky, never as clean', () => {
    expect(results['RunnerSelfTests/testFailsOnceThenPasses']).toEqual({ result: 'Passed', seconds: 4, attempts: 2, flaky: true });
    expect(results['RunnerSelfTests/testClean']).toEqual({ result: 'Passed', seconds: 12.3, attempts: 1, flaky: false });
  });

  it('keeps a test that failed every attempt as a failure', () => {
    expect(results['RunnerSelfTests/testAlwaysFails']).toMatchObject({ result: 'Failed', attempts: 2, flaky: false });
    expect(results['RunnerSelfTests/testSkipped'].result).toBe('Skipped');
  });
});

describe('which tests failed', () => {
  const passed = { 'A/a': { result: 'Passed' }, 'A/b': { result: 'Passed', flaky: true } };

  it('names the failures', () => {
    expect(failedTests({ ...passed, 'A/c': { result: 'Failed' } }, ['A/a', 'A/b', 'A/c'], false)).toEqual(['A/c']);
  });

  it("doesn't call a run broken when xcodebuild only complained about a flaky pass", () => {
    expect(failedTests(passed, ['A/a', 'A/b'], false)).toEqual([]);
  });

  it('calls a run broken when it failed and a requested test has no result', () => {
    expect(failedTests(passed, ['A/a', 'A/b', 'A/missing'], false)).toEqual(['*']);
    expect(failedTests({}, 'all', false)).toEqual(['*']);
  });

  it('still flags a missing result when another test failed (the runner check always has one failure)', () => {
    expect(failedTests({ 'A/a': { result: 'Failed' } }, ['A/a', 'A/b'], false)).toEqual(['A/a', '*']);
  });
});

describe('the flake record', () => {
  it('adds each flaky pass with where it ran, and keeps the newest', () => {
    const before = Array.from({ length: 500 }, (_, i) => ({ test: `Old/t${i}`, device: 'iPhone', at: '2026-01-01T00:00:00.000Z' }));
    const after = flakyRecord(before, { 'iPhone 18 Pro Max': ['A/b'], 'iPad Pro 13-inch (M5)': [] }, { at: '2026-12-06T00:00:00.000Z', head: 'abc', checkout: '/x' });
    expect(after).toHaveLength(500);
    expect(after.at(-1)).toEqual({ test: 'A/b', device: 'iPhone 18 Pro Max', at: '2026-12-06T00:00:00.000Z', head: 'abc', checkout: '/x' });
  });
});

describe("the runner's check on itself", () => {
  const ok = {
    'RunnerSelfTests/testAlwaysFails': { result: 'Failed', attempts: 2, flaky: false },
    'RunnerSelfTests/testFailsOnceThenPasses': { result: 'Passed', attempts: 2, flaky: true },
    'GameplayUITests/testTappingACardStillOpensItsOptions': { result: 'Passed', attempts: 1, flaky: false },
  };

  it('passes when the planted failure fails twice and the planted flake passes on its retry', () => {
    expect(runnerCheckProblems(ok)).toEqual([]);
  });

  it('fails when a planted failure is missed, passed, or not retried', () => {
    expect(runnerCheckProblems({ ...ok, 'RunnerSelfTests/testAlwaysFails': { result: 'Passed', attempts: 1, flaky: false } })).toHaveLength(1);
    expect(runnerCheckProblems({ ...ok, 'RunnerSelfTests/testAlwaysFails': { result: 'Failed', attempts: 1, flaky: false } })).toHaveLength(1);
    expect(runnerCheckProblems({ ...ok, 'RunnerSelfTests/testFailsOnceThenPasses': { result: 'Passed', attempts: 1, flaky: false } })).toHaveLength(1);
    expect(runnerCheckProblems({ ...ok, 'RunnerSelfTests/testFailsOnceThenPasses': { result: 'Skipped', attempts: 1, flaky: false } })).toHaveLength(1);
    const missing: Record<string, unknown> = { ...ok };
    delete missing['RunnerSelfTests/testAlwaysFails'];
    expect(runnerCheckProblems(missing)).toHaveLength(1);
  });
});
