# December 12 verification evaluation

The largest measured gain came from checking the right screen. The seat-label fix at `5339366` dropped from 43 scheduled cases to three. The new plan includes the iPad accessibility audit the old plan missed. The 30–50% savings target looks plausible for small changes, but the evidence does not support projecting it across the whole workload.

## What ran

| Trial | Result |
|---|---|
| iPad immediately before the seat fix, `9de4b55` | The table accessibility audit failed with “Text clipped”. |
| Same device and test on `5339366` | Passed. The iPhone audit and iPad landscape test passed too. No retries. The landscape screenshot showed the seat label on one line. |
| Historical gate on the same fixed tree | 1,696.7 seconds in the original local record. The candidate ran in 245.7 seconds including a 7.5 second incremental app build. Different cache and simulator conditions make this an observational comparison. |
| Documentation-only change at `c1d91bc` | Checked in 0.3 seconds, then reused in 0.1 seconds. No web build, Vitest suite or simulator. |
| Portable CI steps run locally | Accepted a valid link without installing dependencies, failed on a missing link, passed the 67 focused tests for a Swift-only change. Hosted CI was not run. |

## What the selectors would schedule

Both selectors used each commit's own Swift sources and tests. The reference is `4650bfb`, walking first parents. Counts include scheduled device/test pairs, even tests that would skip on the wrong device. The first 30 rows reproduce the original audit sample.

| Sample | Broad or full, before → after | Device cases, before → after | Modeled simulator time, before → after |
|---|---:|---:|---:|
| All 50 commits | 17 → 12 | 1,327 → 1,125 | 16h 14m → 14h 28m (11% less) |
| Most recent 30 | 13 → 10 | 971 → 838 | 11h 32m → 10h 21m (10% less) |
| 14 commits touching one or two files, including docs | 2 → 0 | 189 → 82 | 2h 21m → 1h 23m (41% less) |

The groups overlap. File count describes the sample and never determines risk. The forecasts use 543 successful, positive-duration, first-attempt case timings from 62 retained result bundles on this Mac between December 7 at 08:00 UTC and December 13 at 03:09 UTC. For each test and device use the median, then add 150 seconds per nonempty device run, the prior audit's setup assumption. There were 88 such runs under each policy. Matched durations covered 1,243 original and 1,068 candidate cases. Cases without a matching timing, including incompatible devices and older test names, contribute no time to either estimate. Without the setup assumption the estimated decline across 50 commits is 14%.

These estimates exclude build time, web checks, queues, retries, early stops and reuse. They are neither a timed run of 50 complete suites nor a measure of time saved by a person. Ten commits qualified for the native preflight and one for the documentation check. The other 39 kept web quality.

| Example | iPhone + iPad before | After | Why |
|---|---:|---:|---|
| Seat name, `5339366` | 37 + 6 | 1 + 2 | Both table audits and the iPad landscape check |
| Landscape chooser, `6750212` | 32 + 20 | 30 + 8 | Local test functions stay within their owning case |
| One-tap play, `6f038e5` | 47 + 23 | 36 + 8 | Shared view callers and a newly introduced private test helper |
| Rent badge, `3d1aa00` | 36 + 6 | 24 + 6 | Keeps rules, DealKit, replay, game playthroughs and affected screens |
| Compact lobby, `a311b90` | 11 + 6 | 11 + 6 | Conditional controls changed. The narrower native preflight applies, and the same screen coverage remains. |
| Theme, `4650bfb` | 50 + 6 | 50 + 8 | Broad shared changes keep full iPhone coverage and gain explicit iPad home checks |

## Failure evidence

Of the 25 recorded local gates in the audit interval, 18 failed. All 24 failure observations remain selected, 23 automatically and one through the original explicit request against an unchanged tree. Eleven observations identify web quality as a whole, one identifies the app build and 12 identify Swift or UI cases. Selection proves that a check would run. It cannot establish that a particular failure would recur.

Across the older records as well, two December 5 lobby-drag failures fall outside both the reference and candidate plans. The changes concerned verification tooling and an engine clock. The full background suite retains the drag case. The six oldest failed entries have no stored reason. The reporting command surfaces them as unknown. The following isolated probes used the actual recorded trees to investigate those gaps.

- The two Saved Games changes (`9cc1163`, `8f00b0f`) each failed two screen tests. The two TypeScript hand-limit changes (`2096a13`, `dee20b1`) failed recorded-game conformance. All seven focused web tests passed on the clean base.
- Removing slot restoration (`c661f60`) failed the Swift store test. Removing the refresh after restoration (`942b2f9`) selected the correct iPhone test, which failed on the Undo assertion. Restoring the original code made that same iPhone test pass in 83.3 seconds including setup.
- An additional Swift hand-limit mutation caused the conformance process to trap on an out-of-range index. On `d0f6640` it indexed the legal options. On `4650bfb` it indexed the recorded picks. The clean historical store and conformance tests passed. Count the crash as a diagnostic limitation, not a successful assertion.

## Reproduction

Run from the candidate checkout. The first command exports both selections. The second depends on the local rolling record and the corresponding Git objects. It excludes the experiments above by timestamp.

```sh
node scripts/verify/plan-diff.mjs --base 4650bfb --count 50 --json /tmp/monopoly-plans.json
npm run verify:stats -- --since 2026-12-07T08:00:00Z --until 2026-12-13T03:09:36Z --replay
```

Use the [verification guide](verification.md) for day-to-day checks. The selector is deliberately conservative about shared state and build settings. Test real screens, pin the case that originally failed and review the next background sweep before drawing conclusions about future misses.
