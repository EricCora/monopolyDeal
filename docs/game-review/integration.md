# Game Review integration checkpoint

**Product can target these signatures now.** The adapters expose the engine
contract v1 in the engine lane's `docs/game-review/contract.md`. Runtime code
is in progress. See the [runtime spec](../specs/2026-12-13-game-review-integration.md).

## Product API

Open one session per opt-in finished solo review. Keep it through scrubbing
and release it on close or match replacement. No provider or game data is
needed in Settings or the live table.

```ts
import { createGameReviewSession, type GameReviewSession, type ReviewResult } from '../../review/runtime'

const session = createGameReviewSession(log, source)
const list = await session.review()
const cached = session.cached(index) // ReviewResult | undefined
const report = await session.review(index) // Promise<ReviewResult>
session.cancel() // optional, keeps cache
session.close()
```

```swift
import DealStats

let session = GameReviewSession(log: log, source: source)
let list = try await session.review()
let cached = session.cached(index: index) // GameReviewResult?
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
  Show regret only via a supported `best`. A missing value means withheld.

## Plan and evidence

1. Bound the transport, reject unsafe inputs and test rapid scrubbing.
2. Bundle the shared evaluator for a dedicated web worker and a native
   JavaScriptCore queue. Pass JSON as function data. Test both entry points.
3. Compare a completed deal including the payment at index 27 in the seed
   3446 practice fixture. Measure cold, warm and cached requests.
4. Root owns the full verifier, physical landscape iPhone proof, numerical
   release decision and video. No release evidence is claimed here yet.

The shared Git index rejected its lock in this sandbox. Files remain in the
assigned integration checkout. Local commits on `feature/game-review-integration`
are saved relative to `351e432` in
`/private/tmp/monopoly-review-20261213-integration-git/integration.bundle`.
This bundle is refreshed as work proceeds. The shared ref has not advanced.
