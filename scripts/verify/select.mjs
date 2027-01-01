// Decides which checks a change needs. Pure: the caller reads git and files, this only decides,
// so every rule here is unit-tested (src/test/verify-select.test.ts).
//
// Per-path risk sets the native tier. The whole diff determines the preflight:
// prose checks, a native test-index check, or full web quality. Unknown paths run everything.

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

/**
 * Tests that were asked for on every device and skipped on each one. A test may skip a device it isn't for,
 * but one that never ran anywhere proves nothing, however green the rest is. `only` names the tests for one kind of
 * device (a plan's `devices`): a full check asks no other device, so a skip on that one is enough.
 */
export function skippedEverywhere(requested, results, only = {}) {
  const devices = Object.keys(DEVICES);
  const skipped = (d, test) => requested[d]?.includes(test) && results[d]?.[test]?.result === 'Skipped';
  const asked = [...new Set(devices.flatMap((d) => requested[d] ?? []))];
  return asked.filter((test) => devices.every((d) => skipped(d, test)) || (only[test] && skipped(only[test], test)));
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
    // Build settings can affect every target.
    [/\.(pbxproj|xcscheme|xctestplan|entitlements|plist|xcconfig)$/, { tier: 'full', area: 'iOS build settings' }],
    [/^apps\/ios\/(Config|MonopolyDeal\.xcodeproj)\//, { tier: 'full', area: 'iOS build settings' }],
    [/^apps\/ios\/DealKit\/Package\.(swift|resolved)$/, { tier: 'full', area: 'Swift package manifest' }],
    // The verification tooling is checked by what it does, not by running every app test (2026-12-06):
    // the selector by replaying master's recent plans; the runner by a fast test and planted failures on
    // each device, which the background run can't do for it (it runs on the same runner code).
    [/^scripts\/verify\/(select|changes|plan-diff|metrics)\.mjs$/, { tier: 'quality', planDiff: true, area: 'the test selector (master\'s recent plans replayed)' }],
    [/^scripts\/(ios_verify\.mjs|verify\/)/, { tier: 'targeted', dealkit: true, planDiff: true, runner: true, area: 'the verification runner (DealKit, a fast test and planted failures on both devices)' }],
    [/^apps\/ios\/AppUITests\/RunnerSelfTests\.swift$/, { tier: 'targeted', runner: true, dealkit: true, planDiff: true, area: 'runner self-tests' }],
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
    // Web entry points, tests and tooling need the full web check.
    [/^src\//, { tier: 'quality', area: 'web app' }],
    [/^(public|packages)\//, { tier: 'quality', area: 'web app' }],
    [/^((?:index|final-play)\.html|vite\.config\.ts|tsconfig[^/]*\.json|eslint\.config\.js|package(-lock)?\.json|vercel\.json|render\.yaml)$/, { tier: 'quality', area: 'web build' }],
    [/^scripts\//, { tier: 'quality', area: 'scripts (tested by quality)' }],
    [/^(docs\/|\.github\/|[^/]+\.md$|\.gitignore$)/, { tier: 'quality', area: 'docs and CI' }],
  ];
  for (const [pattern, rule] of rules) if (pattern.test(file)) return { ...rule };
  return { tier: 'full', area: `unrecognised path ${file}` };
}

/** Only prose in known documentation locations qualifies. An asset can be shared by the web. */
export const isDoc = file => /^(?:[^/]+|docs\/.+|(?:apps\/ios|scripts\/feedback)\/README|packages\/shared\/PROTOCOL_COMPATIBILITY)\.md$/.test(file);

export function preflightFor(changes) {
  const code = changes.filter(c => !isDoc(c.file));
  if (!code.length) return changes.length ? 'docs' : 'none';
  // The app and XCTest sources are built by Xcode. DealKit fixtures, online code,
  // packages, assets imported by web CSS and unknown paths keep the web checks.
  if (code.some(c => classifyPath(c.file).runner)) return 'quality';
  return code.every(c => /^apps\/ios\/(?:App|AppUITests)\/.*\.swift$/.test(c.file)) ? 'native' : 'quality';
}

// Swift source reading follows the formatting of this codebase.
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
  // Keep the traversal of one edit separate from other edits. Two branches may
  // converge at a screen. Visiting it once must not make the second branch a dead end.
  const callers = new Map();
  const usersOf = (type) => {
    if (!callers.has(type)) callers.set(type, types.filter(t => t !== type && mentions(t.text, type.name)));
    return callers.get(type);
  };
  // A private method may only be called inside its type. Follow those calls to
  // the outward-facing member instead of attributing every use of the type to it.
  // Fall back to the type on overloads, extensions, cycles or unknown callers.
  const localCallers = (origin, name, all) => {
    const text = sources[origin.file];
    const methods = swiftMembers(text, origin);
    const start = methods.filter(m => m.name === name);
    if (start.length !== 1 || !/\bprivate func\b/.test(slice(text, start[0])) || all.some(t => t.name === origin.name)) return [];
    const follow = (member, path) => {
      if (path.includes(member) || path.length >= 4 || GENERIC_MEMBERS.has(member.name)) return [];
      const users = all.filter(t => new RegExp('[.]' + member.name + '(?![A-Za-z0-9_])').test(t.text));
      const parents = methods.filter(m => m !== member && mentions(slice(text, m), member.name));
      for (const caller of parents) {
        const reached = follow(caller, [...path, member]);
        if (!reached.length) return [];
        users.push(...reached);
      }
      return users;
    };
    return follow(start[0], []);
  };
  const climb = (origin, member) => {
    const from = member ? origin.name + '.' + member : origin.name;
    const all = usersOf(origin);
    const direct = member ? all.filter(t => new RegExp('[.]' + member + '(?![A-Za-z0-9_])').test(t.text)) : [];
    if (member && !direct.length) direct.push(...localCallers(origin, member, all));
    const queue = [{ type: origin, path: member && !direct.length ? from + ' (through ' + origin.name + ')' : from, depth: 1 }];
    const visited = new Set([origin]);
    let reached = false;
    const issues = unresolved.length;
    for (const { type, path, depth } of queue) {
      const users = type === origin && direct.length ? direct : usersOf(type);
      // A leaf SwiftUI view never constructed anywhere in the app cannot
      // display a dependency. An edit to the view itself still needs a trace.
      if (!users.length && type !== origin && type.kind === 'struct' && /^\w* *struct \w+: View \{/m.test(type.text)) continue;
      if (!users.length) { unresolved.push(path + ': no screen uses it'); continue; }
      for (const user of users) {
        if (visited.has(user)) continue;
        visited.add(user);
        const next = path + ' → ' + user.name;
        if (depth > 4) { unresolved.push(next + ': used too far from any screen'); continue; }
        if (user.ids.length) {
          user.ids.forEach(id => ids.add(id));
          reached = true;
          via.push(next);
        } else queue.push({ type: user, path: next, depth: depth + 1 });
      }
    }
    if (!reached && all.length && issues === unresolved.length) unresolved.push(from + ': no path to a screen');
  };
  for (const { file, lines: changedLines } of changes) {
    const text = sources[file];
    const lines = [...new Set(changedLines)].sort((a, b) => a - b);
    const before = baseDecls(file);
    const typeIsNew = (span) => Boolean(before && !before.types.has(span.name));
    const memberIsNew = (span, member) => Boolean(before && before.types.has(span.name) && !before.members.get(span.name)?.has(member.name));
    if (text === undefined) { unresolved.push(`${file}: not readable`); continue; }
    const spans = swiftTopLevel(text);
    const members = new Map();
    const checked = new Set();
    for (const line of lines) {
      const span = spans.find((s) => line >= s.start && line <= s.end);
      if (!span) { // imports or comments above the first declaration: the whole file
        spans.forEach((s) => { const t = types.find((x) => x.file === file && x.start === s.start); t.ids.forEach((id) => ids.add(id)); });
        continue;
      }
      const key = `${file}:${span.start}`;
      const type = types.find((t) => t.file === file && t.start === span.start);
      if (typeIsNew(span)) { if (!seen.has(key)) via.push(`${span.name} is new: traced through the changed code that uses it`); seen.add(key); continue; }
      if (!members.has(span)) members.set(span, swiftMembers(text, span));
      const member = members.get(span).find(m => line >= m.start && line <= m.end);
      // Whole-file changes often touch hundreds of lines in the same ViewBuilder.
      if (checked.has(member ?? span)) continue;
      checked.add(member ?? span);
      // Narrow view builders and keep the entire screen for shared state, actions, and body.
      if (type.ids.length) {
        const part = member;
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
      const down = type.rendered ??= rendered(type);
      if (down.size && !seen.has(`${key}:down`)) { seen.add(`${key}:down`); down.forEach((id) => ids.add(id)); via.push(`${span.name} builds views showing ${down.size} identifiers`); }
      const specific = member && !GENERIC_MEMBERS.has(member.name);
      const name = specific ? member.name : span.name;
      const memberKey = `${key}:${name}`;
      if (seen.has(memberKey)) continue;
      seen.add(memberKey);
      if (specific && memberIsNew(span, member)) { via.push(`${span.name}.${name} is new: traced through the changed code that uses it`); continue; }
      climb(type, specific ? name : null);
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
      // A local function nested in an XCTest belongs to that test.
      const f = /^ {0,4}(?:(?:private|fileprivate|static|override|@MainActor)\s+)*func\s+(\w+)/.exec(line);
      if (f) funcs.push({ name: f[1], cls, local: /\b(?:private|fileprivate)\b/.test(line), start: withLeadingComments(lines, i + 1, ' {4}') });
    });
    funcs.forEach((f, i) => {
      const end = (funcs[i + 1]?.start ?? lines.length + 1) - 1;
      const body = lines.slice(f.start - 1, end).join('\n');
      const own = new Set([...idLiterals(body), ...matchPatterns(body)]);
      if (/^test/.test(f.name) && f.cls === 'RunnerSelfTests') return;
      if (/^test/.test(f.name) && f.cls) tests[`${f.cls}/${f.name}`] = { file, own, body, line: f.start, end, ids: new Set(), helpers: new Set(), ...onlyOn(body) };
      else (helpers[f.name] ??= []).push({ file, name: f.name, own, body, line: f.start, end, local: f.local });
    });
  }
  const expand = (body, test, depth = 0) => {
    if (depth > 4) return;
    for (const [name, defs] of Object.entries(helpers)) {
      if (!new RegExp(`(?<![A-Za-z0-9_.])${name}\\(`).test(body)) continue;
      for (const def of defs) {
        if (def.local && def.file !== test.file) continue;
        test.helpers.add(def);
        def.own.forEach(id => test.ids.add(id));
        expand(def.body, test, depth + 1);
      }
    }
  };
  for (const test of Object.values(tests)) {
    test.own.forEach((id) => test.ids.add(id));
    expand(test.body, test);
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

/**
 * Every test that can run on one kind of device, for a run of everything. A test for the other kind would only skip,
 * and a skip at once stops Xcode's screen recording as it starts, which can crash Apple's test helper (DECISIONS.md, 2027-01-01).
 */
export const testsFor = (index, kind) => Object.keys(index).filter((t) => !index[t].device || index[t].device === kind).sort();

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

/** Keep every test in the file for a changed helper, plus its cross-file callers.
 * A brand-new private helper can only have new callers in the same file. */
export function testsChanged(index, file, lines, before) {
  const inFile = Object.entries(index).filter(([, t]) => t.file === file);
  const hit = inFile.filter(([, t]) => lines.some((l) => l >= t.line && l <= t.end)).map(([n]) => n);
  const outside = lines.filter(l => !inFile.some(([, t]) => l >= t.line && l <= t.end));
  if (!outside.length) return hit.sort();
  const callers = Object.entries(index).filter(([, t]) =>
    [...t.helpers].some(h => h.file === file && outside.some(l => l >= h.line && l <= h.end)));
  const newHelpers = callers.flatMap(([, t]) => [...t.helpers]).filter(h =>
    h.file === file && h.local && before !== undefined && !mentions(before, h.name));
  const onlyAdded = outside.every(l => newHelpers.some(h => l >= h.line && l <= h.end));
  const local = onlyAdded ? hit : inFile.map(([n]) => n);
  return [...new Set([...local, ...callers.map(([n]) => n)])].sort();
}

// A screen map supplements identifier tracing. A layout-only edit may use the
// map alone only when both versions prove the same behavior and all tests exist.
const TABLE_AUDIT = 'AccessibilityAuditTests/testTablePassesTheAudit';
const HOME_AUDIT = 'AccessibilityAuditTests/testHomeScreenPassesTheAudit';
const SEAT = [TABLE_AUDIT, 'GameplayUITests/testIPadTableWorksInLandscape'];
const HOME = [HOME_AUDIT, 'CircuitMenuUITests/testLargestTextKeepsTheHomeTitleAboveAppearance'];
const LOBBY = ['CircuitMenuUITests/testLobbyAddBotFitsBesideThePlayerCount', 'GameplayUITests/testCreatesAnOnlineRoom'];

function screenTests(file, span, text, line) {
  if (file === 'apps/ios/App/Views/Table/PokerTable.swift' && span.name === 'SeatPill') return SEAT;
  if (file === 'apps/ios/App/Views/Menus/HomeArt.swift' && span.name === 'HomeWordmark') return HOME;
  if (file === 'apps/ios/App/Views/Menus/HomeView.swift' && span.name === 'HomeView') return HOME;
  if (file === 'apps/ios/App/Views/Online/OnlineViews.swift' && span.name === 'RoomLobbyView') {
    const part = swiftMembers(text, span).find(m => m.start <= line && m.end >= line);
    if (['roster', 'addBot', 'botSeats'].includes(part?.name)) return LOBBY;
  }
  return [];
}

// Compare both sides, including removed lines. Only standalone presentation
// modifiers with simple arguments may disappear. Preserve actions, data, control
// flow, accessibility, hit testing and any expression we don't understand.
function withoutLayout(text) {
  const modifier = /^\.(?:frame|padding|fixedSize|lineLimit|tracking|kerning|fontWeight|minimumScaleFactor|multilineTextAlignment|foregroundStyle|font)\([.\w,: ?!-]*(?: == nil \? (?:nil|\d+) : \d+)?\)$/;
  return text.split('\n').map(s => s.trim()).filter(s => s && !s.startsWith('//') && !modifier.test(s))
    .join('\n')
    // The compact and expanded alternatives render the very same value.
    .replace(/ViewThatFits\(in: \.horizontal\) \{\n(Text\(\w+(?:\.\w+)*\))\n\1\n\}/g, '$1');
}

// The install sheet is presented by a UIKit overlay, outside the SwiftUI view
// graph. Keep the app smoke set and the report suite, including both date orders.
function installChange(change, text, index) {
  const { file, lines } = change;
  if (change.deleted || !text || !lines.length || !file.startsWith('apps/ios/App/Report/')) return false;
  const tests = ['testALaterInstallEndsTheWaitForAnEarlierRequest', 'testAnEarlierInstallDoesNotEndTheWait'];
  if (!tests.every(name => index['ReportUITests/' + name])) return false;
  const spans = swiftTopLevel(text);
  const members = new Set(['installInFlight', 'refresh', 'requestInstall', 'installProgress', 'covers', 'setPendingInstall']);
  return lines.every(line => {
    const span = spans.find(s => s.start <= line && s.end >= line);
    if (span?.name === 'InstallSheet') return true;
    if (span?.name !== 'ReportCenter') return false;
    return swiftMembers(text, span).some(m => members.has(m.name) && m.start <= line && m.end >= line);
  });
}

function mappedScreen(change, appSources, baseSources) {
  const { file, lines } = change;
  const before = baseSources?.[file];
  const text = appSources[file];
  const tests = new Set();
  if (!text || !lines.length) return { tests, layout: false };
  const spans = swiftTopLevel(text);
  let mapped = true;
  for (const line of lines) {
    const span = spans.find(s => s.start <= line && s.end >= line);
    const names = span ? screenTests(file, span, text, line) : [];
    if (!names.length) mapped = false;
    names.forEach(t => tests.add(t));
  }
  return { tests, layout: Boolean(mapped && before && before !== text && withoutLayout(before) === withoutLayout(text)) };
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
  const preflight = preflightFor(changes);
  const replay = changes.some(c => /^(?:src\/(?:engine|ai|cards|replay)\/|apps\/ios\/DealKit\/Sources\/(?:DealEngine|DealAI)\/|scripts\/replay_verify\.mjs$)/.test(c.file));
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
  const mapped = new Set();
  const code = changes.filter(c => !isDoc(c.file));
  const testOnly = code.length > 0 && code.every(c => classifyPath(c.file).ui === 'self' && !c.deleted);

  for (const change of changes) {
    const rule = classifyPath(change.file);
    tier = higherTier(tier, rule.tier);
    if (rule.dealkit) dealkit = true;
    if (rule.planDiff) planDiff = true;
    if (rule.runner) runnerCheck = true;
    if (isDoc(change.file)) { reasons.push(change.file + ': documentation'); continue; }
    reasons.push(`${change.file}: ${rule.area} → ${rule.tier}${rule.dealkit ? ' + DealKit' : ''}`);
    if (rule.ui === 'impact' && change.file.startsWith('apps/ios/App/')) {
      if (installChange(change, appSources[change.file], index)) {
        allTests.filter(t => t.startsWith('ReportUITests/')).forEach(t => mapped.add(t));
        reasons.push('Install progress is covered by the report suite and smoke checks.');
      } else appChanges.push(change);
    }
    if (rule.ui === 'impact' && rule.ids) add(testsTouching(index, [], rule.ids), `${rule.area}`);
    if (rule.ui === 'self') {
      if (change.deleted) { tier = higherTier(tier, 'broad'); reasons.push(`${change.file}: a UI test file was deleted → broad`); continue; }
      const changedTests = testsChanged(index, change.file, change.lines, baseSources?.[change.file]);
      if (!changedTests.length) {
        tier = higherTier(tier, 'broad');
        reasons.push(change.file + ': no UI test owner found → broad');
      }
      changedTests.forEach((t) => changed.add(t));
      add(changedTests, 'changed in this diff');
    }
    if (rule.ui) smoke = true;
  }

  if (preflight === 'docs') tier = 'docs';
  if (testOnly && tier === 'targeted' && changed.size) {
    smoke = false;
    reasons.push('Only UI tests changed. Run their affected cases on supported devices.');
  }
  // A regression written with the fix adds its own requirements. It cannot turn
  // a presentation-only edit into a behavior change or displace any screen test.
  const screens = appChanges.map(c => mappedScreen(c, appSources, baseSources));
  for (const screen of screens) for (const t of screen.tests) if (index[t]) mapped.add(t);
  const layout = appChanges.length > 0 && tier === 'targeted'
    && code.every(c => !c.deleted && (appChanges.includes(c) || classifyPath(c.file).ui === 'self'))
    && screens.every(s => s.layout && [...s.tests].every(t => index[t]));
  if (layout) {
    smoke = false;
    reasons.push('Only mapped layout modifiers changed. Require the screen regressions on each supported device.');
  }
  add([...mapped], 'mapped screen regression');
  if (appChanges.length && !layout) {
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
  const supported = (tests, kind) => [...tests].filter(t => !index[t].device || index[t].device === kind).sort();
  const mustRun = new Set([...mapped, ...changed]);
  const required = { phone: supported(mustRun, 'phone'), pad: supported(mustRun, 'pad') };
  const phone = tier === 'full' ? testsFor(index, 'phone') : tier === 'broad' ? allTests : supported(selected, 'phone');
  const pad = tier === 'full' ? testsFor(index, 'pad')
    : [...new Set([...(smoke ? smokeHere : []), ...required.pad, ...padOnly(tier === 'broad' ? allTests : [...selected])])].sort();
  let ui = phone.length || pad.length ? { phone, pad } : null;
  if (tier === 'full') dealkit = true;
  if (runnerCheck) {
    const withCheck = (tests) => [...new Set([...(tests ?? []), ...RUNNER_CHECK_TESTS])].sort();
    ui = { phone: withCheck(ui?.phone), pad: withCheck(ui?.pad) };
    RUNNER_CHECK_TESTS.forEach((t) => { why[t] ??= 'the runner changed: checked on each device'; });
  }
  if (tier === 'broad' || tier === 'full') reasons.unshift('Wide selection: ' + reasons.find(r => r.includes('→ ' + tier)).trim());
  const devices = Object.fromEntries(allTests.filter(t => index[t].device).map(t => [t, index[t].device]));
  return { tier, preflight, replay, dealkit, ui, required, devices, why, reasons, smoke: smoke ? smokeHere : [], allTests, planDiff, runnerCheck };
}

/** Apply CLI and watcher requests identically to previews, local runs and hosted jobs. */
export function withRequests(p, { full = false, also = [], only, device } = {}) {
  const byDevice = fn => Object.fromEntries(Object.keys(DEVICES).map(kind => [kind, fn(kind)]));
  const unique = tests => [...new Set(tests)].sort();
  if (only) {
    if (full || !only.length || (device && !Object.hasOwn(DEVICES, device))
        || only.some(t => !p.allTests.includes(t) || (device && p.devices[t] && p.devices[t] !== device))) {
      throw Error('Expected a supported --only Class/test and --device phone or pad');
    }
    const ui = byDevice(kind => device && kind !== device ? [] : unique(only.filter(t => !p.devices[t] || p.devices[t] === kind)));
    return { ...p, tier: 'only', preflight: 'none', replay: false, dealkit: false, planDiff: false, runnerCheck: false,
      ui, required: ui, reasons: ['--only ' + only.join(', ')] };
  }
  if (full) {
    const ui = byDevice(kind => unique([...p.allTests, ...(p.ui?.[kind] ?? [])].filter(t => !p.devices[t] || p.devices[t] === kind)));
    p = { ...p, tier: 'full', preflight: 'quality', replay: true, dealkit: true, ui, reasons: ['--full: everything', ...p.reasons] };
  }
  if (!also.length) return p;
  const required = byDevice(kind => [...p.required[kind]]);
  for (const entry of also) {
    if (entry === 'dealkit') continue;
    const parts = entry.split('|');
    const test = parts.pop();
    const name = parts[0];
    if (parts.length > 1 || (parts.length && !Object.values(DEVICES).includes(name)) || !p.allTests.includes(test)) {
      throw Error('Required UI test is missing or has an unknown device: ' + entry);
    }
    for (const [kind, deviceName] of Object.entries(DEVICES)) {
      if (name ? name === deviceName : !p.devices[test] || p.devices[test] === kind) required[kind].push(test);
    }
  }
  const ui = byDevice(kind => unique([...(p.ui?.[kind] ?? []), ...required[kind]]));
  return { ...p, tier: ['none', 'quality', 'docs'].includes(p.tier) ? 'targeted' : p.tier,
    preflight: p.preflight === 'none' ? 'quality' : p.preflight, dealkit: p.dealkit || also.includes('dealkit'),
    ui, required: byDevice(kind => unique(required[kind])), reasons: [...p.reasons, 'Required by the caller: ' + also.join(', ')] };
}

/** What a plan asks for, as one line. Two runs with the same line were asked for the same checks. */
export const planned = (p) => JSON.stringify({ tier: p.tier, preflight: p.preflight, replay: p.replay, dealkit: p.dealkit, ui: p.ui,
  requiredUi: Object.fromEntries(Object.entries(DEVICES).map(([kind, name]) => [name, p.required[kind]])) });

// ---------- Reusing a result ----------

/**
 * A recorded pass stands for exactly this: the same tree (code, tests, package-lock.json and every
 * other file), the same base on master, the same verification rules (a hash of scripts/verify) and
 * the same environment (Xcode, simulator runtime, macOS, Node, Swift). Change any and it reruns.
 */
export const reuseKey = ({ tree, base, rules, env }) => [tree, base, rules, env].join(':');

/** Whether a record can stand in for running the checks now. Uncommitted changes are never recorded. */
export const reusable = (record, plan) => Boolean(record?.ok && record.plan === plan);
