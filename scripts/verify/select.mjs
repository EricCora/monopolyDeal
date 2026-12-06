// Decides which checks a change needs. Pure: the caller reads git and files, this only decides,
// so every rule here is unit-tested (src/test/verify-select.test.ts).
//
// Tiers, cheapest first. Each plan includes the ones below it.
//   quality   lint, TypeScript tests, web build (about 40 s). Always.
//   dealkit   the Swift engine, bots, saves and online matches on macOS (no simulator).
//   targeted  the UI tests that reach the changed screens, plus the smoke set, on iPhone and iPad.
//   broad     the whole UI suite on iPhone, targeted and smoke on iPad.
//   full      the whole UI suite on both, and DealKit.
// Anything the rules don't recognise is "full": not knowing never means fewer checks.

/** Fast UI tests that walk the main flows: launch, every menu, a local turn, a save across a
 * relaunch, an online room, and tapping a card. About 2 minutes per device (measured). */
export const SMOKE_TESTS = [
  'GameplayUITests/testMenusOpen',
  'GameplayUITests/testPassAndPlayHidesHandsUntilRevealed',
  'GameplayUITests/testSavedGameSurvivesRelaunch',
  'GameplayUITests/testCreatesAnOnlineRoom',
  'GameplayUITests/testTappingACardStillOpensItsOptions',
];

/** The UI tests that play whole games through the screens: what a rule change needs on the device, since the
 * rules themselves are checked by the TypeScript tests, the fuzzer and the 1,000-game Swift replay. */
export const GAME_TESTS = [
  'GameplayUITests/testClassicGamePlaysToAWinner',
  'GameplayUITests/testNoMercyGamePlaysToAWinner',
  'GameplayUITests/testSpeedGameRunsItsClockThenABotMovesAndTheGameCanBeWatchedBack',
];

/** Checks on the runner itself (apps/ios/AppUITests/RunnerSelfTests.swift): they skip unless the runner asks for
 * them, touch no screen, and are chosen only by the runner tier, never by what a change shows. */
export const RUNNER_SELF_TESTS = ['RunnerSelfTests/testAlwaysFails', 'RunnerSelfTests/testFailsOnceThenPasses'];

/** The runner tier's check on each device: one fast real test, and the two planted failures above. */
export const RUNNER_CHECK_TESTS = ['GameplayUITests/testTappingACardStillOpensItsOptions', ...RUNNER_SELF_TESTS];

export const DEVICES = { phone: 'iPhone 18 Pro Max', pad: 'iPad Pro 13-inch (M5)' };

/** An explicitly required check has to run and pass on the affected device. */
export function requiredUiFailures(required, first, retry = {}) {
  return required.filter((test) => first[test]?.result !== 'Passed' && retry[test]?.result !== 'Passed');
}

const TIER_RANK = { none: 0, quality: 1, dealkit: 2, targeted: 3, rules: 4, broad: 5, full: 6 };
export const higherTier = (a, b) => (TIER_RANK[a] >= TIER_RANK[b] ? a : b);

/**
 * What one changed path needs. `area` names the risk for the report; `ui` says how its UI tests
 * are found: 'impact' (from the identifiers its changed code shows), 'self' (a changed UI test),
 * or a fixed tier.
 */
