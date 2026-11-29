# Handoff: the bug-report watcher (2026-11-29)

From the AgentRunner session to the Monopoly Deal session that now owns the watcher and its verification methods. After this handoff, the AgentRunner session doesn't edit `scripts/feedback/`, `scripts/ios_verify.mjs`, `fix-prompt.md` or their tests.

## Status: not live
- **The fixes:** everything below is on branch `fix/watcher-session-timeout` (pushed for this handoff), 17 commits on top of `master` `f73a375`. `npm run quality` passes (662 tests).
- **Live today:** the running launchd agent (`com.ericcora.monopolydeal-feedback`) still runs the old watcher from `~/Developer/monopolyDeal` on `master`.
- **Going live** is one command, recorded as Eric's step 0 in the AgentRunner checklist. The permission check refused my push to `master`, which deploys, so it stays his decision:
  ```
  cd ~/Developer/monopolyDeal && git merge --ff-only fix/watcher-session-timeout && git push origin master && launchctl kickstart -k gui/$(id -u)/com.ericcora.monopolydeal-feedback
  ```
  Rollback: revert the merged commits, push, run the same `kickstart`.
- **Expected after going live:**
  - the new watcher's first pick is report vpgu, as a retry (simulated read-only against the real inbox: nothing else is picked; the 2026-11-13 test reports count as "decided" failures);
  - it resumes session `40dc0ee2-…` in the kept worktree, rebases onto the new `master` (checked: merges cleanly), runs the full gate (about 3 hours), pushes, and offers a build.

## The two original reports
| Report | Note | State in the real inbox | Work |
|---|---|---|---|
| `20261118-235940-rno7` "See All opens empty" | ran out of time (90 min) on 11-18 | `fixed` (fixed by other means on 11-19; commits `31bc6c9`…`abbeb11` are on `master`) | nothing pending |
| `20261127-080654-vpgu` "rearrange players in local play" | ran out of time (90 min) on 11-27 | `failed` ("ended without a result"); the new watcher reads this as an infrastructure failure and retries it | see below |

vpgu's work (local to Eric's Mac):
- **Worktree:** `~/Developer/monopolyDeal-feedback-work/fix-20261127-080654-vpgu`, branch `fix/report-20261127-080654-vpgu` at `666d267`:
  - `dfb7ffb` Set the turn order on the local New Game screen (web and iOS);
  - `666d267` Add a Move Up / Move Down menu to iOS New Game cards, and test the turn order with it.
- **Preserved:** `backup/report-20261127-080654-vpgu` (`dfb7ffb`, the 11-27 state), and `refs/preserve/report-20261127-080654-vpgu` (`f9cdc25`, a stash commit holding the uncommitted TurnOrderUITests change from 11-27). Don't delete either until vpgu is on `master`.
- **Gate pass:** recorded for tree `9fce92c` on base `f73a375` in `~/Library/Application Support/MonopolyDealFeedback/gate-passes.json`. It won't be reused once `master` moves; that's intended.

## Experimental evidence (replays, no production writes)
Both reports were replayed with a local copy of the inbox and `push: false`. Configs live in `~/Library/Caches/MonopolyDealFeedback-replay` and `…-vpgu-dry` (`config.json`, `run.log`, `replay.log`).

