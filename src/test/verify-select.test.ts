import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  classifyPath, GAME_TESTS, idLiterals, RUNNER_CHECK_TESTS, RUNNER_SELF_TESTS, idsMatch, impactedIds, indexUiTests, plan, requiredUiFailures, skippedEverywhere, reusable, reuseKey, SMOKE_TESTS, swiftTopLevel, testsChanged, testsFor, withRequests,
// @ts-expect-error plain JS module without types
} from '../../scripts/verify/select.mjs';
// @ts-expect-error plain JS module without types
import { notPartOfAChange, parseDiff } from '../../scripts/verify/changes.mjs';

const uiTests = {
  'apps/ios/AppUITests/Smoke.swift': `import XCTest
final class GameplayUITests: XCTestCase {
    private func startPractice() {
        app.buttons["home.practice"].tap()
        XCTAssertTrue(app.buttons["action.draw"].waitForExistence(timeout: 10))
    }

    func testMenusOpen() throws {
        app.buttons["home.stats"].tap()
    }

    func testPassAndPlayHidesHandsUntilRevealed() throws {
        app.buttons["setup.start"].tap()
    }

    func testSavedGameSurvivesRelaunch() throws {
        startPractice()
        app.buttons["home.continue"].tap()
    }

    func testCreatesAnOnlineRoom() throws {
        app.buttons["online.host"].tap()
    }

    func testTappingACardStillOpensItsOptions() throws {
        startPractice()
        let hand = app.descendants(matching: .any).matching(NSPredicate(format: "identifier MATCHES 'hand\\\\\\\\.[0-9]+'"))
        _ = hand
    }

    func testSeeAllListsTheGameInProgress() throws {
        app.buttons["home.seeAll"].tap()
        app.buttons["saves.inProgress"].tap()
    }

    func testChooserOpens() throws {
        app.buttons["chooser.0"].tap()
    }
}
`,
};

const deviceTests = {
  'apps/ios/AppUITests/Layout.swift': `import XCTest
final class LayoutUITests: XCTestCase {
    func testPadStatsInLandscape() throws {
        try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .pad, "iPhone stays in portrait.")
        app.buttons["saves.inProgress"].tap()
    }

    func testPhoneStatsTurn() throws {
        guard UIDevice.current.userInterfaceIdiom == .phone else { throw XCTSkip("Only the iPhone turns") }
        app.buttons["saves.inProgress"].tap()
    }
}
`,
};

const gameTests = {
  'apps/ios/AppUITests/Games.swift': `import XCTest
final class GameplayUITests: XCTestCase {
    func testClassicGamePlaysToAWinner() throws {
        app.buttons["action.draw"].tap()
    }

    func testNoMercyGamePlaysToAWinner() throws {
        app.buttons["action.draw"].tap()
    }

    func testSpeedGameRunsItsClockThenABotMovesAndTheGameCanBeWatchedBack() throws {
        app.buttons["postgame.replay"].tap()
    }
}
`,
};

const appSources = {
  'apps/ios/App/Views/Home.swift': `import SwiftUI

struct HomeView: View {
    var body: some View {
        Button("Stats") {}.accessibilityIdentifier("home.stats")
        tile(id: "home.seeAll")
    }
}

/// The saved games list.
struct SavedGamesView: View {
    var body: some View {
        Button("Resume") {}.accessibilityIdentifier("saves.inProgress")
        Badge()
    }
}

struct Badge: View {
    var body: some View { Text("New") }
}
`,
  'apps/ios/App/Model/Model.swift': `import Foundation

struct GameSetup {
    var names = ["A", "B"]

    func describe() -> String {
        names.joined()
    }
}

struct Chooser: View {
    var setup: GameSetup
    var body: some View {
        Text(setup.describe()).accessibilityIdentifier("chooser.\\(index)")
    }
}
`,
};

