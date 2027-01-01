# How to verify a change

This is the project's testing policy. The executable rules live in [select.mjs](../scripts/verify/select.mjs) and [run.mjs](../scripts/verify/run.mjs). See the [December 12 evaluation](verification-evaluation.md) for evidence and limitations.

## One final verification

1. Identify what could break and the check that would expose it. For a bug, commit the failing regression first. While editing, run that case or the closest focused tests. Inspect the affected screen for any visible change.
2. Preview the whole branch against its merge base with `origin/master`. Include any known regression on its affected device. Check the plan names it. Explain the printed reason for a broad or full plan. If the plan misses a risk, add evidence or expand it.
3. Commit the change and run **one** final `npm run verify` with any required cases. The feedback watcher runs this step for its own fixes. Report the verdict and remaining gaps. The verifier includes the applicable lint, build, replay, Swift and simulator checks. Avoid repeating them as standalone commands or AgentRunner jobs.

### Focused iterations

Choose the relevant line. An isolated UI run is never saved as a final result.

```sh
npm run test -- src/test/saved-games-screen.test.tsx
npm run verify -- --only AccessibilityAuditTests/testTablePassesTheAudit --device pad
```

### Normal handoff

```sh
npm run verify -- --plan
npm run verify
```

### Handoff with a known failure

For example, use this handoff to require an iPad case even if it already fails on the base. A bare case applies to all supported devices. Multiple cases are comma-separated and `dealkit` adds the Swift package suite.

```sh
npm run verify -- --plan --also 'iPad Pro 13-inch (M5)|AccessibilityAuditTests/testTablePassesTheAudit'
npm run verify -- --also 'iPad Pro 13-inch (M5)|AccessibilityAuditTests/testTablePassesTheAudit'
```

## What the verifier selects

The first check considers **every** path, including untracked files and both sides of a rename. The native checks are additive. One higher-risk file can widen a whole branch.

| Change | First check |
|---|---|
| No diff | No verification. Use `--base` to compare a historical revision, or explicitly request a regression. |
| Markdown only, in the root, `docs/`, iOS and feedback README files or shared protocol guide | Check changed prose for unresolved conflicts and missing local links, check fences and reject empty or binary content. No application run. |
| Only Swift under `apps/ios/App/` or ordinary `AppUITests/`, optionally with documentation | Focused tests for the selector, real XCTest index and device rules. The native build and selected UI cases follow. |
| Anything else | `quality` checks the generated API bundle, lint, all TypeScript tests and web build. Shared assets, DealKit fixtures, runner self-tests and mixed web/native diffs stay here. |
| Engine, bots, cards or replay code | Also run `replay:verify`. Regenerate traces and the API bundle when their inputs change. |

The Linux CI job uses the same first-check policy. It runs replay with full web quality. Missing history defaults to full web checks. The native gate remains a separate responsibility. A Linux pass cannot prove simulator behavior.

| Native risk | Required work |
|---|---|
| Only a UI test | Run changed cases on supported devices. Changed existing helpers include their file and detected cross-file callers. A new private helper uses its changed callers. |
| Mapped layout only | Compare both versions. Only simple presentation modifiers or equivalent duplicate text layouts qualify. Require the mapped cases on supported devices and any changed UI tests. |
| Other app changes | Reached iPhone tests and smoke on both devices. Add changed tests, mapped cases and reached iPad-only tests on iPad. |
| Swift package tests and fixtures | DealKit. |
| Multiplayer, server and shared protocol, Swift save and stats code | DealKit plus the matching UI flows and smoke. |
| Shared rules or Swift bots | DealKit, smoke, three iPhone game playthroughs and any affected screens. |
| Broad | Unresolved existing code or deleted app files run every iPhone test, plus iPad smoke, iPad-only, changed and mapped tests. |
| Full | Build settings, package manifest, unknown paths or explicit `--full` run DealKit and every app test on both devices. A test for one kind of device runs only there. |
| Selector or plan reporting | Web quality and the last 50 first-parent plans under old and new rules. A changed plan is shown for review. A failed selection, an empty plan for a change or an omitted required case fails. |
| Runner | Also run DealKit and a fast real UI test with two planted failures on each device. The permanent failure and the retry-only pass must both be recognized. |

