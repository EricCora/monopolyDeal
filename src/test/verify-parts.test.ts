import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module without types
import { combine, PARTS, shareOf } from '../../scripts/verify/parts.mjs';
// @ts-expect-error plain JS module without types
import { DEVICES, RUNNER_SELF_TESTS } from '../../scripts/verify/select.mjs';

type Result = { result: string; seconds?: number };
type Step = { name: string; ok: boolean; tests?: number };
type Share = { ui: Record<string, string[]>; required: Record<string, string[]>; preflight: string; dealkit: boolean; replay: boolean };
type Summary = { ok: boolean; part: string; head: string; selection: string; tier: string; steps: Step[]; uiTests: Record<string, Record<string, Result>>; failures: Record<string, string[]>; preExisting: Record<string, string[]>; flaky: Record<string, string[]> };
type All = Record<string, Summary | null>;
type Parts = Record<string, Summary>;
const tests = ['A/one', 'A/two', 'B/three', 'B/four', 'B/five', ...RUNNER_SELF_TESTS];
const whole = { tier: 'full', preflight: 'quality', replay: true, planDiff: false, dealkit: true, runnerCheck: true, allTests: tests, ui: { phone: tests, pad: tests }, required: { phone: ['A/one'], pad: [] } };
const expected = { plan: whole, head: 'abc', selection: 'plan-1' };

/** What run.mjs writes for one part when everything went well. */
function ran(part: string, plan: object = whole): Summary {
  const share: Share = shareOf(plan, part), uiTests: Summary['uiTests'] = {}, steps: Step[] = [];
  if (share.preflight !== 'none') steps.push({ name: 'quality', ok: true }, { name: 'replay', ok: true }, { name: 'DealKit Swift tests (900 tests)', ok: true, tests: 900 });
  for (const [kind, list] of Object.entries(share.ui)) {
    if (!list.length) continue;
    const name = DEVICES[kind];
    uiTests[name] = Object.fromEntries(list.filter((t) => !RUNNER_SELF_TESTS.includes(t)).map((t) => [t, { result: 'Passed', seconds: 1 }]));
    if (list.some((t) => RUNNER_SELF_TESTS.includes(t))) steps.push({ name: `the runner's check on itself, ${name}`, ok: true });
  }
  return { ok: true, part, head: 'abc', selection: 'plan-1', tier: 'full', steps, uiTests, failures: {}, preExisting: {}, flaky: {} };
}
const all = () => Object.fromEntries(PARTS.map((p: string) => [p, ran(p)])) as Parts;
const changed = (change: (s: Parts) => void) => { const s = all(); change(s); return combine({ ...expected, summaries: s }); };

describe('a full check in parts', () => {
  it('gives every test on every device to exactly one part, and the rest to the first', () => {
    const shares: Share[] = PARTS.map((p: string) => shareOf(whole, p));
    for (const kind of ['phone', 'pad']) expect(shares.flatMap((s: Share) => s.ui[kind]).sort()).toEqual([...tests].sort());
    expect(shares.filter((s: Share) => s.preflight !== 'none' || s.dealkit || s.replay)).toHaveLength(1);
    expect(shares.map((s: Share) => s.ui.phone.filter((t: string) => RUNNER_SELF_TESTS.includes(t)).length).sort()).toEqual([0, 0, 0, 0, 2]);
    expect(shareOf(whole, 'phone-1').required.phone.concat(shareOf(whole, 'phone-2').required.phone)).toEqual(['A/one']);
    expect(() => shareOf(whole, 'watch')).toThrow();
  });
  it('passes when every part did its share, and adds them up', () => {
    const result = combine({ ...expected, summaries: all() });
    expect(result.reason).toBeUndefined();
    expect(result).toMatchObject({ ok: true, tier: 'full', head: 'abc', selection: 'plan-1' });
    for (const name of Object.values(DEVICES) as string[]) expect(Object.keys(result.uiTests[name]).sort()).toEqual(['A/one', 'A/two', 'B/five', 'B/four', 'B/three']);
  });
  it('fails when a part is missing, failed, from another commit or from another plan', () => {
    for (const change of [
      (s: Parts) => { delete s['pad-2']; }, (s: Parts) => { s.extra = ran('pad-2'); }, (s: Parts) => { s['pad-2'] = ran('pad-1'); }, (s: Parts) => { s.checks.ok = false; },
      (s: Parts) => { s.checks.head = 'other'; }, (s: Parts) => { s['phone-1'].selection = 'plan-2'; }, (s: Parts) => { (s as All)['phone-1'] = null; },
    ]) { const r = changed(change); expect(r.ok, String(change)).toBe(false); expect(r.reason).toBeTruthy(); }
  });
  it('fails when a test did not run, ran twice, or was skipped on every device', () => {
    const phone = DEVICES.phone, pad = DEVICES.pad;
    expect(changed((s) => { const r = s['phone-1'].uiTests[phone]; delete r[Object.keys(r)[0]]; }).ok).toBe(false);
    expect(changed((s) => { s['phone-2'].uiTests[phone][Object.keys(s['phone-1'].uiTests[phone])[0]] = { result: 'Passed' }; }).ok).toBe(false);
    const never = changed((s) => { for (const p of Object.values(s)) for (const r of Object.values(p.uiTests)) if (r['B/four']) r['B/four'].result = 'Skipped'; });
    expect(never).toMatchObject({ ok: false }); expect(never.reason).toContain('B/four');
    expect(changed((s) => { for (const p of Object.values(s)) if (p.uiTests[pad]?.['B/four']) p.uiTests[pad]['B/four'].result = 'Skipped'; }).ok).toBe(true);
  });
  it('fails when a test for one kind of device was skipped there', () => {
    const plan = { ...whole, devices: { 'B/four': 'phone' }, ui: { phone: tests, pad: tests.filter((t) => t !== 'B/four') } };
    const judged = (result: string) => {
      const summaries = Object.fromEntries(PARTS.map((p: string) => [p, ran(p, plan)])) as Parts;
      for (const s of Object.values(summaries)) for (const r of Object.values(s.uiTests)) if (r['B/four']) r['B/four'].result = result;
      return combine({ ...expected, plan, summaries });
    };
    expect(judged('Passed').ok).toBe(true);
    expect(judged('Skipped')).toMatchObject({ ok: false, reason: expect.stringContaining('B/four') });
  });
  it('fails when one of the other checks left no trace', () => {
    for (const gone of ['quality', 'replay', 'DealKit Swift tests (900 tests)']) expect(changed((s) => { s.checks.steps = s.checks.steps.filter((x) => x.name !== gone); }).ok, gone).toBe(false);
    expect(changed((s) => { s.checks.steps.at(-1)!.tests = 0; }).ok).toBe(false);
    expect(changed((s) => { for (const p of Object.values(s)) p.steps = p.steps.filter((x) => !x.name.startsWith('the runner')); }).ok).toBe(false);
  });
  it('accepts a failure only when the part showed that master has it too', () => {
    const phone = DEVICES.phone, fail = (known: boolean) => changed((s) => { const p = Object.values(s).find((x) => x.uiTests[phone]?.['B/four'])!; p.uiTests[phone]['B/four'].result = 'Failed'; if (known) p.preExisting = { [phone]: ['B/four'] }; });
    expect(fail(false).ok).toBe(false);
    expect(fail(true)).toMatchObject({ ok: true, preExisting: { [phone]: ['B/four'] } });
  });
});