describe('which checks a path needs', () => {
  it.each([
    ['src/ui/screens/SavedGamesScreen.tsx', 'quality'],
    ['docs/verification.md', 'quality'],
    ['apps/ios/App/Views/Menus/HomeView.swift', 'targeted'],
    ['apps/ios/AppUITests/SmokeTests.swift', 'targeted'],
    ['src/engine/reducer.ts', 'rules'],
    ['packages/shared/multiplayer.ts', 'targeted'],
    ['packages/shared/protocol.ts', 'targeted'],
    ['src/ai/rollout.ts', 'targeted'],
    ['packages/shared/PROTOCOL_COMPATIBILITY.md', 'quality'],
    ['apps/ios/DealKit/Sources/DealEngine/Engine.swift', 'rules'],
    ['apps/ios/DealKit/Sources/DealAI/Bot.swift', 'rules'],
    ['apps/ios/MonopolyDeal.xcodeproj/project.pbxproj', 'full'],
    ['apps/ios/DealKit/Package.swift', 'full'],
    ['scripts/ios_verify.mjs', 'targeted'],
    ['scripts/verify/run.mjs', 'targeted'],
    ['scripts/verify/select.mjs', 'quality'],
    ['scripts/verify/plan-diff.mjs', 'quality'],
    ['apps/ios/App/Info.plist', 'full'],
  ])('%s → %s', (file, tier) => {
    expect(classifyPath(file).tier).toBe(tier);
  });

  it('runs everything for a path no rule knows', () => {
    expect(classifyPath('weird/new-top-level-thing.bin').tier).toBe('full');
    expect(classifyPath('apps/ios/SomethingNew/File.swift').tier).toBe('full');
  });

  it('runs DealKit for rules, multiplayer, saves and the room server', () => {
    for (const file of ['src/engine/a.ts', 'apps/ios/DealKit/Sources/DealOnline/Room.swift', 'apps/ios/DealKit/Sources/DealStats/Store.swift', 'apps/server/src/gameService.ts', 'packages/shared/multiplayer.ts', 'packages/shared/protocol.ts', 'src/ai/rollout.ts']) {
      expect(classifyPath(file).dealkit).toBe(true);
    }
    expect(classifyPath('apps/ios/App/Views/Menus/HomeView.swift').dealkit).toBeFalsy();
  });
});

describe('reading Swift', () => {
  it('finds identifier literals, including interpolated ones', () => {
    expect(idLiterals('x("home.seeAll") y("hand.\\(index)") z("Saved Games") "hand.raised.fill"')).toEqual(['home.seeAll', 'hand.\\(index)', 'hand.raised.fill']);
  });

  it('gives a doc comment to the declaration below it', () => {
    const spans = swiftTopLevel(appSources['apps/ios/App/Views/Home.swift']);
    expect(spans.map((s: { name: string; start: number }) => [s.name, s.start])).toEqual([['HomeView', 3], ['SavedGamesView', 10], ['Badge', 18]]);
  });

  it('matches dynamic identifiers only to numbered ones', () => {
    expect(idsMatch('chooser.0', 'chooser.\\(index)')).toBe(true);
    expect(idsMatch('hand.\\(n)', 'hand.\\(index)')).toBe(true);
    expect(idsMatch('hand.\\(n)', 'hand.raised.fill')).toBe(false);
    expect(idsMatch('home.seeAll', 'home.seeAll')).toBe(true);
    expect(idsMatch('home.see', 'home.seeAll')).toBe(false);
  });
});

