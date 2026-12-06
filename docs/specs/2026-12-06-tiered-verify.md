# Checks matched to the kind of change

**Status:** Accepted (Eric approved the five recommendations of the 2026-12-06 audit)

## Problem
Measured on this Mac, 2026-11-29 to 12-06 (125 result bundles, 24 recorded gates, 98 master commits):
- 85 to 96% of every gate is simulator time. Lint, TypeScript tests, the web build, DealKit and the app build are 1 to 8 min.
- Edits to the verification scripts ran everything on both devices (57 to 75 min). That was 18 of 98 commits.
- Rule changes ran every UI test on iPhone (30 to 45 min). The rules themselves are checked by the TypeScript tests, the fuzzer and the 1,000-game Swift replay.
- Every app change ran on iPad as well as iPhone. iPad found one difference iPhone didn't, and it was in a test (`2628714`).
- A retry started a new device run: 71 rerun bundles, 239 min. Two whole gates (107 min) were redone because of one flaky test.
- Match history and the speed game played the same seeded bot game to a winner.

## Outcome
- Each kind of change gets the checks that can catch its risk, chosen by `npm run verify` as before.
- Estimated 63% less gate time a week (11.2 h to 4.2 h), from a model of the recorded gates (assumption until re-measured).
- Every UI test still runs on both devices for every master commit (background), and in full gates.

## Tiers
| Change | Checks |
|---|---|
| docs, web, scripts | quality |
| the selector (`select`, `changes`, `plan-diff`) | quality and the plan diff (master's last 50 plans, old rules against new) |
| the runner (`run`, `ios`, `regression`, `ios_verify`) | the above, DealKit, a fast test and two planted failures on each device |
| Swift tests, fixtures | quality, DealKit |
| app screens, multiplayer | the tests the change reaches and smoke on iPhone; smoke, changed tests and iPad-only reached tests on iPad |
| rules | DealKit, smoke and the three games to a winner on iPhone, plus reached screens; smoke on iPad |
| app code it can't trace | every test on iPhone; smoke and iPad-only tests on iPad |
| build settings, unknown paths | everything on both |

Every tier retries a failed UI test once inside the same run. A pass that needed the retry counts, and is printed and recorded in `flaky.json`.

## Constraints
- No assertion is dropped. The match-history test's steps move into the speed game test (approved by Eric 2026-12-06). This is an exception to the 2026-11-29 rule of no deleted tests.
- `testLocalGameScreens` keeps playing its 70 moves through the screen (Eric, 2026-12-06).
- An iPad-only regression can now reach master and be found by the background run, up to one pass later (about 10 h overnight, measured 2026-12-06).

## Verification
- Unit tests for the selector, result reading, flake record and runner self-check (`src/test/verify-select.test.ts`, `src/test/verify-ios.test.ts`).
- The plan diff over the last 50 master commits.
- This change through `npm run verify` under its own new rules (runner tier), and the merged test on both devices.
