# Problem reports, fixed automatically

Spec: `docs/specs/2026-11-12-report-and-autofix.md`.

```mermaid
flowchart LR
  A[Bug button, iOS or web] -->|POST /api/feedback/report| B[Vercel Function api/feedback.js]
  B -->|commits| C[(Private repo EricCora/monopolyDeal-feedback)]
  C -->|git pull every 30 s| D[Mac watcher]
  D -->|claude -p in its own worktree| E[Fix on fix/report-id]
  D -->|npm run verify, push| F[master: Vercel + Render deploy]
  D -->|between reports: full suite on master| D
  D -->|index.json| C
  A -->|GET /status, POST /install| B
  D -->|xcodebuild + devicectl| G[Eric's iPhone]
```

## Pieces
- **Button:** `apps/ios/App/Report/` and `src/ui/report/`. It's off unless switched on in Settings (Developer). Builds made by the watcher have the report key built in, so it's on in them.
- **Inbox:** `api/feedback.source.ts` (bundled to `api/feedback.js` by `npm run build:turn-api`), with the logic in `apps/server/src/feedbackInbox.ts`. Reports live in the private repo, never in Vercel Blob, so they can't use up the turn rooms' limits.
- **Watcher:** `scripts/feedback/watcher.mjs`, with its decisions in `plan.mjs` and its instructions to Claude in `fix-prompt.md`. It does one thing at a time:
  1. An install Eric asked for.
  2. A reply to a question.
  3. The oldest new report.

  Each report gets a worktree in `~/Developer/monopolyDeal-feedback-work/` and a headless `claude -p --permission-mode auto` session. The watcher, not Claude, runs the checks, rebases, and pushes to `master`:
  - **The checks a change needs,** chosen by the watcher's own copy of `npm run verify` (`scripts/verify/run.mjs`; the fix doesn't choose its own checks): `quality`, DealKit for rules, multiplayer and saves, the UI tests that reach the changed code plus a smoke set on iPhone, and the smoke set (plus any changed or iPad-only reached test) on iPad. Each failure is retried once inside the same run (a pass that needed it is recorded as flaky), then compared with `master`'s recorded results, so a test that is already broken can't stop every fix. When the session already ran `npm run verify` on the same commit (and nothing else changed: base, rules, Xcode), that pass is reused. `docs/verification.md` has the tiers and timings.
  - A refusal if the branch commits anything under `.feedback/`.

  A failed check goes back to the same session, at most three times.