### How a screen is identified

- The selector follows Swift declarations, members, callers and child views to identifiers touched by UI tests. It follows nested helpers and distinguishes a shared caller from a dead end. The trace is a heuristic based on source formatting. Unknown ownership widens testing.
- Explicit mappings cover the seat pill, home title and home view, and room roster controls. Installation status lives in a UIKit overlay and gets the report suite plus smoke. Edits to actions or data do not qualify as presentation-only. With missing mappings the normal trace remains in effect.
- Smoke checks cover menus, hidden hands, save and relaunch, online room creation and tapping a card. The runner retries a failing UI case once in the same invocation and records flaky passes. A required case cannot be absent, skipped or excused by a failure on `master`. A test may skip a device it isn't for, but one that both devices skip, or that skips the only device it is for, fails the check.
- The background watcher checks the complete native suite in chunks on `master`. A regression outside the selected tests can surface later. Use `--full` for a risk that truly needs both complete suites. Keep the tests intact.

## Measuring cost and coverage

The local log retains up to 200 results keyed by tree, base, rules and environment. It omits dirty runs, focused iterations, reused results, deferrals and hosted work. A new result can replace an earlier one. Failure counts describe recorded outcomes, including retries and early failures. They cannot measure personal waiting time or prove that a selected test would fail again.

```sh
npm run verify:stats
npm run verify:stats -- --since 2026-12-07T08:00:00Z --replay
node scripts/verify/plan-diff.mjs --base origin/master --count 50 --json /tmp/monopoly-plans.json
```

The optional failure replay reads historical trees without running historical code. It distinguishes automatically selected cases from explicitly requested ones. It returns nonzero if evidence is missing, unknown, unreadable or empty. Use `--until` for an exclusive timestamp. Inspect misses before changing selection. A recorded stage failure identifies the stage, sometimes without a test name.

## Why a UI test failed

Each failed or retried UI test leaves its message, line and a picture from the moment it failed in `failures/<result bundle name>/` in the verify state folder, for a week. The first 12 per run get a picture, which needs `ffmpeg`. Saving them never changes a result. For a result bundle from an earlier run: `node scripts/verify/failures.mjs <bundle.xcresult>`. Xcode records some landscape tests sideways.

## When the Mac is busy

Run `npm run verify` or `npm run ios:verify` directly. Each command protects its own local simulator work. A surrounding heavy lock reserves the Mac before the verifier can see the queue. Use `-- --local` to require local execution, and `npm run verify -- --force --local` to require fresh local evidence.

- Identical clean `verify` requests in separate worktrees can share one live attempt. Each waiter receives the same outcome, including a failure. A dead owner can be replaced. An active owner keeps its place even during a long suite.
- An available Mac goes first. A compatible AgentRunner can move a waiting iOS plan to this public repository's standard GitHub macOS runner when the expected time saved justifies startup. An unpublished commit, a dirty checkout, a background or deferred gate, and a job already holding the Mac stay local. There is no push, new account or billing setup.
- GitHub checks the exact committed tree, requested tests, Xcode build, iOS runtime and device models. The local verifier checks the returned evidence, including runner self-tests and required tests. Public results and logs are visible on GitHub. The workflow uploads no artifacts or build caches. Local result bundles stay on the Mac.
- A hosted pass can be reused separately for up to 24 hours for the same commit, base, selection, rules and local environment. A cancellation or failed test remains visible. Unavailable capacity or incompatible tools leave the local queue open. After a lost connection the next matching request looks up the original run before trying to run anywhere.
- `npm run verify -- --plan` is local and never dispatches. A hosted result includes the run link and `route` in the JSON. Exit 75 means deferred. Exit 2 means there was no reliable verdict.

### On another Mac

A Mac in the AgentRunner network can run the same checks on a pushed commit, from any computer or cloud session. [agentrunner.json](../agentrunner.json) names them:

| Check | What it runs |
|---|---|
| `verify` | What `npm run verify` would pick for the branch, measured against `master` on GitHub |
| `ios-smoke` | The five smoke tests on both devices |
| `ios-full` | Everything, on both devices, in five parts |