describe('tracing a change to the screens it shows on', () => {
  it('uses the identifiers of the changed view', () => {
    const { ids } = impactedIds(appSources, [{ file: 'apps/ios/App/Views/Home.swift', lines: [12] }]);
    expect([...ids]).toEqual(['saves.inProgress']);
  });

  it('uses only the identifiers of the changed part of a view, unless the part is its body', () => {
    const sources = { 'apps/ios/App/Views/Home.swift': `import SwiftUI

struct HomeView: View {
    var body: some View {
        VStack { continueCard; menu }
    }

    private var continueCard: some View {
        Button("See All") {}.accessibilityIdentifier("home.seeAll")
    }

    private var menu: some View {
        Button("Stats") {}.accessibilityIdentifier("home.stats")
    }
}
` };
    expect([...impactedIds(sources, [{ file: 'apps/ios/App/Views/Home.swift', lines: [9] }]).ids]).toEqual(['home.seeAll']);
    expect([...impactedIds(sources, [{ file: 'apps/ios/App/Views/Home.swift', lines: [5] }]).ids].sort()).toEqual(['home.seeAll', 'home.stats']);
  });

  it('follows a helper view up to the screen that shows it', () => {
    const { ids, via } = impactedIds(appSources, [{ file: 'apps/ios/App/Views/Home.swift', lines: [19] }]);
    expect([...ids]).toEqual(['saves.inProgress']);
    expect(via.join()).toContain('Badge → SavedGamesView');
  });

  it('follows a changed model member through the views that call it', () => {
    const { ids } = impactedIds(appSources, [{ file: 'apps/ios/App/Model/Model.swift', lines: [7] }]);
    expect([...ids]).toEqual(['chooser.\\(index)']);
  });

  it("doesn't trace a wholly new member: its callers are in the diff", () => {
    const sources = { ...appSources, 'apps/ios/App/Model/Model.swift': appSources['apps/ios/App/Model/Model.swift'].replace('    func describe', '    func added() {}\n\n    func describe') };
    const { ids, via } = impactedIds(sources, [{ file: 'apps/ios/App/Model/Model.swift', lines: [6] }], { baseSources: appSources });
    expect(ids.size).toBe(0);
    expect(via.join()).toContain('GameSetup.added is new');
  });
});

describe('tracing shared and indirect code (the cases a real change hits)', () => {
  const sources = {
    'apps/ios/App/Views/Table.swift': `import SwiftUI

struct Avatar: View {
    var name: String
    var body: some View { Image(systemName: "cpu.fill") }
}

struct PromptPanel: View {
    var session: Int
    var body: some View { CounterPanel() }
}

struct CounterPanel: View {
    var body: some View { Button("Allow") {}.accessibilityIdentifier("counter.allow") }
}

struct Table: View {
    var body: some View { PromptPanel(session: 1).accessibilityIdentifier("table.menu") }
}

struct Lobby: View {
    var body: some View { Avatar(name: "x").accessibilityIdentifier("home.stats") }
}
`,
    'apps/ios/App/App.swift': `import SwiftUI

@main
struct DealApp: App {
    @Environment(\\.scenePhase) private var scenePhase
    var body: some Scene { WindowGroup { Text("") } }
}
`,
  };
  const testIds = ['counter.allow', 'home.stats', 'table.menu'];
  const opts = { testIds, baseSources: sources };

  it("ignores identifier-shaped strings no test touches, and keeps tracing past them", () => {
    const { ids, via } = impactedIds(sources, [{ file: 'apps/ios/App/Views/Table.swift', lines: [5] }], opts);
    expect([...ids]).toEqual(['home.stats']);
    expect(via.join()).toContain('Lobby');
  });

  it('counts what a changed container builds, not only what it shows itself', () => {
    const { ids } = impactedIds(sources, [{ file: 'apps/ios/App/Views/Table.swift', lines: [10] }], opts);
    expect([...ids]).toContain('counter.allow');
  });

  it('traces a stored property through its type when nothing reads it by name', () => {
    const { ids, unresolved } = impactedIds(sources, [{ file: 'apps/ios/App/Views/Table.swift', lines: [9] }], opts);
    expect(unresolved).toEqual([]);
    expect([...ids]).toContain('counter.allow');
  });

  it("escalates existing code no screen reaches, like the app's root", () => {
    const { unresolved } = impactedIds(sources, [{ file: 'apps/ios/App/App.swift', lines: [5] }], opts);
    expect(unresolved.length).toBeGreaterThan(0);
  });

  it('judges a declaration new only when the base version lacks it', () => {
    const edited = sources['apps/ios/App/Views/Table.swift'];
    const changedOneLine = impactedIds(sources, [{ file: 'apps/ios/App/Views/Table.swift', lines: [9] }], opts);
    expect(changedOneLine.via.join()).not.toContain('is new');
    const added = impactedIds(sources, [{ file: 'apps/ios/App/Views/Table.swift', lines: [9] }], { testIds, baseSources: { 'apps/ios/App/Views/Table.swift': edited.replace('    var session: Int\n', '') } });
    expect(added.via.join()).toContain('PromptPanel.session is new');
  });
});

