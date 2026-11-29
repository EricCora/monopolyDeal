# Verification sized to the change

**Status:** Accepted (Eric's request of 2026-11-29 sets the goal; routine choices are mine, recorded in DECISIONS.md)

## Problem
A bug report takes hours to become a verified fix. Measured on this Mac (8 GB M1): the full iOS UI suite takes about 66 to 72 minutes on iPhone and 80 to 89 on iPad, and the watcher runs it for every change under `apps/ios/` or `src/engine/`, then reruns failures on the fix and again on `master`. The See All replay needed 21 minutes of work and 2 h 50 min of checks; rearrange-players took about 3.5 hours end to end. Four UI tests that play whole games through the screen take about 80% of each device's time. `npm run quality` takes about 40 s and isn't the problem.

## Outcome
- Eric taps the bug button, describes a problem, and an ordinary fix is verified and offered within about 10 to 30 minutes of pickup, most of it the fix session itself.
- Nobody chooses tests. `npm run verify` reads the change and picks the checks; the watcher, ordinary sessions and agents all use it.
- Risky changes (rules, multiplayer, saves, build settings, anything unrecognised) get broader checks automatically. Unknown never means fewer checks.
- The full suite still runs on every `master` that changes app code, in the background, without delaying a report. A new failure there becomes a report the watcher fixes, and the phone is told.
- Before and after numbers (wall clock, per-test times, what is covered) are in `docs/verification.md`, including replays of both original reports.

## Constraints
- No test deleted, skipped, loosened or given a longer timeout to gain speed (Confirmed: Eric).
- One 8 GB Mac, no new hardware or paid services; one simulator at a time (Confirmed: measured 28% free memory with one).
- Heavy work takes AgentRunner's `heavy` lock; AgentRunner's own files and the other session's worktrees are not touched (Confirmed).
- The watcher's recovery, timeouts, process cleanup and work preservation stay (Confirmed: handoff).
- No production deploys from this work: replays use a local inbox with push off; going live stays Eric's one command (Confirmed).
- The checks that judge a fix come from the watcher's own checkout, not the fix's worktree (Assumed right: a fix shouldn't pick its own judges; advisor).

## Non-goals
- Changing AgentRunner. Gaps go to `docs/agentrunner-feedback.md`.
- Running iOS checks in the cloud or on two simulators at once.
- Moving the web CI off GitHub (it's free and independent).

## Approach
- Tiers: static + unit (always), DealKit Swift tests (when their inputs change), targeted UI tests (from identifiers the changed views define and tests changed in the diff), a short smoke set, and the full suite (risky or unknown changes, and in the background on `master`).
- One build per check, reused: a fixed gate path so builds are incremental, `build-for-testing` then `test-without-building` per device.
- Faster full-game UI tests by resolving each step from one snapshot instead of a dozen queries (same taps, same assertions).
- Results are recorded by tree and by `master` commit, so the same code is never checked twice (session, gate, baseline).

## Verification
- Unit tests for selection, including both real diffs and an unknown path escalating to full.
- A timed full run before and after, per test and per device.
- Both original reports replayed end to end through the watcher with a local inbox, timed from pickup to "fixed".
- A planted regression found by the background run and turned into a report.
- Not coverable here: the phone, Vercel and push to `master` (Eric's step).

## Open questions
- Why the lobby drag test fails (on `master`, both devices): settled by running it with screenshots.
