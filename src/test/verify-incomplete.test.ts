import { expect, it } from 'vitest';
// @ts-expect-error plain JS module
import { failedTests } from '../../scripts/verify/ios.mjs';

it('rejects a zero exit if the requested simulator tests produced no evidence', () => {
  expect(failedTests({}, 'all', true)).toEqual(['*']);
  expect(failedTests({ 'A/a': { result: 'Passed' } }, ['A/a', 'B/b'], true)).toEqual(['*']);
});
