# Game Review | product lane

Working spec and handoff for `feature/game-review-product` at base `351e432`. Only presentation, tests and this note belong to this lane.

## Goal

After a finished game, let the viewer ask **Review Match** from Results or Stats & History. In a few seconds of reading, they should know which choice to revisit, how uncertain the comparison is and how to play it again. The original win or loss stays official.

## Boundaries

- Confirmed. Review is optional. Leave the live table, Settings, orientation, scoring, persistence and replay format alone. Never pass hidden cards, seeds, raw errors or a game log to a presentation component. No telemetry, server requests or background analysis on entry to a match.
- Confirmed. Use model estimates with intervals and sample counts. Compare the played choice with a supported alternative using information available at the decision. Keep changes after new information separate. Show grades only when supported. Never infer a grade from the size of a swing or the final result.
- Assumption pending the shared contract. Only supported finished local originals with a single human can be reviewed. No Daily, rooms, practice attempts, partial or mismatched recordings. Keep existing Watch Replay paths for older recordings. No provider means no new control.

## Plan and proof

1. Define a small read-only view model. Build matched React and SwiftUI review, progress, cancellation, recovery and unavailable states. Use independent synthetic samples for visual QA only.
2. Add optional Results and History entry points. Connect a reviewed decision to the exact paused replay position and verified Play It Again choice. Keep a compact tappable indicator in **reviewed** replay, responsive to scrubbing and absent in practice.
3. Check focused tests, a completed synthetic match through the real UI, responsive Carbon screens, keyboard and accessible text equivalents. Check gaps, stale selections and withheld results. Include interval and method on demand. Match history and stats must remain unchanged.
4. Coordinate the runtime adapter with integration via the engine contract. Root owns serialized simulator proof, real iPhone landscape evidence, full verification and release. A sample preview cannot prove runtime accuracy or native layout.

## Checkpoint

Read the release addendum and both platforms' Results, History, Replay and Play It Again implementations. The replay index is the zero-based position **before** the action. A turn can have several choices, including a payment on another player's turn. Reuse that index and check eligibility again before practice. The engine contract is pending. No tests run yet.

### Web presentation

React reads a summary projection of the engine's v1 contract. A selected decision opens its comparison, intervals and counts. The bar reads only the current position. The paired estimate uses the recorded action on the original information. An optional next-position estimate is separate. A missing point makes a gap. Additional verdicts require explicit evidence from an evaluator. The v1 contract does not certify accuracy, Brilliant or Blunder.

The [synthetic preview](product-preview.html) lives outside the two production build entries. In a Vite development session open `/docs/game-review/product-preview.html` and try `?theme=harbor&large`, `?contrast` or `?phase=failed`. The sample does not run an evaluator. Six focused web rendering tests, focused ESLint and TypeScript passed. Local Chromium launch and loopback listening were denied by the sandbox. No pixel check yet.

The shared Git index lock is read-only in this lane. Local commits with the assigned branch name use the same worktree and temporary metadata. The base-relative handoff is `/private/tmp/monopoly-review-20261213-product-git/product.bundle`. The shared ref remains at the base unless root advances it.