That Mac makes a new iPhone and iPad simulator for each check and deletes them afterwards. `AGENTRUNNER_SIMULATORS` says which they are, and the verifier uses no others there. The result, and pictures of failures, come back with the check. It doesn't count as a saved local result. On your own Mac, keep using `npm run verify`.

`ios-full` runs as five jobs: `checks` (quality, replay, plan diff and DealKit), and half of the UI tests each for `phone-1`, `phone-2`, `pad-1` and `pad-2`. They can run side by side and on different Macs, and only a part that lost its Mac runs again. Each part plans the whole check and does its share ([parts.mjs](../scripts/verify/parts.mjs)). Then [judge.mjs](../scripts/verify/judge.mjs) plans it once more from the commit. It passes only if every part passed on that commit with that plan, every test ran exactly once on each device it is for, and none was skipped everywhere. The other two checks stay whole, because most are short and each part has to install and build first.

**Verification results can be reused:**
- A pass is recorded under the tree, the base, the rules (a hash of `scripts/verify`) and the environment (Node for a documentation-only run, otherwise also Xcode, simulator runtime, macOS and Swift). Any change reruns the checks, and uncommitted work is never recorded.
- The watcher owns final verification and can reuse an exact pass when one already exists. An identical concurrent run in the same checkout waits for the active result. A two-process fixture verified one successful run and one failing run with its normal retry. Both callers got the same verdict.
- `master`'s per-test results are kept per commit and environment. They come from the background run and from earlier comparisons, so a failure is compared with `master` without running `master` again.

**Sharing the Mac:**
- With a compatible AgentRunner, standalone `verify`, `ios:verify` and background regression chunks report heavy-lock waits, acquisition and the final verdict to the local Compute Queue. A chunk is not a whole sweep. A busy lock is deferred, not failed; missing proof never earns a pass. Only fixed task tags are passed to the observer. Older installations work unchanged.
- Simulators and Swift builds take AgentRunner's `heavy` lock. A known live owner can run for over an hour. Work waits for a valid lease, moves to an eligible hosted runner, or explicitly defers. An unreadable installed lock cannot grant permission to run.
- One of verify's simulators is booted at a time. Verify only shuts down simulators it booted itself; another session's simulator is left alone. Standalone checks shut down their verifier-owned simulator before releasing the heavy lock. Background verification keeps it warm only when the next scheduled chunk uses that same device, for up to 10 minutes (`MD_SIM_KEEP_MINUTES`). AgentRunner's idle reaper timing is unchanged and is the fallback for abandoned jobs.
- The background run never waits for the lock, steps aside for 10 minutes after any `npm run verify`, and runs only on power without memory pressure.

# Historical benchmarks and demos

The following measurements describe earlier revisions. Use the policy above for current work.

## Before (the pipeline as handed over)
Measured 2026-11-29: the full `npm run ios:verify` as handed over (`ff2ab61`, which is `master` plus the watcher fixes), in a new checkout, with nothing else running.

| Step | Time |
|---|---|
| Room server, DealKit (47 s build, 319 s of tests run one after another), app build | 7 min |
| UI tests, iPhone 18 Pro Max (29 tests) | 70 min |
| UI tests, iPad Pro 13-inch (29 tests) | 80 min |
| **Whole suite** | **2 h 37 min** |

- Failures: the lobby drag test on both devices, the home-screen audit on both ("the app has no process ID": a launch failure), and `testAMatchInTheHistoryOpensItsLogAndReplay` on iPhone. All three are on `master` too: this checkout has no app changes.
- **Four tests took most of it:** they play whole games through the screen. They took 51 of 67 test-minutes on iPhone (76%) and 63 of 77 on iPad (81%).

| Test | iPhone | iPad |
|---|---|---|
| `GameplayUITests/testClassicGamePlaysToAWinner` | 17.9 min | 17.5 min |
| `GameplayUITests/testNoMercyGamePlaysToAWinner` | 15.4 min | 15.9 min |
| `PlaytestRoundTests/testLocalGameScreens` | 12.3 min | 12.7 min |
| `PlaytestRoundTests/testRoomWithABotAndTheLobbyBetweenMatches` | 5.7 min | 16.8 min |
| the other 25 | 16.2 min | 14.5 min |