describe('the plan', () => {
  const run = (changes: { file: string; lines: number[]; deleted?: boolean }[]) => plan({ changes, appSources, uiTestFiles: uiTests });

  it('runs only quality for a web change', () => {
    const p = run([{ file: 'src/ui/screens/SavedGamesScreen.tsx', lines: [3] }]);
    expect(p.tier).toBe('quality');
    expect(p.ui).toBeNull();
    expect(p.dealkit).toBe(false);
  });

  it('runs the tests that reach a changed screen on iPhone, and the smoke set on iPad', () => {
    const p = run([{ file: 'apps/ios/App/Views/Home.swift', lines: [12] }]);
    expect(p.tier).toBe('targeted');
    expect(p.ui.phone).toContain('GameplayUITests/testSeeAllListsTheGameInProgress');
    expect(p.ui.phone).not.toContain('GameplayUITests/testChooserOpens');
    for (const smoke of SMOKE_TESTS) expect(p.ui.phone).toContain(smoke);
    expect(p.ui.pad).toEqual([...SMOKE_TESTS].sort());
  });

  it('runs a changed UI test on both devices', () => {
    const p = run([{ file: 'apps/ios/AppUITests/Smoke.swift', lines: [37] }]);
    expect(p.ui.phone).toContain('GameplayUITests/testChooserOpens');
    expect(p.ui.pad).toContain('GameplayUITests/testChooserOpens');
  });

  it('runs an iPad-only test the change reaches on the iPad, where it runs', () => {
    const p = plan({ changes: [{ file: 'apps/ios/App/Views/Home.swift', lines: [12] }], appSources, uiTestFiles: { ...uiTests, ...deviceTests } });
    expect(p.ui.pad).toContain('LayoutUITests/testPadStatsInLandscape');
    expect(p.ui.pad).not.toContain('LayoutUITests/testPhoneStatsTurn');
    expect(p.ui.phone).toContain('LayoutUITests/testPhoneStatsTurn');
  });

  it('runs DealKit and the games to a winner on iPhone for a rule change, and the smoke set on iPad', () => {
    const p = plan({ changes: [{ file: 'src/engine/rules.ts', lines: [1] }], appSources, uiTestFiles: { ...uiTests, ...gameTests } });
    expect(p.tier).toBe('rules');
    expect(p.dealkit).toBe(true);
    expect(p.ui.phone).toEqual([...GAME_TESTS, ...SMOKE_TESTS].sort());
    expect(p.ui.pad).toEqual([...SMOKE_TESTS].sort());
  });

  it('adds the screens a rule change touches to the games', () => {
    const p = plan({ changes: [{ file: 'src/engine/rules.ts', lines: [1] }, { file: 'apps/ios/App/Views/Home.swift', lines: [12] }], appSources, uiTestFiles: { ...uiTests, ...gameTests } });
    expect(p.tier).toBe('rules');
    expect(p.ui.phone).toContain('GameplayUITests/testSeeAllListsTheGameInProgress');
    for (const game of GAME_TESTS) expect(p.ui.phone).toContain(game);
  });

  it("runs every test on iPhone for app code it can't trace, and on iPad the smoke set and the iPad-only tests", () => {
    const p = plan({ changes: [{ file: 'apps/ios/App/Views/Unknown.swift', lines: [1] }], appSources, uiTestFiles: { ...uiTests, ...deviceTests } });
    expect(p.tier).toBe('broad');
    expect(p.ui.phone).toEqual(p.allTests);
    expect(p.ui.pad).toEqual([...SMOKE_TESTS, 'LayoutUITests/testPadStatsInLandscape'].sort());
  });

  it('runs a changed UI test, and every test in its file when a helper changed', () => {
    const index = indexUiTests(uiTests);
    expect(testsChanged(index, 'apps/ios/AppUITests/Smoke.swift', [37])).toEqual(['GameplayUITests/testChooserOpens']);
    expect(testsChanged(index, 'apps/ios/AppUITests/Smoke.swift', [4]).length).toBe(Object.keys(index).length);
  });

  it('counts a helper\'s identifiers for every test that calls it', () => {
    const index = indexUiTests(uiTests);
    expect([...index['GameplayUITests/testSavedGameSurvivesRelaunch'].ids]).toEqual(expect.arrayContaining(['home.practice', 'action.draw', 'home.continue']));
    expect([...index['GameplayUITests/testTappingACardStillOpensItsOptions'].ids]).toContain('hand.\\(n)');
  });

  it('runs everything on both devices for build settings', () => {
    const full = run([{ file: 'apps/ios/MonopolyDeal.xcodeproj/project.pbxproj', lines: [1] }]);
    expect(full.tier).toBe('full');
    expect(full.dealkit).toBe(true);
    expect(full.ui.phone.length).toBe(7);
    expect(full.ui.pad.length).toBe(7);
  });

  // A test that skips at once stops Xcode's recording as it starts, which can crash Apple's test helper (2027-01-01).
  it('gives a test for one kind of device only to that device in a full check, and leaves none out', () => {
    const uiTestFiles = { ...uiTests, ...deviceTests }, asked = plan({ changes: [], appSources, uiTestFiles });
    const settings = plan({ changes: [{ file: 'apps/ios/MonopolyDeal.xcodeproj/project.pbxproj', lines: [1] }], appSources, uiTestFiles });
    for (const p of [settings, withRequests(asked, { full: true })]) {
      expect(p.tier).toBe('full');
      expect(p.ui.phone).toEqual(p.allTests.filter((t: string) => t !== 'LayoutUITests/testPadStatsInLandscape'));
      expect(p.ui.pad).toEqual(p.allTests.filter((t: string) => t !== 'LayoutUITests/testPhoneStatsTurn'));
    }
  });

  it('gives the background run the same tests for each device', () => {
    const index = indexUiTests(deviceTests);
    expect(testsFor(index, 'phone')).toEqual(['LayoutUITests/testPhoneStatsTurn']);
    expect(testsFor(index, 'pad')).toEqual(['LayoutUITests/testPadStatsInLandscape']);
    expect(testsFor(indexUiTests(uiTests), 'pad')).toEqual(Object.keys(indexUiTests(uiTests)).sort());
  });

  it("doesn't count the declaring type as a user of its own member", () => {
    const sources = { ...appSources, 'apps/ios/App/Model/Model.swift': appSources['apps/ios/App/Model/Model.swift'].replace('        names.joined()', '        store.describe()') };
    const { ids, unresolved } = impactedIds(sources, [{ file: 'apps/ios/App/Model/Model.swift', lines: [7] }], { baseSources: sources });
    expect(unresolved).toEqual([]);
    expect([...ids]).toEqual(['chooser.\\(index)']);
  });

  it('escalates what it can\'t trace instead of skipping it', () => {
    expect(run([{ file: 'apps/ios/App/Views/Gone.swift', lines: [1], deleted: true }]).tier).toBe('broad');
    expect(run([{ file: 'apps/ios/App/Views/Unknown.swift', lines: [1] }]).tier).toBe('broad');
  });

  it('checks a selector change by replaying master\'s plans, with no simulator', () => {
    for (const file of ['scripts/verify/select.mjs', 'scripts/verify/changes.mjs', 'scripts/verify/plan-diff.mjs']) {
      const p = run([{ file, lines: [1] }]);
      expect(p.tier, file).toBe('quality');
      expect(p.planDiff, file).toBe(true);
      expect(p.ui, file).toBeNull();
      expect(p.dealkit, file).toBe(false);
    }
  });

  it('checks a runner change on both devices with a fast test and failures planted on purpose', () => {
    expect(RUNNER_CHECK_TESTS).toEqual(expect.arrayContaining([...RUNNER_SELF_TESTS, 'GameplayUITests/testTappingACardStillOpensItsOptions']));
    for (const file of ['scripts/verify/run.mjs', 'scripts/verify/ios.mjs', 'scripts/verify/regression.mjs', 'scripts/ios_verify.mjs']) {
      const p = run([{ file, lines: [1] }]);
      expect(p.tier, file).toBe('targeted');
      expect(p.planDiff, file).toBe(true);
      expect(p.runnerCheck, file).toBe(true);
      // The runner also runs and reads DealKit, which the background run can't check for it either.
      expect(p.dealkit, file).toBe(true);
      expect(p.ui.phone, file).toEqual([...RUNNER_CHECK_TESTS].sort());
      expect(p.ui.pad, file).toEqual([...RUNNER_CHECK_TESTS].sort());
    }
  });

  it('adds the runner check to whatever else a change needs', () => {
    const p = run([{ file: 'scripts/verify/ios.mjs', lines: [1] }, { file: 'apps/ios/MonopolyDeal.xcodeproj/project.pbxproj', lines: [1] }]);
    expect(p.tier).toBe('full');
    for (const test of [...p.allTests, ...RUNNER_SELF_TESTS]) expect(p.ui.pad).toContain(test);
  });

  it('runs nothing for no change', () => {
    expect(run([]).tier).toBe('none');
  });
});

