# Local-first iOS verification with free overflow

**Status:** Accepted as part of AgentRunner's free overflow spec, December 12.

## Problem and outcome
Independent worktrees run the same checks twice and a busy simulator can block other requests for an hour. Keep the npm commands. Join exact active work, use an available local Mac first and consider free public GitHub macOS capacity when there is a meaningful predicted saving.

## Contracts
- Keep tier selection, the iPhone and iPad models, DealKit, retries, runner self-tests, master comparisons, required tests, telemetry, simulator ownership and exit codes. Existing verify-select, verify-ios, verify-queue, heavy-lock and verify-sim-ownership tests cover these boundaries.
- No game, UI, deployment or watcher behavior change. Background and explicitly deferred work must yield. Without AgentRunner, keep the standalone verifier. Never fall through a broken installed lock to unprotected work.
- No billing, automatic publication, credential forwarding, cache or artifact upload. Use only this already public repository, its exact published code, and a standard GitHub runner. Keep dirty work local. Distinguish hosted evidence from a local run.

## Plan and verification
Characterize lock errors and matching worktree races first. Fix those, then connect the optional installed scheduler. Check receipt identity, device coverage and missing evidence, deferral, retries and cancellations. Run npm run verify including its runner probes, review the selection diff and qualify a real hosted run where authorized.