**What a report cost end to end (from the AgentRunner session's replays, 2026-11-28 to 29):**
- See All: 21 minutes of fixing, then 2 h 50 min of checks.
- Rearrange players: about 3.5 hours from pickup to "fixed".

**Why it took so long:**
- **Every iOS change ran every UI test on both devices.** Each failure was then rerun, and run again on `master` in a second checkout built from cold.
- **Each new fix worktree built from cold:** DealKit 6.3 min and the app 61 s (measured).
- **The session ran `npm run quality` and its own UI tests with `--only`,** which built and ran both devices again. The gate then repeated all of it.
- **The game-playing tests decided each move with about a dozen accessibility queries.** Each query walks the whole screen's tree; `isSafelyHittable` takes two snapshots per control.
- **Simulators:** the iPhone stayed booted through the whole iPad run, on 8 GB.
- `npm run quality` (lint 7 s, 662 TypeScript tests 23 s, type-check 6 s, web build 2 s) and `npm ci` (3 s) were never the problem.


### The lower-level checks

The serial Swift benchmark log records every test duration. The largest classes were engine conformance at 108.2 seconds, online integration at 85.0 seconds and engine fuzzing at 82.3 seconds. The 1,000-game conformance replay alone took 108.1 seconds. The lobby disconnect recovery test took 30.2 seconds because it waits for the real disconnect window.

In a serially scheduled run of the current branch's TypeScript quality tier, lint, Vitest and build took 65.1 seconds in total. The three longest test files were engine fuzzing (30.4 seconds, 5 tests), engine conformance (27.5 seconds, 2 tests) and the app integration suite (27.2 seconds, 61 tests). Vitest overlaps files, so those durations cannot be added to get wall time. The known timings and raw Swift and iOS results are in [the benchmark logs](handoff/2026-11-30-fast-verify/bench/).

## After
### The whole suite, same 29 tests on each device
Measured 2026-11-29/30 with `npm run ios:verify` on this branch, run the same way as the "before" run.

| Step | Before | After |
|---|---|---|
| DealKit (147 tests) | 319 s, one class at a time | 134 s, classes in parallel |
| App build | in a cold checkout, 61 s | incremental, 7 s |
| UI tests, iPhone | 70 min | 27 min |
| UI tests, iPad | 80 min | 26 min |
| **Whole suite** | **2 h 37 min** | **56 min** |
| Failures | drag test (both), home audit (both), match history (iPhone) | drag test (iPhone; see below) |

**Per test (minutes; ✓ passed, ✗ failed):**

| Test | iPhone before | iPhone after | iPad before | iPad after |
|---|---|---|---|---|
| `testClassicGamePlaysToAWinner` | 17.9 ✓ | 2.1 ✓ | 17.5 ✓ | 1.8 ✓ |
| `testNoMercyGamePlaysToAWinner` | 15.4 ✓ | 1.2 ✓ | 15.9 ✓ | 1.5 ✓ |
| `testLocalGameScreens` | 12.3 ✓ | 2.2 ✓ | 12.7 ✓ | 2.5 ✓ |
| `testRoomWithABotAndTheLobbyBetweenMatches` | 5.7 ✓ | 5.4 ✓ | 16.8 ✓ | 4.0 ✓ |
| `testHomeScreenPassesTheAudit` | 4.2 ✗ | 0.6 ✓ | 1.7 ✗ | 1.6 ✓ |
| `testAMatchInTheHistoryOpensItsLogAndReplay` | 1.7 ✗ | 1.9 ✓ | 2.0 ✓ | 2.0 ✓ |
| `testTheHostHoldsABotAndDragsItToTheTop` | 0.3 ✗ | 0.6 ✗ | 0.4 ✗ | 0.6 ✓ |
| the other 22 (each within ±0.3 min of before) | 9.9 | 10.8 | 10.4 | 10.8 |

- **Coverage is the same.** The same 29 tests ran on each device (two device-specific tests skip on the other device, as before), with the same assertions. The game tests make the same moves through the same controls; they decide each move from one snapshot instead of a dozen queries. The drag test gained assertions.
- **The game-playing optimization, measured on its own** (the four tests alone, before against after, on the same Mac): iPhone 51.3 → 8.9 min, iPad 62.9 → 13.7 min. The two "plays to a winner" tests print their step count and time (`playToFinish: N steps in S s`).
- **The home audit:** it failed before because the app had no process ID. That was the first test after a cold simulator boot, and it waited 4 minutes. Now the runner boots the simulator before testing, and it passed on both devices.

<!-- AFTER-REPORTS -->

## Audit of 2026-12-06
Measured from this Mac's records, 2026-11-29 to 12-06: 125 Xcode result bundles, 24 recorded `npm run verify` runs and 98 master commits. Bundles are pruned per checkout, so the sample is about a week.

| Recorded gate | Runs | Wall time | Share in the simulator |
|---|---|---|---|
| targeted, both devices | 5 | 23 to 41 min | 64 to 96% |
| broad (rule changes) | 6 | 30 to 45 min | 88 to 96% |
| full | 4 | 57 to 75 min | about 85 to 90% |

- One full UI pass took 24 min of tests on iPhone and 27 on iPad (36 tests). Each device run paid 2 to 4 min of setup.
- 18 of 98 commits ran `full` only for edits to `scripts/verify/`. Three of the four full gates of 12-05/06 ran in the two tooling checkouts.
- iPad failed differently from iPhone once for the same code (`testLocalGameScreens`, fixed in the test by `2628714`).
- Retries: 71 rerun bundles took 239 min. Two whole gates (107 min) failed only on the drag flake.
- Flaky tests: the lobby drag test failed 34 of 63 runs, local game screens 10 of 47, deleting saves 10 of 38 (including a planted bug), the table audit 3 of 25. Each passed every run after its last fix (7, 3, 3 and 3 runs).
- Repriced under the new tiers with one model (per-test medians plus 150 s setup a device run), the same recorded gates come to 4.2 h instead of 11.2 h: tooling 4.1 h saved, rules 2.2 h, app changes 0.8 h. This is an estimate, to check against a week of runs under the new rules.

## Replays of the two original reports
The first See All replay used the broader selector. The watcher picked it up about 4 seconds after submission. The fix was committed about 6 minutes after pickup. The session spent about an hour in total, including multiple verification invocations, before handing it to the gate. No reusable result had been saved. The gate selected 22 tests on each device and retried two failures on each. The watcher stopped before publishing a verdict and kept both commits. The abandoned verification process was stopped after capturing its result bundles, so it released the shared lock.

| First See All attempt | iPhone | iPad |
|---|---:|---:|
| 22 selected tests, summed test time | 801 s | 1,437 s |
| Two retry tests, summed test time | 121 s | 103 s |
| Still failing after retry | Match history and lobby drag | Lobby drag |

These times come from Xcode result bundles and exclude builds, boot and baseline comparison. Replanning that same fix with the member-aware selector selects six tests per device, including the See All regression test and five smoke tests. The preserved rearrange-players fix selects 12 per device, including its turn-order test, the smoke set and tests that use the changed setup screen and its children.

## Restart recovery

A local fixture used the real report API and watcher, with a stand-in fix session and local Git mirror. The API accepted the report with HTTP 201. The watcher wrote `fixing` with phase `checks` and started the gate. Stopping the watcher with SIGKILL ended its check process. A restart reused the same committed fix, retried checks, published `fixed` and offered the build. The mirror moved to that commit. The fix session was invoked once.

## iPhone report submission

`ReportUITests/testButtonOpensTheReportSheetOverTheTable` ran on the iPhone 18 Pro Max simulator against the local report handler. The first run stopped before sending because XCTest did not focus the multiline field in landscape. The retry tapped inside the first line, kept the original assertions, and passed. The endpoint returned HTTP 201 and stored both `report.json` and `screenshot.jpg` in the local Git inbox. Build and test took 169 seconds with the existing build directory. The simulator accepted the loopback HTTP URL with the shipping transport settings.

## Fresh See All replay

The app report was replayed from the historical build with the new verification tooling. The watcher published `fixed` and offered the build from its local mirror at `260254c`.

| Stage | Measured time |
|---|---:|
| Submission to pickup | 5.4 s |
| Coding session, including all its checks | 25 min 25 s |
| Standalone iPhone check during the session | 8 min 53 s, including lock wait, cold build and app launch |
| First targeted invocation, which stopped on web tests | 1 min 47 s |
| Successful targeted invocation | 11 min 44 s |
| Gate and local mirror push | 3.2 s |
| **Pickup to fixed** | **25 min 34 s, down from about 3 h 11 min** |

The first targeted invocation retried two different failures in the historical web suite while the submission test occupied the Mac. The next invocation passed without an app change between the runs. It reused the iOS build, which took 1.7 seconds to update. The watcher reused the complete pass and ran no UI tests again.

| Selected UI test | iPhone | iPad |
|---|---:|---:|
| Creates an online room | 21.4 s | 120.8 s |
| Opens the menus | 25.0 s | 50.9 s |
| Hides hands until revealed | 26.7 s | 26.8 s |
| Restores a save after relaunch | 39.6 s | 36.2 s |
| See All lists the in-progress game | 35.5 s | 31.5 s |
| Opens card options on tap | 17.2 s | 16.1 s |
| **Device wall time** | **204.6 s** | **427.8 s** |

All 12 checks passed. Device wall time includes runner, app and device overhead. The web regression failed before the implementation and passed after it.

## Fresh rearrange-players replay

The watcher resumed the fix after the T3 Code interruption and published `fixed` at local mirror commit `3ad92b1`. Pickup to fixed was **71 min 38 s**, versus about **3 h 30 min** in the earlier replay. The final gate took **31 min 16 s**, including web quality and 11 UI checks per device. All 22 UI checks passed.

The fix session's own verification was cut off at about 30 minutes during the iPad run, so it never wrote a reusable result. The watcher ran the complete plan under its own deadline. The final workflow assigns that gate to the watcher from the start, with the agent running focused checks while editing. This timing includes both the T3 interruption and the canceled verification. No separate clean timing for this report under the final handoff policy was measured.

| Selected UI test | iPhone | iPad |
|---|---:|---:|
| Creates an online room | 47.9 s | 29.4 s |
| Opens the menus | 25.5 s | 24.9 s |
| Hides hands until revealed | 25.1 s | 20.2 s |
| Shows rent and timer controls | 16.5 s | 11.1 s |
| Restores a save after relaunch | 31.2 s | 22.1 s |
| Plays and replays a speed game | 117.9 s | 112.1 s |
| Opens card options on tap | 23.3 s | 19.5 s |
| Moves a bot to the start of the local turn order | 23.5 s | 15.7 s |
| Opens a log and replay from match history | 134.0 s | 116.1 s |
| Plays a local game | 136.4 s | 163.3 s |
| Plays an online room with a bot | 348.6 s | 180.0 s |

The room playthrough matched `timer.slider`, an identifier shared with local setup, although the change was to local seat order. The selector kept the wider coverage because the setup view body changed. The measured 10-to-30-minute goal was reached on See All. This broader replay took longer even in the final gate.

## Background regression demo

An isolated two-test iPhone baseline passed at `17dfa25`. The mirror advanced to a planted bug at `821cc26` that removed the refresh after undoing a save deletion. The background check observed the save test fail twice, in 101.9 and 50.0 seconds, while the menu test passed. After admission, detection and report filing took 6 minutes. AgentRunner deferred the run earlier when the idle simulator left memory pressure high.

The watcher filed one report, and the fix session restored the refresh at `79e3c93`. The final watcher gate required the reported iPhone check and ran seven selected checks per device. All passed, including an iPad retry after XCTest could not tap Delete on the first attempt. The gate took 14 min 59 s. From picking up the report to publishing `fixed` and offering the build from the local mirror took **23 min 28 s**.

Feeding the same failure to the filing policy with the saved in-progress report returned “already on it.” With the completed status, it returned “needs you” and declined another automatic fix. The live demo exercised the real regression runner, report generation, watcher-owned verification and Git mirror publication.


## Planted regressions
Five bugs were planted on throwaway branches (`plant/*`, never merged), one per kind of risk. Each went through `npm run verify` exactly as the report gate runs it, against this branch.

| Plant | Kind of change | Plan chosen | Caught by | Time to the verdict |
|---|---|---|---|---|
| A: `AppModel.restoreSlot` stops refreshing the list | shared state, reached only through the model | targeted: 7 UI tests per device | `testDeletingSavesNeedsNoDialogAndUndoBringsThemBack` on both devices, twice each, passing on `master` | 23 min (8.5 of them running `master`, which the background run's record normally answers) |
| B: `DealStore.restoreSlot` loses the slot | saves (DealKit) | targeted + DealKit | `StatsAndStoreTests/testADeletedSlotComesBackUnchanged` | 3.2 min |
| C: the Swift hand limit off by one | rules (Swift) | broad + DealKit | `EngineConformanceTests/testRecordedGamesReplayIdentically` | 1.6 min |
| D: the TypeScript hand limit off by one, bundle rebuilt | rules (TypeScript), cross-platform | broad + DealKit | `engine-conformance.test.ts` in `quality` | 1 min |
| F: web Saved Games hides the game in progress | web only | quality | 3 Saved Games tests in `quality` | 1 min |

**What the plants found in the selector, before any of these passed:**
- **Plant A at first selected the whole suite.** `AppModel` called `store.restoreSlot(`, so it was taken as a user of its own member, and tracing spread everywhere. A type isn't its own user now (tested).
- **First drafts of D and F were caught for the wrong reason.** D was stopped by the out-of-date API bundle check, and F by lint on a constant condition. Both were rewritten as realistic changes, and the right tests caught them.

**Probing real files found these too (fixed, each with a unit test):**
- `PlayerAvatar` and `AppModel` were taken for screens because of strings like `"cpu.fill"`.
- An edited one-line property in `PromptPanel` looked like new code.
- `PromptPanel`'s own prompts live in child panels, which weren't counted.
- The app's root fell through to the smoke set instead of escalating.

| A change to | Plan now |
|---|---|
| `SavedGamesView` | 7 tests per device |
| `SetupView` | 9 |
| `AppModel.saveToNewSlot` | 7 |
| `PromptPanel` | 21 |
| `CardView`, `PlayerAvatar`, `NearbyVault` | broad (used too widely to narrow) |
| `MonopolyDealApp` | broad |
| a `.pbxproj` or `Info.plist`, or an unknown path | full |


## Limits and what isn't measured
- Selector tracing uses Swift declaration spans and accessibility identifiers. It widens the plan when it cannot place existing code. The full background suite remains the backstop for interactions across screens.
- The lobby drag test is still intermittent. The room playthrough varied from 2.3 to 8.5 minutes after optimization. Its bot game starts without a fixed seed.
- A cold iPhone test took 129 to 200 seconds on this Mac, compared with 54 seconds on a booted simulator. An idle simulator held about 3.4 GB.
- The Vercel deployment sample was 34 to 37 seconds from push to ready. Render time and real-phone install time have no measurement in this benchmark. Acceptance uses a local inbox and a bare Git mirror.

- On the 8 GB Mac, overlapping two full TypeScript runs with the inherited simulator gate caused timing failures. Serial reruns passed on the historical replay base (677 tests) and on this branch (`npm run verify` on the quality tier, 723 tests, 66.9 seconds including lint and build).

- macOS maintenance sleep interrupted an overnight quality run and caused four test timeouts. The serial retry passed all 728 tests, lint and build. The regression demo used a temporary sleep assertion and released it on completion.
- The full-suite timing comes from the earlier benchmark with the optimized iOS runner. The last watcher and selector changes were exercised through the replays, the end-to-end regression demo and the quality suite. A fresh comprehensive run at the final tip remains unmeasured.
- Production deployment and a physical iPhone install were outside these isolated runs. The original inbox reports and their recovered worktrees were preserved.