| Run | Result |
|---|---|
| See All, replayed from `132fe35` (the app's commit in the report), as report `20261128-230000-rpl1` | Session fixed it in 21 min (failing test `ebf8b3a`, fix `98c6d07`). The first gate ran past the old 90-min `ios:verify` cap and was wrongly sent back to the session; stopped by hand. After the fix, the test inbox state was **set by hand** to a checks-only retry: the gate passed in about 2 h 50 min. |
| vpgu dry run, real worktree and session | Picked up as a retry, worktree reused, session resumed, fixed in 37 min. The first gate collided with the session's own background `ios:verify` (17 DealKit failures); fixed, restarted once by hand on the new code. The gate passed in about 2 h 40 min. |

- **Measured:** the full `ios:verify` took about 67 to 72 min on the iPhone simulator and about 80 min on iPad, on the 8 GB M1.
- **One UI test fails on both branches and on `master`:** `TurnOrderUITests/testTheHostHoldsABotAndDragsItToTheTop`, on iPhone and iPad. The gate correctly didn't block on it, but it is a real, pre-existing failure (a drag-timing test).
- **Session transcripts:** `~/.claude/projects/-Users-ericcora-Developer-monopolyDeal-feedback-work-fix-…/`.

## What changed in the watcher (see DECISIONS.md, 2026-11-27 and 2026-11-28 entries)
- **Recovery:**
  - failures the session didn't decide (out of time, crash, a watcher error, checks that kept failing) are retried by themselves, in place, up to 3 times, 15 min apart (`MAX_RETRIES`, `RETRY_MINUTES`, `failureKind`, `retryStatus` in `plan.mjs`);
  - a check that runs out of time is retried as checks only, without waking the session (`checksOnly`, `fixSummary` in the status).
- **Work kept:**
  - `placement()` reuses the worktree, re-adds the kept branch, or starts fresh only when nothing is kept;
  - `branchToDelete()` deletes a branch only when `master` has all of it.
- **Time:**
  - sessions have 60 min, plus one 10-min wrap-up when they have commits;
  - the gate gives `ios:verify` 180 min (`iosVerifyMinutes`) and reruns 120 min;
  - long checks run in their own process group (`GROUP_TIMEOUT` perl wrapper), ended whole on a timeout or when the watcher dies;
  - `gateOutcome()` says a timeout is infrastructure, never the fix's fault;
  - `gateReusable()` reuses a pass for the same tree on the same base.
- **Leftovers:** after a session, processes working in its worktree that started after it and have no terminal are stopped (`leftoverPids`, `sessionLeftovers`).
- **Inbox and lock:**
  - explicit fetch and rebase, with a notification after 10 minutes of failures;
  - the lock is held only by a live process whose command line is `watcher.mjs` (`isWatcherCommand`).
- **Replays:** config keys `base` (refused unless `push: false`), `notify`, `gatePasses`.
- **Prompt:** the session runs `quality` and only its own UI tests, avoids gesture-timing tests, and doesn't report while checks still run.

## Interface with AgentRunner
- **Resource lock (the only coupling):**
  - `scripts/ios_verify.mjs` imports AgentRunner's lock module, if installed, from `~/Library/Application Support/AgentRunner/bin/lock.mjs` (override: `AR_LOCK_MODULE`).
  - It takes the resource `heavy` with `tryAcquire('heavy', meta)`, beats every 30 s and releases on exit.
  - It waits up to 90 min, then runs anyway.
  - It skips the lock when `AR_WHERE` is set (inside an AgentRunner job, which already holds `heavy`).
  - Lock files are JSON under `~/Library/Application Support/AgentRunner/locks/` (`AR_LOCK_DIR` overrides). A lock is taken over only when its holder (pid and start time) and process group are gone.
  - Without AgentRunner installed, nothing changes.
- **Effect:** an iOS gate holds `heavy` for about 3 hours. AgentRunner Mac jobs that are heavy (Xcode builds, GPU checks) queue behind it. They give up after their `lock_wait_min` (default 60) as infra_error, then retry on the next request. Any other heavy work this session starts (builds, simulator runs) should also take `heavy` the same way, so the two sessions never load the 8 GB Mac at once.
- **Verification execution:** the watcher runs `npm run quality` and `npm run ios:verify` itself, unsandboxed, as Eric. They don't run through AgentRunner (decided: the fix session is already unsandboxed, and simulators can't run in AgentRunner's sandbox until its simulator user is set up).
- **AgentRunner tasks for this repo:** separately, Monopoly Deal's AgentRunner check list lives in the hub (`EricCora/agentrunner`, branch `manifests`, `EricCora_monopolyDeal.json`): `quality`, `ios-build`, `dealkit`, `ios-test` and `ios-verify` (the last two need AgentRunner's simulator user). They are for agents verifying from anywhere. The watcher doesn't use them.
- **Admission:** not used by the watcher. AgentRunner's `admission.mjs` (battery, memory pressure) could gate `ios:verify` the same way as the lock, if wanted.

## Known issues and outstanding work (now this session's)
1. **Verification time:** about 2.5 hours for the full iOS suite, about 3.5 hours from report to "fixed" for an iOS fix. This is the main problem.
2. **`TurnOrderUITests/testTheHostHoldsABotAndDragsItToTheTop`** fails on `master` on both devices (drag timing).
3. **While a gate holds `heavy`, AgentRunner Mac checks queue,** and may end infra_error after 60 min.
4. **Not demonstrated end to end:** the phone button to Vercel to inbox path (replays injected reports), the live push and deploy, phone status and the build offer and install. An install on 2026-11-27 failed once with Xcode "No Accounts" (signing), then succeeded later the same day.
5. **The gate ignores battery and memory pressure.**
6. **Cleanup when done:**
   - delete `~/Developer/monopolyDeal-feedback-replay` (its two worktrees) and branch `fix/report-20261128-230000-rpl1`;
   - delete `~/Library/Caches/MonopolyDealFeedback-replay` and `…-vpgu-dry`;
   - delete `~/Library/Caches/MonopolyDealBuild/45035282` (858 MB);
   - keep the vpgu items until it ships.
