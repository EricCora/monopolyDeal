# Feedback for AgentRunner, from Monopoly Deal's verification work (2026-11-29)

Monopoly Deal owns its verification policy (which checks a change needs), its tests and its deploys. AgentRunner owns hardware, routing, locks and results. This lists what Monopoly Deal reuses from AgentRunner, and general gaps found while making bug fixes verify in minutes instead of hours. Nothing here changed AgentRunner's code.

## What Monopoly Deal reuses
| AgentRunner piece | How Monopoly Deal uses it |
|---|---|
| `lock.mjs`, resource `heavy` | `npm run verify`, `npm run ios:verify` and the background run on master take it around simulators and Swift builds (`scripts/verify/ios.mjs`, `takeHeavyLock`). It's skipped inside an AgentRunner job (`AR_WHERE`) and in child runs of a holder (`MD_HEAVY_HELD`). |
| `admission.mjs`, `blocker({ heavy: true })` | The watcher's background run on master waits while the Mac is on battery or under memory pressure. Fix checks don't wait for it: Eric is waiting for those. |
| Hub check list (`manifests` branch) | Unchanged. Its `ios-verify` task runs the whole suite. A cloud session could run `npm run verify` through a new task once the simulator user exists (gap 3). |

## Gaps (general, not Monopoly Deal specific)
1. **The heavy lock has no queue or priority.** It's first come, first served, and a holder can't see that someone is waiting. A one-hour background suite would make a bug fix wait an hour behind it. Monopoly Deal works around this by running its background suite in chunks of a few minutes and checking for reports between chunks. A general fix would let a waiter register (with a priority) and let a holder check `waiting()` at safe points. Long holders could then yield, and short interactive checks could go first.
2. **No shared "is this result still valid" store.** Monopoly Deal records passes by (tree, base commit, rules version) so a fix session's run counts for the watcher's gate, and master's per-test results so the same master commit is never retested. AgentRunner's results are keyed by commit and task. A tree-keyed result would let any requester reuse a check that ran on identical content (rebased commits, retries).
3. **Simulator tests still run as Eric, outside any sandbox.** This is unchanged from the handoff: `proto/sim-user/setup.sh` needs Eric's password once. Until then the watcher runs `npm run verify` unsandboxed, as it ran `ios:verify` before.
4. **Simulator boot and shutdown are left to each project.** Monopoly Deal now boots exactly one simulator and shuts the others down before UI tests: on 8 GB, the old runner left the iPhone simulator booted through the whole iPad run. A `sim:` resource in AgentRunner could own "one booted simulator at a time" for every project.
5. **The lock records no duration history.** Per-task durations ("ios-verify took 72 min last time") would let a waiter estimate its wait and let the health check spot a slowdown.
