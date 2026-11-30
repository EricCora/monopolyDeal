# Handoff: verification sized to the change (2026-11-30)

From a Claude session (out of weekly usage) to whoever picks this up (Codex). Eric's request, in short: tapping the bug button and describing a problem should give a verified fix in about 10 to 30 minutes for ordinary issues, without weakening correctness. Spec: `docs/specs/2026-11-29-fast-verify.md`. Measurements so far: `docs/verification.md`. Decisions: `DECISIONS.md` (2026-11-29 entries).

## Rules that still apply
- **Nothing goes live until acceptance passes (Eric's instruction).** Pushing to `master` deploys to Vercel and Render. Never push to `master` or to GitHub; going live is Eric's step (bottom of this file).
- **Never weaken, skip or delete a test, or lengthen a timeout, to get a pass.** Eric approved correcting a test when the evidence shows the test itself is wrong, with its assertions kept. Record each such correction in DECISIONS.md.
- **Heavy work (simulators, `xcodebuild`, `swift test`) takes AgentRunner's `heavy` lock.** `npm run verify` does this itself; wrap anything ad hoc with `node ~/Developer/agentrunner-proposal/proto/ar.mjs lock heavy -- <command>`. If the lock stays busy, the answer is "not run yet", never "run anyway". Another session (AgentRunner) shares this 8 GB Mac. Don't touch its worktrees or `~/Developer/agentrunner-proposal`.
- Eric's reply style is in `~/.claude/CLAUDE.md`. Keep findings in this repo, and say plainly what wasn't verified.

## Where things are
| What | Where |
|---|---|
| Main work | branch `feature/fast-verify`, worktree `~/Developer/monopolyDeal-fast-verify`. Branched from `fix/watcher-session-timeout` (the AgentRunner session's watcher fixes, handoff `docs/handoff/2026-11-29-feedback-watcher.md`). Not pushed. |
| Turn-order numbers (Eric's side request) | branch `feature/turn-order-numbers`, worktree `~/Developer/monopolyDeal-turn-order`, based on `feature/fast-verify`. **Done and verified** (see below). |
| Planted regressions | branches `plant/*` (never merge), worktree `~/Developer/monopolyDeal-plants` |
| Replay bases | branch `replay/see-all-base` (`132fe35` plus the tooling), worktree `~/Developer/monopolyDeal-replay-bases/see-all-base`; rebuild with `scripts/overlay-base.sh` |
| Replay runs | `~/Library/Caches/MonopolyDealReplay/<name>/` (`result.json`, `watcher.log`, `config.json`); fix worktrees in `~/Developer/monopolyDeal-replays/<name>/` |
| Verification state | `~/Library/Application Support/MonopolyDealVerify/` (`runs.json`, `master-results.json`, `regression.json`, `activity.json`); replays use their own `verify-state/` |
| This handoff's files | `docs/handoff/2026-11-30-fast-verify/`: `patches/` (two unapplied selector and runner fixes), `bench/` (before and after logs, per-test comparison), `scripts/` (helper scripts; `$SCRATCH` = any scratch folder) |

## What exists (all on `feature/fast-verify`, committed)
- **`npm run verify`** (`scripts/verify/run.mjs`): one command that plans from the diff (`select.mjs`) and runs:
  - `quality` always;
  - DealKit in parallel, with xUnit parsing;
  - the selected UI tests on the already-booted device first, then the other.
  It reruns each failure once, then compares it with `master`'s recorded results (`master-results.json`) or a `master` checkout. A pass is recorded under tree, base, rules hash and environment fingerprint, and reused. `--plan`, `--only`, `--also`, `--full`, `--checkout`, `--base`. The last line is `VERIFY_RESULT {...}`.
- **Selector** (`scripts/verify/select.mjs`, 40 unit tests in `src/test/verify-select.test.ts`): path rules for quality, DealKit, targeted, broad and full. UI tests are chosen through screen identifiers:
  - a changed view's identifiers, and those of the views it builds;
  - model code traced upwards through its users;
  - only identifiers some test touches count;
  - new code is judged against the base;
  - code it can't place escalates;
  - unknown paths run everything.
- **Watcher** (`scripts/feedback/watcher.mjs`):
  - the gate runs the watcher's own `run.mjs` against the fix checkout;
  - sessions get `MD_VERIFY_BASE`;
  - the background full suite on `master` runs in chunks between reports (`scripts/verify/regression.mjs`). It yields: it never waits for the lock, steps aside for 10 minutes after any verify, and follows AgentRunner's admission rules (power, memory).
  - Regression reports are bounded (`regressionFiling` in `plan.mjs`, tested): one open report per test; a repeat within 7 days goes to Eric as `needs_you`; at most 2 a day. Their fixes must pass the failing tests (`--also`).
- **UI tests:** the game-playing tests decide each move from one snapshot (`AppUITests/ScreenLook.swift`). The lobby drag test had three fixes (DECISIONS.md, 2026-11-29).
- **Replays:**
  - `scripts/feedback/replay.mjs <name> --report <dir> --base <sha> [--mirror]` submits through `scripts/feedback/local-inbox.ts`, the same handler code as Vercel, into a local inbox.
  - `--mirror` pushes to a local bare mirror, never GitHub.
  - It refuses a base whose `scripts/verify` differs from this checkout's.
  - It prints a timing breakdown: queue, session, the session's verify, gate.
- Docs updated: CLAUDE.md, AGENTS.md, PARALLEL_WORK.md, the README files, `docs/agentrunner-feedback.md`.

## Measured results (details in `docs/verification.md` and `bench/`)
| | Before | After |
|---|---|---|
| Whole iOS suite, same 29 tests per device | 2 h 37 min | 56 min |
| Four game-playing tests, iPhone / iPad | 51.3 / 62.9 min | 8.9 / 13.7 min |
| DealKit, 147 tests | 327 s | 134 s |
| Failures in the full run | drag (both devices), home audit (both), match history (iPhone) | drag (iPhone, flaky: about 1 in 6 alone; the gate's rerun absorbs it) |
| Turn-order change (an ordinary app change), 7 UI tests per device | n/a | 41 min (the room-with-bot test alone took 7 to 8.5 min) |

Planted regressions, all caught by the right test: A (shared state, 23 min including a `master` run), B (saves, 3.2 min), C (Swift rule, 1.6 min), D (TypeScript rule, 1 min), F (web, 1 min). Vercel deploy from push to ready: 34 to 37 s (Vercel API). Render's time was not measured.

## In flight when this was written
- **See All replay, first attempt** (`see-all`, report `20261130-015657-uini`, mirror mode). The watcher process may still be running; it finishes by itself. Read `~/Library/Caches/MonopolyDealReplay/see-all/result.json` and `watcher.log`, and record the result in `docs/verification.md` as "first attempt". It found two real problems, fixed by the unapplied patches:
  1. A one-line change in `HomeView`'s See All button selected 22 of 30 UI tests, because the selector works per whole type. The session's verify and the gate each ran 22 tests on both devices.
  2. The session's `npm run verify` outlived Claude's 2-minute shell limit and went to the background. The session then started a second run, which queued behind the first. Neither run was recorded, so the gate ran everything again.

## What to do next, in order
1. **Wait for the See All replay to end.** Check with `ps aux | grep 'watcher.mjs --once'`. Don't change `scripts/verify` while a replay runs: the gate would hash different rules and couldn't reuse the session's pass.
2. **Apply the two patches,** from the repo root of `~/Developer/monopolyDeal-fast-verify`:
   ```bash
   python3 docs/handoff/2026-11-30-fast-verify/patches/member-patch.py .
   ```
   ```bash
   python3 docs/handoff/2026-11-30-fast-verify/patches/join-patch.py .
   ```
   - `member-patch`: inside a view, a change to one computed property or function counts only that part's identifiers, plus what it builds; `body` still counts the whole view. It adds a unit test. Checked in a throwaway copy: 40 tests pass; the new session's diff selects 6 tests instead of 22; the original See All and rearrange-players fixes stay at 6 and 11.
   - `join-patch`: `npm run verify` waits for an identical run in progress for the same checkout and takes its result. It records the reason and failures. The fix prompt tells sessions to run verify in the background and wait for `VERIFY_RESULT`.
   - Then run `npx vitest run src/test/verify-select.test.ts src/test/scripts-syntax.test.ts src/test/feedback-watcher-plan.test.ts` and `npm run quality`.
   - Recheck the plants' plans with `node scripts/verify/run.mjs --checkout ~/Developer/monopolyDeal-plants --base feature/fast-verify --plan`, after `git rebase feature/fast-verify` on each `plant/*`. Expected: A targeted (7, including `testDeletingSaves…`), B targeted + DealKit, C and D broad + DealKit, F quality.
   - Commit.
   - Add a unit test for the join behaviour if practical (it's I/O-heavy; at least check by hand by starting `npm run verify` twice on a committed tree).
3. **Rebuild the See All base and replay again from scratch:**
   ```bash
   docs/handoff/2026-11-30-fast-verify/scripts/overlay-base.sh 132fe35 replay/see-all-base
   ```
   ```bash
   cd ~/Developer/monopolyDeal-replay-bases/see-all-base && npm ci && npm run quality
   ```
   ```bash
   cd ~/Developer/monopolyDeal-fast-verify && node scripts/feedback/replay.mjs see-all-2 --report "$HOME/Library/Application Support/MonopolyDealFeedback/inbox/reports/20261118-235940-rno7" --base $(git rev-parse replay/see-all-base) --port 8795 --mirror
   ```
   `overlay-base.sh` rebuilds that worktree from scratch (hence `npm ci`). Record the timing breakdown the replay prints.
4. **Replay rearrange players** (report `20261127-080654-vpgu`). Its base is the `feature/fast-verify` tip itself, since the feature isn't on it:
   ```bash
   node scripts/feedback/replay.mjs vpgu --report "$HOME/Library/Application Support/MonopolyDealFeedback/inbox/reports/20261127-080654-vpgu" --base $(git rev-parse HEAD) --port 8796 --mirror
   ```
   Don't commit to `scripts/verify` during it.
5. **Regression-report demo** (`scripts/regression-demo.sh`; edit `$REPO` if needed):
   - run `setup`, then `step` until the background run reports `complete` (it sets the baseline on two tests on iPhone);
   - run `plant` (pushes `plant/a-shared-restore` to the mirror's `master`);
   - run `step` until it files a regression report into the local inbox, then `step` once more: the watcher fixes it, its fix must pass the failing test (`--also`), and it pushes to the mirror.
   - Record what happened, and that a second completion on the same failure is held "already on it".
6. **Bug-button test:** run `scripts/submit-e2e.sh`, wrapped in `ar lock heavy -- …`, since it calls `xcodebuild` directly. A simulator build pointed at the local inbox sends a real report through the app's own sheet. Untested so far: whether App Transport Security allows `http://127.0.0.1` from the simulator. If it doesn't, use `localhost` or report it as a limit; don't weaken ATS in the shipping config.
7. **Recovery check (advisor's suggestion):** stop the watcher mid-gate in a replay, restart it, and confirm it retries as checks only on the kept work.
8. **Optional speed-up:** `PlaytestRoundTests/testRoomWithABotAndTheLobbyBetweenMatches` varies from 2.3 to 8.5 min, because it plays an unseeded online match against a hard bot. The room server already accepts a client seed when `MULTIPLAYER_ALLOW_CLIENT_SEED=true`; passing a seed from the test through the iOS client would make it deterministic. That's app work: spec it first.
9. **Finish `docs/verification.md`:**
   - fill `<!-- REPLAYS -->` (both replays, including the first See All attempt, with queue, implementation, verification and gate time, and deploy time as estimated);
   - fill `<!-- LIMITS -->`, covering:
     - the drag test's flakiness;
     - Render's deploy time not measured;
     - the phone install not exercised;
     - ATS;
     - the room test's variance;
     - the cold-boot cost;
     - the 3.4 GB idle simulator;
     - selector heuristics: the identifier-based tracing is an approximation, with conservative escalation.
   - Ask the advisor or a reviewer before calling it done.
10. **Clean up** (keep anything Eric still needs):
    - remove the `plant/*` branches and the worktrees `monopolyDeal-plants`, `monopolyDeal-fast-verify-before` and `monopolyDeal-replay-bases`;
    - remove the replay worktrees and caches under `~/Developer/monopolyDeal-replays` and `~/Library/Caches/MonopolyDealReplay`;
    - remove `~/Library/Caches/MonopolyDealBuild/300b786a` (the "before" benchmark's build).
    - Don't touch `~/Developer/monopolyDeal-feedback-work` (vpgu's real work), `refs/preserve/*`, `backup/*` or the old replay leftovers the AgentRunner handoff lists, without Eric.

## Turn-order numbers (Eric's side request): done
- **What changed:**
  - iOS nearby and online lobbies number each player (1 in gold goes first) and show a reorder grip for the host;
  - the instruction sentence is gone, there and on the web card;
  - VoiceOver reads "1st" and offers Move Earlier and Move Later.
- **Tests:**
  - the web test checks the numbers and that the instructions are gone;
  - the drag test checks the positions before and after.
- **Verified:**
  - `npm run verify` passed: 7 UI tests per device, and the drag test passed on its rerun on iPad;
  - the screenshots were checked;
  - the web card was checked in a browser.
- **Not done:** merging. It sits on top of `feature/fast-verify`. If that doesn't merge first, rebase it onto `master`.

## Going live (Eric's step, only after acceptance)
- **Before running it:**
  - make sure the AgentRunner handoff's watcher fixes are included (they are: this branch builds on them);
  - make sure `npm run quality` passes on `feature/fast-verify`.
- **From `~/Developer/monopolyDeal`:**
  ```bash
  git merge --ff-only feature/fast-verify && git push origin master && launchctl kickstart -k gui/$(id -u)/com.ericcora.monopolydeal-feedback
  ```
- **What happens next:** the restarted watcher retries the stuck vpgu report with the new gate, and starts the background full suite on `master` when idle.
- **Rollback:** revert the merge, push, and run the same `kickstart`.
