import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
// @ts-expect-error plain JS verifier
import { plan, SMOKE_TESTS, DEVICES, preflightFor } from '../../scripts/verify/select.mjs';
// @ts-expect-error plain JS verifier
import { readSources } from '../../scripts/verify/changes.mjs';
// @ts-expect-error plain JS verifier
import { checkDocs, ciPreflight } from '../../scripts/verify/preflight.mjs';
// @ts-expect-error plain JS verifier
import { hostedResult } from '../../scripts/verify/overflow.mjs';
// @ts-expect-error plain JS verifier
import { stats, compareFailure } from '../../scripts/verify/metrics.mjs';

const { uiTestFiles } = readSources(process.cwd());
const audit = 'AccessibilityAuditTests/testHomeScreenPassesTheAudit';
const home = 'apps/ios/App/Views/Menus/HomeArt.swift';
const file = 'apps/ios/AppUITests/AccessibilityAuditTests.swift';
const title = 'CircuitMenuUITests/testLargestTextKeepsTheHomeTitleAboveAppearance';
const original = 'struct HomeWordmark: View {\n    var body: some View { Text("title")\n        .padding(1)\n    }\n}';
const layout = (line: string, files = uiTestFiles) => plan({ changes: [
  { file: home, lines: [3] }, { file, lines: [files[file].split('\n').findIndex((s: string) => s.includes('func testHomeScreen')) + 1] }],
  baseSources: { [home]: original }, appSources: { [home]: original.replace('.padding(1)', line) }, uiTestFiles: files });

it('allows a new regression alongside a proven layout change and keeps both device requirements', () => {
  const p = layout('.padding(2)');
  for (const kind of ['phone', 'pad']) {
    expect(p.ui[kind]).toEqual([audit, title]);
    expect(p.required[kind]).toEqual([audit, title]);
  }
});

it('does not narrow when screen evidence disappears or a modifier evaluates arbitrary code', () => {
  const files = { ...uiTestFiles };
  delete files['apps/ios/AppUITests/CircuitMenuUITests.swift'];
  for (const p of [layout('.padding(2)', files), layout('.padding(saveState())'), layout('.onTapGesture { saveState() }')]) {
    expect(p.ui.phone).toEqual(expect.arrayContaining(SMOKE_TESTS));
  }
});

it('keeps execution of the runner self-checks separate from changes to regular XCTest files', () => {
  const changes = [{ file: 'apps/ios/AppUITests/RunnerSelfTests.swift', lines: [12] }];
  expect(preflightFor(changes)).toBe('quality');
  const p = plan({ changes, appSources: {}, uiTestFiles });
  expect(p.runnerCheck).toBe(true);
  expect(p.ui.pad).toContain('RunnerSelfTests/testAlwaysFails');
});

it('checks documentation links and conflicts, and fails closed on an unknown CI base', () => {
  const dir = mkdtempSync(join(tmpdir(), 'md-prose-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  const write = (s: string) => writeFileSync(join(dir, 'README.md'), s);
  try {
    git('init', '-q');
    write('Old\n');
    git('add', '.');
    git('-c', 'user.name=Test', '-c', 'user.email=example@example.org', 'commit', '-qm', 'base');
    const base = git('rev-parse', 'HEAD');
    write('[Self](README.md#self)\n');
    expect(ciPreflight(dir, base)).toBe('docs');
    expect(ciPreflight(dir, '0'.repeat(40))).toBe('quality');
    expect(() => checkDocs(dir, base)).not.toThrow();
    for (const bad of ['<<<<<<< HEAD', '[Missing](missing.md)', '```text\nunclosed']) {
      write(bad);
      expect(() => checkDocs(dir, base)).toThrow();
    }
    writeFileSync(join(dir, 'index.html'), 'code');
    expect(ciPreflight(dir, base)).toBe('quality');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('requires the exact preflight and replay evidence from a hosted run', () => {
  const head = 'a'.repeat(40), base = 'b'.repeat(40), tree = 'c'.repeat(40);
  const payload = { tree, flags: { base, only: [] }, plan: 'digest', toolchain: {} };
  const selected = { tier: 'targeted', preflight: 'native', ui: { phone: [audit] } };
  const steps = ['native', 'room server', 'app build (for testing)', 'UI tests on ' + DEVICES.phone].map(name => ({ name, ok: true }));
  const summary = { head, base, tree, tier: 'targeted', ok: true, failures: {}, steps, uiTests: { [DEVICES.phone]: { [audit]: { result: 'Passed' } } } };
  const result = { state: 'passed', id: 7, receipt: { sha: head, run: 7, selection: 'digest', toolchain: {}, summary } };
  const options = { payload, head, plan: selected, index: {} };
  expect(hostedResult(result, options).ok).toBe(true);
  expect(hostedResult(result, { ...options, plan: { ...selected, replay: true } }).ok).toBe(false);
  steps[0].name = 'quality';
  expect(hostedResult(result, options).ok).toBe(false);
});

it('reports prior failures missing on the affected device and keeps partial runs visible', () => {
  const failure = { tier: 'broad', seconds: 14, ok: false, plan: '{}', failures: { [DEVICES.pad]: [audit] } };
  const p = plan({ changes: [{ file: 'README.md', lines: [1] }], appSources: {}, uiTestFiles });
  expect(compareFailure(failure, p)[0].covered).toBe(false);
  expect(stats([failure, { ...failure, seconds: 20, ok: true }]).broad).toMatchObject({ runs: 2, passed: 1, seconds: 34 });
});