- **The whole suite on master, in the background:** when nothing is waiting, the watcher runs `scripts/verify/regression.mjs`, one chunk at a time (DealKit, then six UI tests on one device), on each `master` that changes app code. It runs only on power without memory pressure (AgentRunner's admission rules), never waits for the heavy lock, and steps aside for 10 minutes after any session's `npm run verify`. A test that newly fails twice there (its first try and its in-run retry) becomes a report (`"source": "regression"`) that the watcher fixes like any other, and its fix must pass those tests. Bounded: one open report per test, a test that fails again within 7 days of its report goes to Eric as a question instead, and at most 2 automatic reports a day. Set `"regression": false` in the config to turn it off.
- **Recovery:** a failure the session didn't decide (it ran out of time, crashed, the watcher hit an error, or the checks kept failing) is tried again by itself after 15 minutes, up to three times, in the same worktree and, when Claude still has it, the same session. The phone shows when. Work is never thrown away: a report's worktree is reused, a kept branch is checked out again, and a branch is deleted only when `master` has all of it. Only a `failed` the session itself wrote is final.
- **With AgentRunner on the Mac:** `npm run verify` and `ios:verify` take AgentRunner's heavy-job lock, so they never run alongside a hub check or another agent's iOS run. Interactive checks wait up to an hour, never running without capacity. The watcher asks for the lock without waiting: a busy runner leaves the committed fix queued for a check in five minutes, without charging a retry or rerunning the fix session. New reports and install requests can still be picked up. The background run also never waits for the lock. Without AgentRunner, nothing changes.
- **Replays:** `"base"` and `"push": false` in a config (with its own `inbox`, `inboxRemote` and `worktrees`) replay an old report from the commit it was made on, writing only to that inbox.
  A session has 60 minutes (`fixTimeoutMinutes`), and the prompt tells it to run `npm run verify` once on its committed work, not the full iOS suite. A session that stops without writing `result.json` (out of time, or crashed) but has committed work is resumed once for 10 minutes (`wrapUpMinutes`) to report back. A stop ends the session's whole process group, so its background builds and simulators don't slow the watcher's own checks.
- **Progress:** sessions run with `--output-format stream-json`. While a report is being fixed, its status carries a `phase` (starting, working, checks, ios_checks, merging) and a `step`, one line on the session's latest action. A step names only the action and a file or command, never arguments or output. Each write is a commit to the inbox, so steps are written at most once per 30 seconds (`progressSeconds`).
- **Builds:** the watcher offers the newest commit on `master` that changes app code (`src/`, `apps/ios/`, not tests) as `build`, with `build.log`, the last 60 master commits. It checks after each fix, after each install, and every 5 minutes when idle (`buildCheckMinutes`). The apps find their own commit in that log, so a build installed from Xcode is never offered an older one, and they list what's new from the commits above their own. Watcher installs also stamp `DEAL_BUILD_DATE`.

## One-time setup
1. **Vercel environment variables** (Project, Settings, Environment Variables, Production):
   - `FEEDBACK_REPORT_KEY`: the `reportKey` from the watcher config below.
   - `FEEDBACK_GITHUB_TOKEN`: a fine-grained GitHub token. Limit it to the repository `EricCora/monopolyDeal-feedback`, with permission Contents: Read and write.
   - `FEEDBACK_GITHUB_REPO` is optional and defaults to `EricCora/monopolyDeal-feedback`.

   Redeploy after setting them.
2. **Watcher config** at `~/.config/monopolydeal-feedback/config.json` (mode 600, never committed):
   ```json
   { "deviceId": "<from xcrun devicectl list devices>", "reportKey": "<long random string>" }
   ```
   Optional keys override the defaults at the top of `watcher.mjs`: `repo`, `apiBase`, `pollSeconds`, `push`.
3. **Start it:** `scripts/feedback/install-agent.sh`. The log is in `~/Library/Logs/MonopolyDealFeedback/watcher.log`.
4. **First install:** the app on the phone has no bug button until a watcher build is installed, so the first request can't come from the app. With the phone on the Mac's Wi-Fi, create an install request by hand: add an empty `{}` file named like `2026-11-13T18-00-00-000Z.json` under `control/install-requests/` in the inbox repo, then push. From then on, the app has the key built in and offers Install itself.
5. **Web:** open Settings, turn on Report Button and paste the key. It's stored only in that browser.

## Limits
- The Mac has to be awake and logged in. Reports wait while it's asleep.
- Installs need the phone on the same Wi-Fi as the Mac, or plugged in. The watcher waits up to 6 hours, then marks the install failed.
- The free signing profile lasts about 7 days. Each install renews it.
- **The report key is powerful.** Anyone with it can post a report, and a report starts an unattended Claude session on this Mac that can push to `master` (which deploys). Keep it only in the watcher config, Vercel, your phone's build and your own browser. If it leaks, change it in all of those places. The watcher's checks (`npm run verify`, never committing `.feedback/`) still stand between a report and a push.

## Testing it
- `npx vitest run src/test/feedback-inbox.test.ts src/test/feedback-watcher-plan.test.ts src/test/report-button.test.tsx`
- iOS: the `ReportUITests` UI tests. With `TEST_RUNNER_REPORT_E2E_NOTE="..."` in the environment, the button test sends a real report to the inbox the build points at, set with `DEAL_REPORT_API`.
- Dry run: `node scripts/feedback/watcher.mjs --once --no-push`. It fixes and verifies one report without pushing.
- **A whole replay, without production:** `node scripts/feedback/replay.mjs <name> --report <report folder> --base <commit>` makes a test inbox, submits the report through `scripts/feedback/local-inbox.ts` (the same request handling as the Vercel function), runs this checkout's watcher once with push off, and prints what the phone would show.