describe('the real UI tests', () => {
  const dir = join(import.meta.dirname, '../../apps/ios/AppUITests');
  const files = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith('.swift')).map((f) => [`apps/ios/AppUITests/${f}`, readFileSync(join(dir, f), 'utf8')]));
  const index = indexUiTests(files);

  it('finds every test, and each touches at least one control', () => {
    const declared = Object.values(files).join('\n').match(/func test\w+/g) ?? [];
    // The runner's own self-checks aren't app tests: they're left out of the index, and they're all named.
    const selfChecks = files['apps/ios/AppUITests/RunnerSelfTests.swift'].match(/func test\w+/g) ?? [];
    expect(selfChecks.map((f) => `RunnerSelfTests/${f.slice(5)}`).sort()).toEqual([...RUNNER_SELF_TESTS].sort());
    expect(Object.keys(index).length).toBe(declared.length - selfChecks.length);
    for (const [name, test] of Object.entries(index) as [string, { ids: Set<string> }][]) expect(test.ids.size, name).toBeGreaterThan(0);
  });

  it('has every smoke test and every game test', () => {
    for (const smoke of [...SMOKE_TESTS, ...GAME_TESTS]) expect(index, smoke).toHaveProperty([smoke]);
  });

  it('knows which tests run on only one kind of device', () => {
    const only = Object.fromEntries(Object.entries(index).filter(([, t]) => (t as { device?: string }).device).map(([n, t]) => [n, (t as { device: string }).device]));
    expect(only).toEqual({
      'CircuitPreviewUITests/testEverySlyDealTargetFitsTheLivePhoneDock': 'phone',
      'GameplayUITests/testIPadTableWorksInLandscape': 'pad',
      'PortraitHandUITests/testTheUprightHandShowsWholeCardsAndSwipingNeverPlaysOne': 'phone',
      'ReplayLayoutUITests/testANoMercyReplayFitsSideways': 'phone',
      'ReplayLayoutUITests/testAReplayFitsSidewaysOnASmallerPhone': 'phone',
      'GameplayUITests/testHandCardNamesStayOnScreen': 'phone',
      'GameplayUITests/testCircuitLastPlayPlacesDarkBlueDirectly': 'phone',
      'GameplayUITests/testCircuitLastPlayPlacesDarkBlueFromAnotherPreview': 'phone',
      'GameplayUITests/testLandscapeHandPreviewsStayInDockUntilExplicitPlay': 'phone',
      'GameplayUITests/testPhoneTableNeverShowsTheUprightLayoutWhileTurning': 'phone',
      'TableLaneUITests/testEveryOwnSetStaysReadableOnAnIPhoneOf874By402Points': 'phone',
      'TableLaneUITests/testAShorterTableScrollsOneRowOfSets': 'phone',
      'TableLaneUITests/testTheDockCountsPlaysAndCardsStillToDiscard': 'phone',
      'TableLaneUITests/testABlockedCardsMessageSitsBesideTheHand': 'phone',
      'TableLaneUITests/testCompletingASetLightsItsTileAndLeavesTheHeaderClear': 'phone',
      'TableLaneUITests/testSmallTableControlsAreAtLeast44Points': 'phone',
      'TableLaneUITests/testAPlayedCardTravelsAndUndoBringsItBack': 'phone',
      'TableLaneUITests/testAPaymentFliesEachCard': 'phone',
      'TableLaneUITests/testRapidPlaysUndoAndBackgroundingMidFlightLoseNoCard': 'phone',
      'TableLaneUITests/testRealSpeedAndReducedEffectsTravelLeaveEveryCardInPlace': 'phone',
    });
  });
});

