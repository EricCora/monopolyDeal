import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS verifier
import { impactedIds, indexUiTests, plan, SMOKE_TESTS, testsChanged } from '../../scripts/verify/select.mjs';
// @ts-expect-error plain JS verifier
import { readSources } from '../../scripts/verify/changes.mjs';

const { uiTestFiles } = readSources(process.cwd());
const seat = 'apps/ios/App/Views/Table/PokerTable.swift';
const audit = 'AccessibilityAuditTests/testTablePassesTheAudit';
const landscape = 'GameplayUITests/testIPadTableWorksInLandscape';
const original = `private struct SeatPill: View {
    var body: some View {
        Button(action: onTap) { nameLine }
            .frame(maxWidth: scoreboard == nil ? nil : 152)
            .fixedSize()
    }
    private var nameLine: some View {
        ViewThatFits(in: .horizontal) {
            Text(player.name)
                .fixedSize(horizontal: true, vertical: false)
            Text(player.name)
                .lineLimit(scoreboard == nil ? 1 : 2)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}
struct PokerTable: View {
    var body: some View { SeatPill().accessibilityIdentifier("table.deck") }
}
`;
const fixed = original.replace('            .frame(maxWidth: scoreboard == nil ? nil : 152)\n', '')
  .replace(/ViewThatFits[^]*?\n        }/, 'Text(player.name)\n            .lineLimit(1)\n            .fixedSize(horizontal: true, vertical: false)');

function seatPlan(after = fixed, before = original, more: string[] = []) {
  return plan({
    changes: [{ file: seat, lines: [3, 7, 8, 9] }, ...more.map(file => ({ file, lines: [1] }))],
    appSources: { [seat]: after }, baseSources: { [seat]: before }, uiTestFiles,
  });
}

describe('regressions in selecting the seat label fix', () => {
  it('keeps the table audit on BOTH devices without running unrelated games', () => {
    const p = seatPlan();
    expect(p.ui.pad).toContain(audit);
    expect(p.tier).toBe('targeted');
    expect(p.ui.phone).toEqual([audit]);
    expect(p.ui.pad).toEqual([audit, landscape]);
    expect(p.required.phone).toContain(audit);
    expect(p.required.pad).toContain(audit);
    expect(p.preflight).toBe('native');
  });

  it('does not mistake a declaration, a second edit or a diamond of callers for a dead end', () => {
    const file = 'apps/ios/App/Views/Table/Fixture.swift';
    const code = `struct Chip: View {
    var body: some View { nameLine }
    private var nameLine: some View { Text("Seat") }
}
struct Left: View { var body: some View { Chip() } }
struct Right: View { var body: some View { Chip() } }
struct Table: View { var body: some View { Left(); Right(); label("table.deck") } }
`;
    const r = impactedIds({ [file]: code }, [{ file, lines: [2, 3] }]);
    expect([...r.ids]).toEqual(['table.deck']);
    expect(r.unresolved).toEqual([]);
  });

  it('still escalates a genuine dead end beside a known caller', () => {
    const file = 'apps/ios/App/Model/Test.swift';
    const code = 'struct Model {}\nstruct Root { let m: Model }\nstruct Visible { let m: Model; let id = "table.deck" }';
    const r = impactedIds({ [file]: code }, [{ file, lines: [1] }]);
    expect(r.unresolved.join()).toContain('Root');
  });

  it('retains smoke for an action edit, a removed action, or a mixed rule change', () => {
    const changed = fixed.replace('onTap', 'otherAction');
    for (const p of [seatPlan(changed), seatPlan(fixed, changed), seatPlan(fixed, original, ['src/engine/game.ts'])]) {
      expect(p.ui.phone).toEqual(expect.arrayContaining(SMOKE_TESTS));
      expect(p.ui.pad).toContain(audit);
    }
    expect(seatPlan(fixed, original, ['src/engine/game.ts'])).toMatchObject({ dealkit: true, preflight: 'quality', replay: true });
  });
});

describe('UI test scope', () => {
  it('keeps nested helpers inside the test that owns them', () => {
    const file = 'apps/ios/AppUITests/One.swift';
    const code = `final class Example: XCTestCase {
    func testChooser() {
        func tap() { find("hand.card") }
        tap()
    }
    func testUnrelated() {}
}`;
    expect(testsChanged(indexUiTests({ [file]: code }), file, [3])).toEqual(['Example/testChooser']);
  });

  it('runs the callers of shared test helpers even in another file', () => {
    const file = 'apps/ios/AppUITests/Steps.swift';
    const files = {
      [file]: 'func enterTable() { find("table.deck") }',
      'apps/ios/AppUITests/Two.swift': 'final class Example: XCTestCase {\n    func testTable() { enterTable() }\n}',
    };
    expect(testsChanged(indexUiTests(files), file, [1])).toContain('Example/testTable');
  });
});
