import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS verifier
import { argumentsFor, hostedResult } from '../../scripts/verify/overflow.mjs';
// @ts-expect-error plain JS verifier
import { DEVICES } from '../../scripts/verify/select.mjs';

const head = 'a'.repeat(40);
const flags = { base: 'b'.repeat(40), only: [], also: [] };
const payload = { plan: 'c'.repeat(64), flags, tree: 'd'.repeat(40), toolchain: { build: '27B52' } };
const test: string = 'Examples/testOne';
const plan = { tier: 'targeted', dealkit: true, ui: { phone: [test], pad: [test] } };
const expected = { payload, head, plan, index: {} };
function valid() {
  return { state: 'passed', id: 72, receipt: { sha: head, run: 72, selection: payload.plan, toolchain: { ...payload.toolchain },
    summary: { ok: true, tier: 'targeted', head, tree: payload.tree, base: flags.base, failures: {},
      uiTests: { [DEVICES.phone]: { [test]: { result: 'Passed' } }, [DEVICES.pad]: { [test]: { result: 'Passed' } } },
      steps: ['quality', 'room server', 'DealKit Swift tests', 'app build (for testing)', 'UI tests on ' + DEVICES.phone, 'UI tests on ' + DEVICES.pad]
        .map(name => ({ name, ok: true, tests: name.startsWith('DealKit') ? 147 : 1 })) } } };
}

describe('free macOS verification', () => {
  it('reconstructs only supported arguments', () => {
    expect(argumentsFor({ ...flags, also: [DEVICES.phone + '|' + test, 'dealkit'] })).toEqual(
      ['scripts/verify/run.mjs', '--force', '--base', flags.base, '--also', DEVICES.phone + '|' + test + ',dealkit']);
    expect(argumentsFor({ ...flags, ios: true, skipUi: true })).toEqual(['scripts/ios_verify.mjs', '--skip-ui']);
    expect(() => argumentsFor({ ...flags, only: ['--full'] })).toThrow();
    expect(() => argumentsFor({ ...flags, base: 'master' })).toThrow();
  });
  it('keeps provenance and preserves real failures and cancellation', () => {
    expect(hostedResult(valid(), expected)).toMatchObject({ ok: true, route: { backend: 'github-public', run: 72 } });
    const failed = valid();
    failed.receipt.summary.ok = false;
    failed.state = 'failed';
    expect(hostedResult(failed, expected)).toMatchObject({ ok: false });
    expect(hostedResult({ state: 'cancelled' }, expected)).toMatchObject({ ok: false, cancelled: true });
    expect(hostedResult({ state: 'pending' }, expected)).toMatchObject({ ok: false, deferred: 'remote_pending' });
  });
  it('rejects wrong identities, empty test runs, an absent device, partial coverage and unexpected skips', () => {
    const cases: ((r: ReturnType<typeof valid>) => void)[] = [
      r => { r.receipt.run++; }, r => { r.receipt.sha = flags.base; }, r => { r.receipt.selection = ''; },
      r => { r.receipt.toolchain.build = 'old'; }, r => { r.receipt.summary.tree = 'new'; },
      r => { r.receipt.summary.steps[2].tests = 0; }, r => { r.receipt.summary.steps.pop(); },
      r => { r.receipt.summary.uiTests[DEVICES.phone] = {}; },
      r => { r.receipt.summary.uiTests[DEVICES.pad][test].result = 'Skipped'; },
      r => { r.receipt.summary.steps[0].ok = false; },
    ];
    for (const change of cases) {
      const r = valid(); change(r);
      expect(hostedResult(r, expected)).toMatchObject({ ok: false, infra: true });
    }
    expect(hostedResult(valid(), { ...expected, plan: { ...plan, ui: { phone: [test, 'Other/testB'] } } })).toMatchObject({ ok: false });
  });
});

describe('hosted evidence boundaries', () => {
  it('rejects malformed steps, conflicting inner plans and invalid receipts without a crash', () => {
    const altered = [
      (r: ReturnType<typeof valid>) => Object.assign(r.receipt.summary.steps[1], {ok: 'false'}),
      (r: ReturnType<typeof valid>) => Object.assign(r.receipt.summary, {selection: 'wrong'}),
      (r: ReturnType<typeof valid>) => Object.assign(r.receipt.summary.uiTests[DEVICES.phone], {[test]: null}),
      (r: ReturnType<typeof valid>) => Object.assign(r.receipt.summary.steps[0], {skipped: true}),
      (r: ReturnType<typeof valid>) => Object.assign(r.receipt.summary, {failures: 'none'.slice(4)}),
    ];
    for (const mutate of altered) {
      const r = valid();
      mutate(r);
      expect(hostedResult(r, expected)).toMatchObject({ ok: false, infra: true });
    }
  });

  it('accepts a proven baseline failure only if it was never marked required', () => {
    const r = valid();
    const device = DEVICES.phone;
    const more = 'Other/testTwo';
    r.receipt.summary.uiTests[device][more] = { result: 'Failed' };
    Object.assign(r.receipt.summary, { preExisting: { [device]: [more] } });
    Object.assign(r.receipt.summary.steps[4], { ok: false, failed: [more] });
    r.receipt.summary.steps.push({ name: 'the same tests on master, ' + device, ok: true, tests: 1, ...{ failed: [more] } });
    const check = { ...expected, plan: { ...plan, ui: { phone: [test, more], pad: [test] } } };
    expect(hostedResult(r, check).ok).toBe(true);
    expect(hostedResult(r, { ...check, requiredUi: { [device]: [more] } }).ok).toBe(false);
    r.receipt.summary.steps.pop();
    expect(hostedResult(r, check).ok).toBe(false);
  });
});
