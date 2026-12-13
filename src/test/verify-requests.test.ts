import { expect, it } from 'vitest';
// @ts-expect-error plain JS verifier
import { DEVICES, plan, withRequests } from '../../scripts/verify/select.mjs';
// @ts-expect-error plain JS verifier
import { readSources } from '../../scripts/verify/changes.mjs';
// @ts-expect-error plain JS verifier
import { compareFailure } from '../../scripts/verify/metrics.mjs';

const sources = readSources(process.cwd());
const select = (files: string[]) => plan({ changes: files.map(file => ({ file, lines: [1] })), ...sources });
const audit = 'AccessibilityAuditTests/testTablePassesTheAudit';
const pin = DEVICES.pad + '|' + audit;

it('keeps the original quality gate for a regression requested against an unchanged tree', () => {
  const unchanged = select([]);
  expect(unchanged.tier).toBe('none');
  const p = withRequests(unchanged, { also: [pin] });
  expect(p.preflight).toBe('quality');
  expect(p.ui).toEqual({ phone: [], pad: [audit] });
  expect(p.required).toEqual(p.ui);
  const failure = { plan: JSON.stringify({ requiredUi: { [DEVICES.pad]: [audit] } }), reason: 'npm run quality failed' };
  expect(compareFailure(failure, unchanged)[0]).toMatchObject({ automatic: false, pinned: true, covered: true });
});

it('preserves required tests in a combined plan, even when it is forced full', () => {
  const p = withRequests(select(['scripts/verify/run.mjs']), { full: true, also: [pin] });
  expect(p.required.pad).toContain(audit);
  expect(p.ui.pad).toContain('RunnerSelfTests/testAlwaysFails');
  expect(p.preflight).toBe('quality');
  expect(p.dealkit).toBe(true);
  expect(p.replay).toBe(true);
});

it('rejects missing explicit regressions and unknown devices', () => {
  for (const value of ['No/testMissing', 'unknown|' + audit, pin + '|other']) {
    expect(() => withRequests(select([]), { also: [value] })).toThrow();
  }
});

it('avoids a skipped-only device for focused iterations and fails on an explicit mismatch', () => {
  const only = ['GameplayUITests/testIPadTableWorksInLandscape'];
  const focused = withRequests(select(['src/engine/game.ts']), { only });
  expect(focused).toMatchObject({ tier: 'only', preflight: 'none', replay: false, ui: { phone: [], pad: only } });
  expect(() => withRequests(select([]), { only, device: 'phone' })).toThrow();
});