describe('reading a diff', () => {
  it('numbers changed lines in the new file, and places a deletion', () => {
    const diff = [
      'diff --git a/x.swift b/x.swift', '--- a/x.swift', '+++ b/x.swift',
      '@@ -3,0 +4,2 @@ struct A', '+a', '+b',
      '@@ -10 +12,0 @@', '-gone',
      'diff --git a/y.swift b/y.swift', 'deleted file mode 100644', '@@ -1,2 +0,0 @@', '-1', '-2',
    ].join('\n');
    expect(parseDiff(diff)).toEqual([
      { file: 'x.swift', lines: [4, 5, 12], deleted: false },
      { file: 'y.swift', lines: [1], deleted: true },
    ]);
  });
});

describe('reusing a recorded pass', () => {
  const now = { tree: 't1', base: 'm1', rules: 'r1', env: 'e1' };
  const key = reuseKey(now);

  it('changes with the code, the base, the rules or the environment', () => {
    for (const field of ['tree', 'base', 'rules', 'env'] as const) {
      expect(reuseKey({ ...now, [field]: 'other' }), field).not.toBe(key);
    }
  });

  it('reuses only a pass of the same plan', () => {
    expect(reusable({ ok: true, plan: 'p' }, 'p')).toBe(true);
    expect(reusable({ ok: false, plan: 'p' }, 'p')).toBe(false);
    expect(reusable({ ok: true, plan: 'p' }, 'bigger plan')).toBe(false);
    expect(reusable(undefined, 'p')).toBe(false);
  });
});

