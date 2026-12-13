import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
// @ts-expect-error plain JS verifier
import { changesSince, readSources } from '../../scripts/verify/changes.mjs';
// @ts-expect-error plain JS verifier
import { plan, SMOKE_TESTS } from '../../scripts/verify/select.mjs';

const sources = readSources(process.cwd());
const pick = (...files: string[]) => plan({ changes: files.map(file => ({ file, lines: [1] })), ...sources });

it('uses the entire diff, including files moved out of code and untracked files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'md-docs-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir });
  try {
    git('init', '-q');
    writeFileSync(join(dir, 'index.html'), 'body');
    git('add', '.');
    git('-c', 'user.name=Test', '-c', 'user.email=example@example.org', 'commit', '-qm', 'base');
    git('mv', 'index.html', 'README.md');
    expect(changesSince(dir, 'HEAD')).toContainEqual(expect.objectContaining({ file: 'index.html', deleted: true }));
    writeFileSync(join(dir, 'café.ts'), '1');
    expect(changesSince(dir, 'HEAD')).toContainEqual(expect.objectContaining({ file: 'café.ts' }));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('checks prose without a web build and preserves all other risks', () => {
  expect(pick('README.md', 'docs/specs/x.md')).toMatchObject({ tier: 'docs', preflight: 'docs', ui: null });
  for (const file of ['src/App.tsx', '.github/workflows/ci.yml', 'docs/test.mjs', 'apps/ios/App/Assets.xcassets/x.svg',
    'apps/ios/DealKit/Tests/DealKitTests/Fixtures/f.json', 'package.json']) {
    expect(pick('AGENTS.md', file).preflight, file).toBe('quality');
  }
  expect(pick('AGENTS.md', 'foo.unknown')).toMatchObject({ tier: 'full', dealkit: true, preflight: 'quality' });
  expect(pick('apps/ios/DealKit/Sources/DealEngine/Rules.swift')).toMatchObject({ replay: true, preflight: 'quality', dealkit: true });
  expect(pick('src/ai/rollout.ts')).toMatchObject({ replay: true, dealkit: true });
});

it('a UI-test-only change gates its test on the devices that can actually run it', () => {
  const file = 'apps/ios/AppUITests/SmokeTests.swift';
  const line = sources.uiTestFiles[file].split('\n').findIndex((s: string) => s.includes('func testIPadTableWorksInLandscape')) + 1;
  expect(line).toBeGreaterThan(0);
  const p = plan({ changes: [{ file, lines: [line] }], ...sources });
  expect(p.ui).toEqual({ phone: [], pad: ['GameplayUITests/testIPadTableWorksInLandscape'] });
  expect(p.required).toEqual(p.ui);
  expect(p.preflight).toBe('native');
});

it('keeps the native smoke fallback for an unmapped view and names the risk for unknown files', () => {
  const file = 'apps/ios/App/Views/Other.swift';
  const p = plan({ changes: [{ file, lines: [2] }], uiTestFiles: sources.uiTestFiles,
    appSources: { [file]: 'struct Other: View {\n    var body: some View { Text("hello").padding(4) }\n}' } });
  expect(p.ui.phone).toEqual(expect.arrayContaining(SMOKE_TESTS));
  expect(p.tier).toBe('broad');
  expect(p.reasons.join()).toContain('Other');
  expect(pick('unknown.extension').reasons.join()).toContain('unknown.extension');
});
