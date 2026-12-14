# Game Review runtime

Review Match is an opt-in layer on a **finished local game with one human and bots**.
Open it from Results or a compatible Stats & History entry. Simply watching a
replay does not start analysis. Selecting a decision and choosing **See in replay**
pauses immediately before that action. **Try another move** uses Play It Again,
never a second official result. No live table, online, Nearby, shared-hand,
Daily Deal or practice-attempt analysis.

This adapter implements the [engine contract](contract.md). See
[product behavior](product.md), [validation](validation.md) and the
[runtime spec](../specs/2026-12-13-game-review-integration.md).

## Runtime boundaries

- Web: `src/App.tsx` passes a factory only to an opted-in replay. One module
  worker per open review. The worker serializes the evaluator result; no
  main-thread fallback. A failed worker leaves Watch Replay available.
- Native: `GameReviewSession` owns a JavaScriptCore context on a serial queue.
  The app loads only the bundled IIFE in DealStats, never downloaded code.
  Replay JSON is a function argument, not source. The single native callback
  is a read-only interruption flag. The normal native engine still plays
  matches and runs practice.
- The snapshot is local and transient. The shared adapter rejects unmatched,
  incomplete, out-of-range and oversized inputs (1,024 actions, 256 KiB,
  bounded JSON depth and node count). The evaluator reconstructs legal play
  and verifies the terminal winner before emitting any analysis. An indexed
  result includes only its own decision, not the whole catalogue. The result
  allowlist is bounded to 128 KiB and contains no player names, physical
  card IDs, raw commands or alternate states.
- One selection supersedes earlier work. A new web seek terminates an active
  worker; the native clone helper polls for cancellation during simulations.
  Per-request watchdogs withhold unfinished work after 30 seconds. Session
  caches hold up to 64 frames, full and position-only requests distinct. The
  UI also retains visited frames while the review is open. A fresh context
  can restore completed details from validated display-only snapshots so the
  running summary does not silently lose previous comparisons. No review
  writes a game, result, setting, user identifier or analytics event.
- Previews use the same baseline sample and horizon as a full comparison.
  They don't score a choice. A terminal outcome certified solely from visible
  play can have zero simulations. That is different from an estimate withheld
  because of missing data or a timeout.

## Product API

Open one session per opt-in finished solo review. Keep it through scrubbing
and release it on close or match replacement. No provider or game data is
needed in Settings or the live table.

```ts
import { createGameReviewSession, type GameReviewSession, type ReviewResult } from '../../review/runtime'

const session = createGameReviewSession(log, source)
const list = await session.review()
const cached = session.cached(index) // ReviewResult | undefined
const odds = await session.preview(index) // same baseline; skips paired details
const report = await session.review(index) // Promise<ReviewResult>
session.cancel() // optional, keeps cache
session.close()
```

```swift
import DealStats

let session = GameReviewSession(log: log, source: source)
let list = try await session.review()
let cached = session.cached(index: index) // GameReviewResult?
let odds = try await session.preview(index: index) // never cached as full evidence
let report = try await session.review(index: index) // GameReviewResult
session.cancel() // optional, keeps cache
session.close()
```

Swift uses public Sendable, Equatable values named `GameReviewResult`,
`GameReviewDecision`, `GameReviewEstimate`, `GameReviewPosition`,
`GameReviewDetail` and `GameReviewAlternative`. Same fields and optionality
as v1. Both status fields are nested string enums (e.g. `.ready`,
`.supported`). Decision `kind` is String. Percentages and indices are Int.
All result types are Decodable. Decisions identify by `index`.

- Pass the finished `GameReplayLog` / `GameLog` and non-optional matching
  `MatchRecordV1` / `MatchRecord`. No active store access. Require the same
  single-human, local, complete records as Play It Again.
- Request the exact before-action index, including forced and final positions.
  Show only the current index's report. An omitted index asks for the list.
  A new request supersedes the old one (AbortError / CancellationError).
  Ignore cancellation. Other failures return `.unavailable`. Clear any stale
  report immediately on seek and re-check selection on delivery.
- `before` and `detail.after` use information from the same prompt.
  `position.before` at the next index includes newly revealed information.
  A supported `best` is a specific tested alternative, not a global optimum.
  A missing estimate means withheld; a missing award is not proof of a mistake.
- Honor `qualification` (Swift: `GameReviewQualification`) on every report.
  Only `conditional` can return a score. `illustrative` reports raw completed
  model wins and intervals without claiming a calibrated probability.
  `withhold` or an absent tier must not present model odds or a score. Reject
  unknown qualifiers and never upgrade a report from a different tier by
  restoring it from history.
- `wins` is the unsmoothed count for an uncensored simulation, not a real
  win or a smoothed percentage. `summary` accumulates session-local,
  assessment-eligible details only. Do not divide the count of checked rows
  by the total and present that as accuracy.

## Rebuild and verify

Rebuild the JavaScriptCore resource after changes to the evaluator, its
dependencies (rules, deck, bots) or the shared transport. Commit the generated
resource with its sources. The test gate runs the freshness check; stale,
unexpectedly large or network-capable bundles fail. The web worker is built
from the same entry point by Vite.

```sh
npm run build:game-review
npm run build:game-review -- --check
npm run test -- src/test/game-review-runtime.test.ts src/test/game-review-jsc.test.ts src/test/game-review-app.test.tsx
swift test --package-path apps/ios/DealKit --jobs 2 --filter GameReviewRuntimeTests
```

To measure actual queue, JSCore and decoding times on a development Mac, add
`DEAL_REVIEW_BENCHMARK=1` before the Swift command. This is an opt-in benchmark,
not a device performance claim. Run focused work serially in the project's
heavy slot and follow [the release policy](../verification.md) for the final
candidate. Use `GameReviewUITests/testPaymentReviewScrubPracticeAndHistory`
to exercise the full iPhone flow.

The reproducible fixture uses seed 3446 in a two-seat game with a one-set
goal. The human responds to Double Rent on the bot's turn at replay position
27, immediately **before** action 28. In the web app regression, transferring
Utility gives the bot its winning set. The model can prove that by applying
the visible action alone, without inferring anything from who actually won.
In the native flow the saved game used the banked Hotel. Practice takes the
other path and returns to the original. These fixtures verify integration,
not population-level calibration.

## How much work does one position take?

One serial run of the Swift benchmark above on an M1 Mac (December 14,
2026, debug build, bundled JavaScriptCore) measured the following. Each
column is a separate operation, in milliseconds. A detail computes its own
baseline even if a preview already exists. Opening the three catalogs took
12, 27 and 62 ms respectively.

| Rules and seats | Replay position | Worlds | Preview | Detail | Same detail again |
| --- | ---: | ---: | ---: | ---: | ---: |
| Classic 2, one set | 27 | 48 | 39 | 123 | 0.03 |
| Classic 2 | 1 | 24 | 505 | 3,548 | 0.03 |
| Classic 2 | 56 | 24 | 248 | 1,311 | 0.05 |
| No Mercy 5 | 1 | 24 | 1,214 | 8,341 | 0.06 |
| No Mercy 5 | 87 | 24 | 690 | 3,553 | 0.04 |

These are examples, not phone timings, frame rates or a latency guarantee.
An early five-seat position can take several seconds. This is why the UI
prioritizes the selected move, marks pending estimates and never waits for
the whole match before allowing scrubbing or practice.