describe('what counts as part of a change', () => {
  it("leaves out a report's files and AgentRunner's results, even where they aren't ignored", () => {
    expect(notPartOfAChange('.feedback/20261129-120000-abcd/report.json')).toBe(true);
    expect(notPartOfAChange('.ar/results/x.json')).toBe(true);
    expect(notPartOfAChange('src/App.tsx')).toBe(false);
  });
});

describe('required regression tests', () => {
  it('requires each named check to pass on the affected device, including after a retry', () => {
    const required = ['passed', 'passedOnRetry', 'failed', 'skipped', 'missing'];
    const first = {
      passed: { result: 'Passed' },
      passedOnRetry: { result: 'Failed' },
      failed: { result: 'Failed' },
      skipped: { result: 'Skipped' },
    };
    expect(requiredUiFailures(required, first, { passedOnRetry: { result: 'Passed' } }))
      .toEqual(['failed', 'skipped', 'missing']);
  });

  it('names a test that every device skipped, since nothing tested it', () => {
    const ran = { result: 'Passed' }, failed = { result: 'Failed' }, skipped = { result: 'Skipped' };
    const both = { phone: ['phoneOnly', 'padOnly', 'never', 'broken'], pad: ['phoneOnly', 'padOnly', 'never', 'broken'] };
    expect(skippedEverywhere(both, {
      phone: { phoneOnly: ran, padOnly: skipped, never: skipped, broken: failed },
      pad: { phoneOnly: skipped, padOnly: ran, never: skipped, broken: skipped },
    })).toEqual(['never']);
  });

  it('names a test that its only device skipped, since no other device is asked', () => {
    const ran = { result: 'Passed' }, skipped = { result: 'Skipped' }, devices = { forPhone: 'phone', forPad: 'pad' };
    const results = { phone: { a: ran, forPhone: skipped }, pad: { a: ran, forPad: ran } };
    expect(skippedEverywhere({ phone: ['a', 'forPhone'], pad: ['a', 'forPad'] }, results, devices)).toEqual(['forPhone']);
    expect(skippedEverywhere({ phone: ['a', 'forPhone'], pad: ['a', 'forPad'] }, { ...results, phone: { a: ran, forPhone: ran } }, devices)).toEqual([]);
  });

  it('does not blame a test that was asked for on one device only', () => {
    expect(skippedEverywhere({ phone: ['padOnly', 'a'], pad: ['a'] }, { phone: { padOnly: { result: 'Skipped' }, a: { result: 'Passed' } }, pad: { a: { result: 'Passed' } } })).toEqual([]);
    expect(skippedEverywhere({ pad: ['phoneOnly'] }, { pad: { phoneOnly: { result: 'Skipped' } } })).toEqual([]);
  });
});
