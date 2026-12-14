# Game Review engine checkpoint

**Integration alert** The [v1 engine contract](contract.md) is ready on `feature/game-review-engine` from `351e432`. Target the single synchronous `reviewGame(request)` export in `src/gameReview/index.ts`. Integration owns JavaScriptCore and worker wrapping. Presentation and evaluation should read the same contract.

## Short spec and plan

A finished solo replay should support trying another choice without using what happened later to judge the move. Show model-based win estimates and conservative paired ranges. Preserve replay positions, game rules, practice, scores and stats. No UI, remote calls, installed dependencies or device builds in this lane.

1. Validate a matching finished source and identify non-forced prompts without returning raw actions or states.
2. Build compatible synthetic worlds only from public information and the viewer's own hand. Fail closed on unsupported zones. Run existing legal actions and transitions from each actor's limited view.
3. Compare the recorded action and a bounded set of alternatives on shared worlds, check two policy assumptions and include censoring and multiple comparisons in uncertainty.
4. Verify via focused synthetic replay tests, invariance, rule edges and portable runtime checks. Coordinate large verification through root.

Assumptions include uniform unseen allocation without strategic signaling and approximate opponent policies. Real-human calibration, native device performance and UI are separate release gates. Work in progress, no proof claimed yet.

**Root handoff** This sandbox refused the shared worktree Git `index.lock` write on the first commit. Files remain directly readable here. Pending root access, commits on a local copy of the same assigned branch are available in the ignored `.engine-handoff.local/engine.bundle` in this checkout. The bundle starts at the assigned base. The shared ref itself has not moved.
