# Verification: how a change is checked, and what it costs

Measured on Eric's M1 MacBook Pro, 8 GB, Xcode 27 and iOS 27 simulators, 2026-11-29. Spec: `docs/specs/2026-11-29-fast-verify.md`. Decisions: `DECISIONS.md` (2026-11-29).

## In one paragraph
`npm run verify` reads a change and runs what it needs. A web change gets `quality` (about 40 s). An iOS screen change gets `quality`, then the UI tests that reach the changed code plus a five-test smoke set, on iPhone and then iPad. Rules, multiplayer and saves add DealKit. Rule changes add the whole UI suite on iPhone. Build settings, the verification tooling, and anything the rules can't place get everything. Fix sessions, ordinary sessions and the report watcher's gate all use the same command. The gate reuses a session's pass for the same commit. After a fix ships, the watcher runs the whole suite on `master` in the background, a chunk at a time between reports, and files a report if something newly breaks.

## Before (the pipeline as handed over)
<!-- BEFORE -->

## After
<!-- AFTER -->

## The tiers
Chosen by `scripts/verify/select.mjs` from the diff against where the branch left `master`. `npm run verify -- --plan` prints the choice and every reason. Each tier includes the ones above it.

| Tier | When | What runs |
|---|---|---|
| quality | always | `npm run quality`: lint, 700+ TypeScript tests (engine, fuzz, conformance traces, app, watcher, selector), web build. About 40 s. |
| DealKit | Swift rules, bots, saves (`DealStats`), multiplayer (`DealOnline`, `DealNearby`), the room server, `src/engine` | The Swift package tests on macOS, no simulator: conformance with 1,000 recorded TypeScript games, fuzzing, bots, saves, and online matches against a real room server. |
| targeted | any app or UI test change | The UI tests that reach the changed code, plus the smoke set, on iPhone then iPad. |
| broad | rules (`src/engine`, `DealEngine`, `DealAI`), deleted app files, anything it can't trace | Every UI test on iPhone, the targeted set on iPad, and DealKit. |
| full | build settings (`.pbxproj`, `Info.plist`, schemes, `Package.swift`), the verification tooling, any path no rule knows | Everything on both devices. |

**How UI tests are chosen (no list to maintain):**
- Each UI test is indexed by the screen identifiers it touches (`"home.seeAll"`), including those of the helpers it calls.
- A changed view contributes the identifiers it shows, and those of the views it builds, two levels down. Only identifiers some test touches count: an SF Symbol name like `"cpu.fill"` looks the same but isn't one.
- Model code, and views that show nothing a test touches, are traced upwards through the types that use what changed, until something a test touches is found.
- Code that is new since the base isn't traced, because its callers are in the same diff.
- Existing code that no screen reaches (the app's root, a service) escalates to broad.
- A changed UI test runs itself. A changed helper in a test file runs every test in that file.
- **Smoke set** (about 2 minutes per device): `testMenusOpen`, `testPassAndPlayHidesHandsUntilRevealed`, `testSavedGameSurvivesRelaunch`, `testCreatesAnOnlineRoom` and `testTappingACardStillOpensItsOptions`. Together they cover launch, every menu, a local turn, a save across relaunch, an online room, and the hand.

**Results are never checked twice:**
- A pass is recorded under the tree, the base, the rules (a hash of `scripts/verify`) and the environment (Xcode, simulator runtime, macOS, Node, Swift). Any change reruns the checks, and uncommitted work is never recorded.
- The watcher's gate therefore reuses the fix session's own `npm run verify`.
- `master`'s per-test results are kept per commit and environment. They come from the background run and from earlier comparisons, so a failure is compared with `master` without running `master` again.

**Sharing the Mac:**
- Simulators and Swift builds take AgentRunner's `heavy` lock. A lock that stays busy for an hour means "not run yet", never "run anyway".
- One simulator is booted at a time. The last one stays up for 10 minutes for the next run, then shuts down (an idle one holds about 3.4 GB).
- The background run never waits for the lock, steps aside for 10 minutes after any `npm run verify`, and runs only on power without memory pressure.


## Replays of the two original reports
<!-- REPLAYS -->

## Planted regressions
<!-- PLANTS -->

## Limits and what isn't measured
<!-- LIMITS -->
