# Verification: how a change is checked, and what it costs

Measured on Eric's M1 MacBook Pro, 8 GB, Xcode 27 and iOS 27 simulators, 2026-11-29. Spec: `docs/specs/2026-11-29-fast-verify.md`. Decisions: `DECISIONS.md` (2026-11-29).

## In one paragraph
`npm run verify` reads a change and runs what it needs. A web change gets `quality` (about 40 s). An iOS screen change gets `quality`, then the UI tests that reach the changed code plus a five-test smoke set, on iPhone and then iPad. Rules, multiplayer and saves add DealKit. Rule changes add the whole UI suite on iPhone. Build settings, the verification tooling, and anything the rules can't place get everything. Fix sessions, ordinary sessions and the report watcher's gate all use the same command. The gate reuses a session's pass for the same commit. After a fix ships, the watcher runs the whole suite on `master` in the background, a chunk at a time between reports, and files a report if something newly breaks.

## Before (the pipeline as handed over)
<!-- BEFORE -->

## After
<!-- AFTER -->

## The tiers
<!-- TIERS -->

## Replays of the two original reports
<!-- REPLAYS -->

## Planted regressions
<!-- PLANTS -->

## Limits and what isn't measured
<!-- LIMITS -->
