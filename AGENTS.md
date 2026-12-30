# Monopoly Deal

Web and iOS share rules, a matching UI and cross-play for local games, bots, live rooms and turn-by-turn rooms. Keep both platforms in sync unless the task says otherwise. Use free hosting within the limits recorded in `DECISIONS.md`.

## Before editing

- Read [parallel work](docs/PARALLEL_WORK.md). Use a separate branch and worktree in `~/.worktrees/monopolyDeal/`, not beside `~/Developer/monopolyDeal`, and remove it when you finish. Run `npm ci` for dependencies and `npm run dev` for the web app.
- Read the affected modules and nearby tests. For nontrivial work, write a short spec and plan. State assumptions. [Current docs](docs/README.md) distinguish working guidance from historical reports.
- For a bug, **commit a failing regression test first**, then fix the code without editing that test. Never weaken, skip or delete tests to get a pass.

## Verification

Follow [the verification guide](docs/verification.md). While editing, run focused tests that prove the change. Inspect real screens for UI changes, including the affected device and orientation.

**Run `npm run verify` once on the committed change**. Preview with `npm run verify -- --plan`. For a known simulator regression, include the exact case and device with `--also` in that same command. Explain broad or full selections using the printed reason. The verifier owns test selection, replay, shared results, locking and routing. Avoid repeating its steps as separate suites or AgentRunner jobs. Feedback fixes hand the commit to the watcher for this gate.

Report what ran, failures, assumptions and uncovered risks. A preview, a focused run or a no-change result alone cannot verify a patch. After an authorized deployment of changed turn storage, run `npm run verify:turn-live`.

## Contracts

- Rules live in `src/engine/game.ts` and `types.ts`, with metadata in `src/cards/catalog.ts`. Mirror them in `apps/ios/DealKit/Sources/DealEngine`. Keep pure logic in engine and stats modules, separate from `src/App.tsx`.
- Preserve draw → action → finished, the play limit (default 3, `illegal_play_limit`), one pending interaction, and discarding down to seven. A win needs complete sets under the active rules. Wild-only sets never count. Partial piles of one color rejoin between resolutions.
- Preserve instance IDs and base definitions. Mask opponents' hands. Only finished replay logs reveal them. Only a local viewer win earns credit in `src/stats/` and DealStats. Keep version 1 saves readable in `src/persistence/storage.ts` or migrate explicitly.
- Room rules live in `apps/server/src/gameService.ts`. Only add fields to `packages/shared/multiplayer.ts`. Read [protocol compatibility](packages/shared/PROTOCOL_COMPATIBILITY.md).
- New actions or pending effects need types, legal generation, application and engine tests for allowed, rejected, error-code, state, turn and win behavior. For rule or bot changes regenerate `npm run traces:record`. Rebuild `npm run build:turn-api` after server, engine, bot or shared changes.

## Change and handoff

Follow the [refactor protocol](docs/REFRACTOR_SAFETY_PLAYBOOK.md) for structural changes. Map contracts and add missing characterization tests first. Keep batches small. Prefer unit tests and focused boundary tests. Cover card layouts and multiplayer prompts with targeted UI tests and document manual paths. Track gaps and block changes that silently reduce confidence.

Update affected guides, user-visible behavior docs and active trackers. Record decisions and reasons in `DECISIONS.md`. **Push, merge or deploy only when asked.** A push to `master` goes live.
