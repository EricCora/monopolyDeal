import { expect, it } from 'vitest';
// @ts-expect-error plain JS verifier
import { impactedIds, indexUiTests, plan, testsChanged, SMOKE_TESTS } from '../../scripts/verify/select.mjs';
// @ts-expect-error plain JS verifier
import { readSources } from '../../scripts/verify/changes.mjs';

it('follows a private helper through a local call to the view using that action', () => {
  const file = 'apps/ios/App/Views/Table/TableUI.swift';
  const code = `struct Commands {
    private func renderAmount() -> String { "1" }
    func options() -> String { renderAmount() }
    func choose() { print(options()) }
    func end() {}
}
struct Picker { let actions: Commands; func tap() { actions.choose(); show("chooser.0") } }
struct End { let actions: Commands; func tap() { actions.end(); show("action.pass") } }
`;
  const trace = (text: string) => impactedIds({ [file]: text }, [{ file, lines: [2] }]);
  expect([...trace(code).ids]).toEqual(['chooser.0']);
  const shared = code.replace('func end() {}', 'func end() { print(renderAmount()) }');
  expect([...trace(shared).ids].sort()).toEqual(['action.pass', 'chooser.0']);
});

it('distinguishes an added private test helper from a previously shared one', () => {
  const file = 'apps/ios/AppUITests/SmokeTests.swift';
  const before = 'final class Example: XCTestCase {\n    func testOther() {}\n}';
  const after = before.replace('    func testOther', '    func testNew() { drawHere() }\n    private func drawHere() { tap() }\n    func testOther');
  const index = indexUiTests({ [file]: after });
  expect(testsChanged(index, file, [2, 3], before)).toEqual(['Example/testNew']);
  expect(testsChanged(index, file, [3], after)).toEqual(['Example/testNew', 'Example/testOther']);
});

it('checks installation progress through report tests and keeps broad coverage of the app entry point', () => {
  const { uiTestFiles } = readSources(process.cwd());
  const file = 'apps/ios/App/Report/ReportCenter.swift';
  const entry = 'apps/ios/App/MonopolyDealApp.swift';
  const appSources = {
    [file]: 'final class ReportCenter {\n    func requestInstall() { update() }\n}',
    [entry]: 'struct MonopolyDealApp: App {\n    let center: ReportCenter\n}',
  };
  const select = (target: string) => plan({ appSources, baseSources: appSources, uiTestFiles, changes: [{ file: target, lines: [2] }] });
  const p = select(file);
  expect(p.tier).toBe('targeted');
  expect(p.ui.phone).toEqual(expect.arrayContaining(SMOKE_TESTS));
  for (const kind of ['phone', 'pad']) {
    expect(p.required[kind]).toContain('ReportUITests/testALaterInstallEndsTheWaitForAnEarlierRequest');
    expect(p.required[kind]).toContain('ReportUITests/testAnEarlierInstallDoesNotEndTheWait');
  }
  expect(select(entry).tier).toBe('broad');
});
