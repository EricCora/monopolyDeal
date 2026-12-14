# Game Review integration checkpoint

The integration branch starts at `351e432`. No product or rules edits.
See the [runtime spec](../specs/2026-12-13-game-review-integration.md).

## Plan

1. Define the replay-only transport, validate the finished result, and test
   indexing and rapid scrubbing independently of the estimator.
2. Load a dedicated web worker and a packaged JavaScriptCore runtime only
   when requested. Pass JSON as a function argument, never as script text.
3. Bind the engine contract when available. Compare a completed deal on both
   paths, including the payment at index 27 in the seed 3446 practice fixture.
4. Hand root the evidence, focused commands and verifier plan for the combined
   release. Root owns heavy builds, physical iPhone checks and video.

## Proposed surface for Product

Use `src/review/runtime` on web and `DealStats` on iOS. A review session
receives a finished `log` and its matching `source` record. Use the same
zero-based before-action index as Play It Again. A seek must never display an
unrelated card's result while waiting. Close the session on exit or match
replacement. Exact method signatures follow the engine contract.

## Current evidence

The worktree was clean on resume. Engine, Product and Evaluation were still
at the shared base. No tests, device run or release gate have run here yet.