export function classifyPath(file) {
  const rules = [
    // Build settings, the test runners and this selector: anything could break, so everything runs.
    [/\.(pbxproj|xcscheme|xctestplan|entitlements|plist|xcconfig)$/, { tier: 'full', area: 'iOS build settings' }],
    [/^apps\/ios\/(Config|MonopolyDeal\.xcodeproj)\//, { tier: 'full', area: 'iOS build settings' }],
    [/^apps\/ios\/DealKit\/Package\.(swift|resolved)$/, { tier: 'full', area: 'Swift package manifest' }],
    // The verification tooling is checked by what it does, not by running every app test (2026-12-06):
    // the selector by replaying master's recent plans; the runner by a fast test and planted failures on
    // each device, which the background run can't do for it (it runs on the same runner code).
    [/^scripts\/verify\/(select|changes|plan-diff)\.mjs$/, { tier: 'quality', planDiff: true, area: 'the test selector (master\'s recent plans replayed)' }],
    [/^scripts\/(ios_verify\.mjs|verify\/)/, { tier: 'targeted', dealkit: true, planDiff: true, runner: true, area: 'the verification runner (DealKit, a fast test and planted failures on both devices)' }],
    // Shared rules: the Swift engine must keep matching the TypeScript one, and every game screen plays them.
    [/^src\/engine\//, { tier: 'rules', dealkit: true, area: 'game rules (TypeScript engine, replayed by the Swift conformance tests)' }],
    [/^apps\/ios\/DealKit\/Sources\/(DealEngine|DealAI)\//, { tier: 'rules', dealkit: true, area: 'game rules or bots (Swift)' }],
    [/^apps\/ios\/DealKit\/Tests\/DealKitTests\/Fixtures\//, { tier: 'dealkit', dealkit: true, area: 'recorded engine traces' }],
    // Multiplayer and saves: DealKit plays real matches against the room server and round-trips saves.
    [/^apps\/ios\/DealKit\/Sources\/(DealOnline|DealNearby)\//, { tier: 'targeted', dealkit: true, ui: 'impact', ids: ['online.', 'room.', 'nearby.'], area: 'multiplayer (Swift)' }],
    [/^apps\/ios\/DealKit\/Sources\/DealStats\//, { tier: 'targeted', dealkit: true, ui: 'impact', ids: ['saves.', 'stats.', 'home.continue', 'match.', 'replay.'], area: 'saves and stats (Swift)' }],
    [/^apps\/ios\/DealKit\/Tests\//, { tier: 'dealkit', dealkit: true, area: 'Swift package tests' }],
    [/^apps\/ios\/DealKit\//, { tier: 'full', area: 'Swift package (unrecognised part)' }],
    [/^packages\/shared\/.*\.ts$/, { tier: 'targeted', dealkit: true, ui: 'impact', ids: ['online.', 'room.', 'nearby.'], area: 'shared multiplayer protocol' }],
    [/^(apps\/server\/|api\/|src\/ai\/)/, { tier: 'targeted', dealkit: true, ui: 'impact', ids: ['online.', 'room.'], area: 'room server or its bot logic (the iOS online tests play against it)' }],
    // The app: its UI tests are found from what the changed code shows on screen.
    [/^apps\/ios\/AppUITests\/.*\.swift$/, { tier: 'targeted', ui: 'self', area: 'iOS UI tests' }],
    [/^apps\/ios\/App\/Assets\.xcassets\//, { tier: 'targeted', ui: 'smoke', area: 'iOS assets' }],
    [/^apps\/ios\/App\/.*\.swift$/, { tier: 'targeted', ui: 'impact', area: 'iOS app' }],
    [/^apps\/ios\/(README\.md|.*\.md)$/, { tier: 'quality', area: 'docs' }],
    [/^apps\/ios\//, { tier: 'full', area: 'iOS (unrecognised file)' }],
    // The web app, its tests and the rest: `quality` builds and tests all of it.
    [/^src\//, { tier: 'quality', area: 'web app' }],
    [/^(public|packages)\//, { tier: 'quality', area: 'web app' }],
    [/^(index\.html|vite\.config\.ts|tsconfig[^/]*\.json|eslint\.config\.js|package(-lock)?\.json|vercel\.json|render\.yaml)$/, { tier: 'quality', area: 'web build' }],
    [/^scripts\//, { tier: 'quality', area: 'scripts (tested by quality)' }],
    [/^(docs\/|\.github\/|[^/]+\.md$|\.gitignore$)/, { tier: 'quality', area: 'docs and CI' }],
  ];
  for (const [pattern, rule] of rules) if (pattern.test(file)) return { ...rule };
  return { tier: 'full', area: `unrecognised path ${file}` };
}

// ---------- Swift source reading (good enough for this codebase's formatting, and tested on it) ----------

const ID_LITERAL = /"([a-z][A-Za-z0-9]*\.(?:[A-Za-z0-9]+|\\\([^)"]*\))(?:\.(?:[A-Za-z0-9]+|\\\([^)"]*\)))*)"/g;

/** Identifier-shaped string literals: "home.seeAll", "hand.\(index)". */
export function idLiterals(text) {
  return [...text.matchAll(ID_LITERAL)].map((m) => m[1]);
}

/** Top-level declarations (column 0) with their line spans, 1-based and inclusive. */
export function swiftTopLevel(text) {
  const lines = text.split('\n');
  const decl = /^(?:@\w+(?:\([^)]*\))?\s+)*(?:(?:public|private|fileprivate|internal|final|indirect)\s+)*(struct|class|enum|extension|actor|protocol|func|let|var)\s+([A-Za-z_][A-Za-z0-9_.]*)/;
  const found = [];
  lines.forEach((line, i) => {
    const m = decl.exec(line);
    if (m) found.push({ kind: m[1], name: m[2], start: withLeadingComments(lines, i + 1, '') });
  });
  return found.map((d, i) => ({ ...d, end: (found[i + 1]?.start ?? lines.length + 1) - 1 }));
}

/** Moves a declaration's first line up over the doc comments and attributes written above it. */
function withLeadingComments(lines, start, indent) {
  let n = start;
  while (n > 1 && new RegExp(`^${indent}(///|//|@\\w)`).test(lines[n - 2])) n -= 1;
  return n;
}

/** Members one level in (4 spaces), so a change inside a big model names the function it touched. */
export function swiftMembers(text, span) {
  const lines = text.split('\n');
  const member = /^ {4}(?:@\w+(?:\([^)]*\))?\s+)*(?:(?:public|private|fileprivate|internal|static|final|override|mutating|nonisolated|lazy|weak|@MainActor)\s+)*(func|var|let|init|subscript)\b\s*([A-Za-z_][A-Za-z0-9_]*)?/;
  const found = [];
  for (let n = span.start; n <= span.end; n += 1) {
    const m = member.exec(lines[n - 1] ?? '');
    if (m) found.push({ kind: m[1], name: m[2] ?? m[1], start: Math.max(withLeadingComments(lines, n, ' {4}'), span.start) });
  }
  return found.map((d, i) => ({ ...d, end: (found[i + 1]?.start ?? span.end + 1) - 1 }));
}

const slice = (text, span) => text.split('\n').slice(span.start - 1, span.end).join('\n');
const mentions = (text, name) => new RegExp(`(?<![A-Za-z0-9_])${name.replace(/[.$]/g, '\\$&')}(?![A-Za-z0-9_])`).test(text);
const GENERIC_MEMBERS = new Set(['body', 'init', 'id', 'description', 'hash', 'subscript', 'view', 'model', 'state', 'app']);

/**
 * The screen identifiers a set of changed lines can affect.
 * - A changed type that shows identifiers itself: those identifiers.
 * - Otherwise (a helper view, the model): the types that use what changed (the member's name when
 *   it's specific, else the type's), followed upwards until something shows identifiers.
 * Only identifiers some UI test touches count: SF Symbol names ("cpu.fill") and settings keys look the same.
 * A declaration is new when the base version of its file doesn't declare it.
 * Returns the identifiers, and anything it couldn't place (which escalates the plan).
 * @param {Record<string, string>} sources App Swift files, path → text (the changed version)
 * @param {{ file: string, lines: number[] }[]} changes
 * @param {{ testIds?: string[], baseSources?: Record<string, string> }} context  all UI test identifiers;
 *   the same files before the change (a file missing there is new). Without them, every literal counts
 *   and nothing is new.
 */
export function impactedIds(sources, changes, { testIds, baseSources } = {}) {
  const shown = (text) => idLiterals(text).filter((id) => !testIds || testIds.some((t) => idsMatch(t, id)));
  const types = []; // every top-level declaration in the app, with its text
  for (const [file, text] of Object.entries(sources)) {
    for (const span of swiftTopLevel(text)) types.push({ file, ...span, text: slice(text, span), ids: shown(slice(text, span)) });
  }
  const baseDecls = (file) => {
    if (!baseSources) return null;
    const base = baseSources[file];
    if (base === undefined) return { types: new Set(), members: new Map() };
    const spans = swiftTopLevel(base);
    return { types: new Set(spans.map((t) => t.name)), members: new Map(spans.map((t) => [t.name, new Set(swiftMembers(base, t).map((m) => m.name))])) };
  };
  const ids = new Set();
  const via = [];
  /** Identifiers of the views a type builds, two levels down: a change to a container changes what they show. */
  const rendered = (type, depth = 2, out = new Set(), visited = new Set()) => {
    if (depth === 0) return out;
    for (const child of types) {
      if (child === type || visited.has(child) || !/^[A-Z]/.test(child.name) || !new RegExp(`(?<![A-Za-z0-9_.])${child.name}\\(`).test(type.text)) continue;
      visited.add(child);
      child.ids.forEach((id) => out.add(id));
      rendered(child, depth - 1, out, visited);
    }
    return out;
  };
  const unresolved = [];
  const seen = new Set();
  const climb = (names, depth, from, owner) => {
    if (depth > 4) { unresolved.push(`${from}: used too far from any screen`); return; }
    const users = types.filter((t) => !seen.has(`${t.file}:${t.start}`) && (owner
      ? mentions(t.text, owner) && names.some((n) => new RegExp(`\\.${n}(?![A-Za-z0-9_])`).test(t.text))
      : names.some((n) => mentions(t.text, n))));
    if (!users.length && owner) { climb([owner], depth, `${from} (through ${owner})`); return; }
    // Existing code no screen reaches (the app's root, a service): it can't be placed, so it escalates.
    if (!users.length) { unresolved.push(`${from}: no screen uses it`); return; }
    for (const user of users) {
      seen.add(`${user.file}:${user.start}`);
      if (user.ids.length) { user.ids.forEach((id) => ids.add(id)); via.push(`${from} → ${user.name}`); } else climb([user.name], depth + 1, `${from} → ${user.name}`);
    }
  };
  for (const { file, lines: changedLines } of changes) {
    const text = sources[file];
    const lines = [...new Set(changedLines)].sort((a, b) => a - b);
    const before = baseDecls(file);
    const typeIsNew = (span) => Boolean(before && !before.types.has(span.name));
    const memberIsNew = (span, member) => Boolean(before && before.types.has(span.name) && !before.members.get(span.name)?.has(member.name));
    if (text === undefined) { unresolved.push(`${file}: not readable`); continue; }
    const spans = swiftTopLevel(text);
    for (const line of lines) {
      const span = spans.find((s) => line >= s.start && line <= s.end);
      if (!span) { // imports or comments above the first declaration: the whole file
        spans.forEach((s) => { const t = types.find((x) => x.file === file && x.start === s.start); t.ids.forEach((id) => ids.add(id)); });
        continue;
      }
      const key = `${file}:${span.start}`;
      const type = types.find((t) => t.file === file && t.start === span.start);
      if (typeIsNew(span)) { if (!seen.has(key)) via.push(`${span.name} is new: traced through the changed code that uses it`); seen.add(key); continue; }
      // Narrow view builders and keep the entire screen for shared state, actions, and body.
      if (type.ids.length) {
        const part = swiftMembers(text, span).find((m) => line >= m.start && line <= m.end);
        const partText = part ? slice(text, part) : '';
        const viewBuilder = part && new RegExp(`\\b(?:var ${part.name}\\s*:|func ${part.name}\\([^\\n]*?\\)\\s*->)\\s*some View\\s*\\{`).test(partText);
        if (viewBuilder && !GENERIC_MEMBERS.has(part.name)) {
          const own = new Set([...shown(partText), ...rendered({ text: partText })]);
          if (own.size) {
            own.forEach((id) => ids.add(id));
            if (!seen.has(`${key}:${part.name}`)) via.push(`${span.name}.${part.name} shows ${own.size} identifiers`);
            seen.add(`${key}:${part.name}`);
            continue;
          }
        }
        const all = new Set([...type.ids, ...rendered(type)]);
        all.forEach((id) => ids.add(id));
        if (!seen.has(key)) via.push(`${span.name} shows ${all.size} identifiers`);
        seen.add(key);
        continue;
      }
      const down = rendered(type);
      if (down.size && !seen.has(`${key}:down`)) { seen.add(`${key}:down`); down.forEach((id) => ids.add(id)); via.push(`${span.name} builds views showing ${down.size} identifiers`); }
      const member = swiftMembers(text, span).find((m) => line >= m.start && line <= m.end);
      const specific = member && !GENERIC_MEMBERS.has(member.name);
      const name = specific ? member.name : span.name;
      const memberKey = `${key}:${name}`;
      if (seen.has(memberKey)) continue;
      seen.add(memberKey);
      if (specific && memberIsNew(span, member)) { via.push(`${span.name}.${name} is new: traced through the changed code that uses it`); continue; }
      // The declaring type isn't its own user: `store.restoreSlot(` inside AppModel isn't AppModel.restoreSlot.
      if (specific) { seen.add(key); climb([name], 1, `${span.name}.${name}`, span.name); seen.delete(key); }
      else climb([name], 1, span.name);
    }
  }
  return { ids, via, unresolved };
}

// ---------- UI tests ----------

/**
 * Each UI test with the identifiers it touches, its own and those of the helpers it calls.
 * @param {Record<string, string>} testFiles path → text
 * @returns {Record<string, { file: string, ids: Set<string>, line: number, end: number }>} keyed "Class/test"
 */
export function indexUiTests(testFiles) {
  const helpers = {}; // name → { ids, text }
  const tests = {};
  for (const [file, text] of Object.entries(testFiles)) {
    const lines = text.split('\n');
    let cls = null;
    const funcs = [];
    lines.forEach((line, i) => {
      const c = /^(?:final\s+)?class\s+(\w+)\s*:/.exec(line);
      if (c) cls = c[1];
      const f = /^\s*(?:(?:private|fileprivate|static|override|@MainActor)\s+)*func\s+(\w+)/.exec(line);
      if (f) funcs.push({ name: f[1], cls, start: i + 1 });
    });
    funcs.forEach((f, i) => {
      const end = (funcs[i + 1]?.start ?? lines.length + 1) - 1;
      const body = lines.slice(f.start - 1, end).join('\n');
      const own = new Set([...idLiterals(body), ...matchPatterns(body)]);
      if (/^test/.test(f.name) && f.cls === 'RunnerSelfTests') return;
      if (/^test/.test(f.name) && f.cls) tests[`${f.cls}/${f.name}`] = { file, own, body, line: f.start, end, ids: new Set(), ...onlyOn(body) };
      else (helpers[f.name] ??= []).push({ own, body });
    });
  }
  const expand = (body, into, depth = 0) => {
    if (depth > 4) return;
    for (const [name, defs] of Object.entries(helpers)) {
      if (!new RegExp(`(?<![A-Za-z0-9_.])${name}\\(`).test(body)) continue;
      for (const def of defs) { def.own.forEach((id) => into.add(id)); expand(def.body, into, depth + 1); }
    }
  };
  for (const test of Object.values(tests)) {
    test.own.forEach((id) => test.ids.add(id));
    expand(test.body, test.ids);
    delete test.own;
    delete test.body;
  }
  return tests;
}

/** A test that skips on one kind of device says so up front: `{ device: 'pad' }`, `{ device: 'phone' }` or nothing. */
function onlyOn(body) {
  for (const device of ['pad', 'phone']) {
    const other = device === 'pad' ? 'phone' : 'pad';
    const idiom = (d) => `userInterfaceIdiom\\s*==\\s*\\.${d}`;
    if (new RegExp(`XCTSkipUnless\\([^)]*${idiom(device)}|${idiom(device)}\\s+else\\s*\\{\\s*throw XCTSkip|XCTSkipIf\\([^)]*${idiom(other)}`).test(body)) return { device };
  }
  return {};
}

/** `identifier MATCHES 'hand\\.[0-9]+'` reads as the dynamic id "hand.\(n)". */
function matchPatterns(body) {
  const predicate = [...body.matchAll(/MATCHES '([a-z][A-Za-z0-9]*)\\\\\\\\\.\[0-9\]\+'/g)];
  const look = [...body.matchAll(/matching: "([a-z][A-Za-z0-9]*)\\\\\.\[0-9\]\+"/g)]; // ScreenLook.first(matching:)
  return [...predicate, ...look].map((m) => `${m[1]}.\\(n)`);
}

const dynamicPrefix = (id) => (id.includes('\\(') ? id.slice(0, id.indexOf('\\(')) : null);
/** Whether a test's identifier and one the app shows are the same control. */
export function idsMatch(testId, appId) {
  if (testId === appId) return true;
  const [tp, ap] = [dynamicPrefix(testId), dynamicPrefix(appId)];
  if (tp && ap) return tp === ap;
  if (ap) return testId.startsWith(ap) && /^\d+$/.test(testId.slice(ap.length));
  if (tp) return appId.startsWith(tp) && /^\d+$/.test(appId.slice(tp.length));
  return false;
}
const matchesPrefix = (id, prefix) => (prefix.endsWith('.') ? id.startsWith(prefix) : id === prefix);

/** UI tests that touch any of these identifiers (or prefixes ending in "."). */
export function testsTouching(index, appIds, prefixes = []) {
  return Object.entries(index)
    .filter(([, t]) => [...t.ids].some((tid) => [...appIds].some((aid) => idsMatch(tid, aid)) || prefixes.some((p) => matchesPrefix(tid, p))))
    .map(([name]) => name)
    .sort();
}

/** UI tests whose own lines, or a helper's, changed. A changed helper selects every test in its file. */
export function testsChanged(index, file, lines) {
  const inFile = Object.entries(index).filter(([, t]) => t.file === file);
  const hit = inFile.filter(([, t]) => lines.some((l) => l >= t.line && l <= t.end)).map(([n]) => n);
  const outside = lines.some((l) => !inFile.some(([, t]) => l >= t.line && l <= t.end));
  return outside ? inFile.map(([n]) => n).sort() : hit.sort();
}

// ---------- The plan ----------

/**
 * @param {{
 *   changes: { file: string, lines: number[], deleted?: boolean }[],
 *   appSources: Record<string, string>,
 *   uiTestFiles: Record<string, string>,
 *   baseSources?: Record<string, string>,  the changed app files as they were at the base (absent: new)
 * }} input
 */
export function plan({ changes, appSources, uiTestFiles, baseSources }) {
  const index = indexUiTests(uiTestFiles);
  const testIds = [...new Set(Object.values(index).flatMap((t) => [...t.ids]))];
  const allTests = Object.keys(index).sort();
  let tier = changes.length ? 'quality' : 'none';
  let dealkit = false;
  const reasons = [];
  const selected = new Set();
  const why = {};
  const add = (tests, reason) => tests.forEach((t) => { if (!selected.has(t)) { selected.add(t); why[t] = reason; } });
  const appChanges = [];
  let smoke = false;
  let planDiff = false;
  let runnerCheck = false;
  const changed = new Set();

  for (const change of changes) {
    const rule = classifyPath(change.file);
    tier = higherTier(tier, rule.tier);
    if (rule.dealkit) dealkit = true;
    if (rule.planDiff) planDiff = true;
    if (rule.runner) runnerCheck = true;
    reasons.push(`${change.file}: ${rule.area} → ${rule.tier}${rule.dealkit ? ' + DealKit' : ''}`);
    if (rule.ui === 'impact' && change.file.startsWith('apps/ios/App/')) appChanges.push(change);
    if (rule.ui === 'impact' && rule.ids) add(testsTouching(index, [], rule.ids), `${rule.area}`);
    if (rule.ui === 'self') {
      if (change.deleted) { tier = higherTier(tier, 'broad'); reasons.push(`${change.file}: a UI test file was deleted → broad`); continue; }
      const changedTests = testsChanged(index, change.file, change.lines);
      changedTests.forEach((t) => changed.add(t));
      add(changedTests, 'changed in this diff');
    }
    if (rule.ui) smoke = true;
  }

  if (appChanges.length) {
    const deleted = appChanges.filter((c) => c.deleted);
    if (deleted.length) { tier = higherTier(tier, 'broad'); reasons.push(`deleted app files (${deleted.map((c) => c.file).join(', ')}) can't be traced → broad`); }
    const { ids, via, unresolved } = impactedIds(appSources, appChanges.filter((c) => !c.deleted), { testIds, baseSources });
    via.forEach((v) => reasons.push(`  ${v}`));
    if (unresolved.length) { tier = higherTier(tier, 'broad'); unresolved.forEach((u) => reasons.push(`  couldn't trace ${u} → broad`)); }
    add(testsTouching(index, ids), 'reaches the changed code');
  }
  if (smoke) add(SMOKE_TESTS.filter((t) => index[t]), 'smoke');

  // iPhone runs what the change reaches; the iPad runs the smoke set, the tests changed in this diff, and the
  // iPad-only tests the change reaches (they'd only skip on iPhone). The iPad's measured differences were
  // sheet presentation, which no file rule predicts, so the smoke set covers it on every change (2026-12-06).
  // Rules add the games played through the screens on iPhone; code that can't be traced runs everything there.
  const padOnly = (tests) => tests.filter((t) => index[t]?.device === 'pad');
  const smokeHere = SMOKE_TESTS.filter((t) => index[t]);
  if (tier === 'rules') {
    add(GAME_TESTS.filter((t) => index[t]), 'plays a game through the screens (rules changed)');
    add(smokeHere, 'smoke');
    smoke = true;
  }
  const phone = tier === 'full' || tier === 'broad' ? allTests : [...selected].sort();
  const pad = tier === 'full' ? allTests
    : [...new Set([...(smoke ? smokeHere : []), ...changed, ...padOnly(tier === 'broad' ? allTests : [...selected])])].sort();
  let ui = phone.length || pad.length ? { phone, pad } : null;
  if (tier === 'full') dealkit = true;
  if (runnerCheck) {
    const withCheck = (tests) => [...new Set([...(tests ?? []), ...RUNNER_CHECK_TESTS])].sort();
    ui = { phone: withCheck(ui?.phone), pad: withCheck(ui?.pad) };
    RUNNER_CHECK_TESTS.forEach((t) => { why[t] ??= 'the runner changed: checked on each device'; });
  }
  return { tier, dealkit, ui, why, reasons, smoke: SMOKE_TESTS, allTests, planDiff, runnerCheck };
}

// ---------- Reusing a result ----------

/**
 * A recorded pass stands for exactly this: the same tree (code, tests, package-lock.json and every
 * other file), the same base on master, the same verification rules (a hash of scripts/verify) and
 * the same environment (Xcode, simulator runtime, macOS, Node, Swift). Change any and it reruns.
 */
export const reuseKey = ({ tree, base, rules, env }) => [tree, base, rules, env].join(':');

/** Whether a record can stand in for running the checks now. Uncommitted changes are never recorded. */
export const reusable = (record, plan) => Boolean(record?.ok && record.plan === plan);
