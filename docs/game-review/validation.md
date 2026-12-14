# Game Review validation

**What the numbers mean.** Review estimates a player's chance of winning under specified choices, continuation policies and an assumed distribution of unseen cards. A better score on held-out synthetic games is not proof of human calibration, especially at other skill levels. This benchmark works entirely offline on synthetic game data.

The independent reference study below is deliberately *not* the production algorithm. The separate release study uses the actual reviewer. The exact games and stress checks test properties that a good average loss cannot guarantee.

## Evaluation design, fixed before scoring

All review calls happen after a match. At replay index i, forecast normal play from the prompt, then force the recorded choice or a candidate using that same information. Compare candidate minus recorded, in percentage points. At i + 1 new observations can change the forecast. That change is never charged to the decision. A known terminal result is factual. Withholding a number differs from reporting zero.

| Method | What it does | Implication for review |
| --- | --- | --- |
| Independent exact games | Enumerate legal information-contingent policies and chance events. | Gives known values, including cases where choosing separately in each hidden world gives the wrong ranking. Only small games fit. |
| [Cowling, Powley and Whitehouse, ISMCTS](https://eprints.whiterose.ac.uk/id/eprint/75048/1/CowlingPowleyWhitehouse2012.pdf#page=10), §§IV–V | Sample possible worlds and share tree statistics at information sets. Selection accounts for availability. Single-observer trees can still reveal hidden moves. [Multiple observers](https://eprints.whiterose.ac.uk/id/eprint/75048/1/CowlingPowleyWhitehouse2012.pdf#page=11) track moves as each actor observes them. | A search method for choosing moves. Visit shares are not calibrated win probabilities. Independent perfect-information solves can fuse incompatible strategies. Search must respect every acting seat's observations. |
| [Brown et al., ReBeL](https://arxiv.org/pdf/2007.13544), §§3–6 | Train values and policies on public belief states and use subgame search. Public observations and behavior policies affect beliefs about private histories. | Its equilibrium result is for two-player zero-sum games. It gives no guarantee here for 3 to 5 seats, guessed policies or human calibration. No training infrastructure is assumed. |
| Fixed-policy rollouts | Sample hidden allocations from the visible position, use the acting player's information each step, and share sampled worlds across choices. | Cheap to audit. Uniform allocation ignores signals and some earlier constraints. Model disagreement, truncation and sampling error all matter. The existing Hard bot sees its input state and uses a heuristic leaf score. Never treat that score as odds. |

### Reference study design

- Use one non-forced main choice per synthetic deal on or after the viewer's third turn. Rotate the viewer. Report missing prompts, errors, short games and unfinished trials. Use default rules, separate Classic and No Mercy, 2, 3, 4 and 5 seats. No training, random stream or deal reuse across development and holdout sets.
- Attempt 24 development and 64 holdout deals per cell. The viewer follows the existing easy bot. Opponents sometimes follow a separate table-first policy. Fit one public-board strength coefficient on development deals only. Compare with equal seats, reserving the same development-estimated probability of no winner by the horizon for both. Score at 160 further commands and follow up through 640.
- On the first 16 holdout deals per cell, also compare two continuation models on six shared worlds at 160 commands. Shrink their pooled counts toward eight observations from the naive forecast. Report raw censoring and sensitivity before shrinkage. This deliberately small run is for characterization. It cannot substantiate a player-facing label.
- Score one categorical outcome per deal, one class per seat plus unfinished. Use summed Brier loss and natural-log loss, viewer reliability in five fixed bins and paired uncertainty across independent deals. Do not score the dependent seats or repeated worlds as extra games. Report sample size per cell and any withholdings.

### Proposed release criteria

These thresholds are validation proposals, not claims of an accepted product standard. Apply them to the final method at its shipped budget on each platform.

| Risk | Pass condition |
| --- | --- |
| Leakage or strategy fusion | Zero estimate, bound, sample-count, ranking or label changes on at least 100 valid hidden-hand, future-order and suffix perturbations per cell, with fixed work. Zero disagreements when the same acting observation and random input recur. Require a visible-information positive control and exact toy values. |
| Censoring | No discarded errors. Count every unresolved simulation, report worst-case bounds, aim for ≤5% per cell and arm. Withhold comparative labels above 10% in either arm or on any invalid path. Check a longer horizon. |
| Opponents and labels | At least two plausible opponent models. Withhold on a reversal or >15 percentage points of model disagreement. Require ≥24 independent paired worlds per model and a simultaneous 95% lower bound above +5 points under each model. Require ≤5% false positives in repeated null trials and report power and abstentions. |
| Calibration | ≥200 independent scored test deals per variant and seat count, each with a held-out policy. Both loss differences vs naive must have upper bounds below zero per cell after correcting for multiple tests. Viewer weighted mean absolute bin gap ≤5 points, no gap >10 points in any bin with ≥30 observations. Report sparse bins and require ≥90% coverage of eligible cases. |
| Latency | Measure ≥100 requests per platform and cell, warm and cold separately. Target cached scrubs p95 ≤50 ms, uncached position p95 ≤500 ms, detail p95 ≤2 s and p99 ≤5 s, no stale response after a scrub. For 24 worlds × 2 policies × 4 branches, budget at least 96 continuations/s plus replay and transport time. Measure actual wall time too. |
| Portability | Exact match of integer results, bounds, labels, selected index and counts for identical inputs on web and native. A CLI run cannot prove the worker, device, landscape layout or Results → Review → Practice route. |

## Reproduction

Run in a local checkout with Node 22 and installed lockfile dependencies. No account, credentials, external service or saved matches are needed. The longer commands are single-process CPU work. On a shared Mac, wrap each in the project's AgentRunner heavy lock, one at a time. Commands output only aggregate statistics. Do not publish raw fixtures or replay logs.

```sh
npm ci
npm run test -- scripts/game-review
node --import tsx/esm scripts/game-review/evaluate.ts --exact
node --import tsx/esm scripts/game-review/evaluate.ts --smoke
node --import tsx/esm scripts/game-review/evaluate.ts --benchmark
node --import tsx/esm scripts/game-review/evaluate.ts --allocation
node --import tsx/esm scripts/game-review/evaluate.ts --pilot
node --import tsx/esm scripts/game-review/evaluate.ts --privacy
node --import tsx/esm scripts/game-review/evaluate.ts --tactics
node --import tsx/esm scripts/game-review/evaluate.ts --sensitivity
node --import tsx/esm scripts/game-review/evaluate.ts --matches
node --import tsx/esm scripts/game-review/evaluate.ts --release
```

The small smoke and pilot runs exercise the reference and shipping paths respectively; never present their scores as validation. For each evaluation grid, fixture identifiers come from disjoint integer ranges. Release recordings scramble consecutive indices using a keyed permutation before the engine's linear deal shuffler. Decisions use separate pseudorandom streams. Wall times are measured with a monotonic clock and will vary. Invalid input and simulation exceptions fail the experiment rather than becoming losses or silent retries.

## Independent reference results

Initial characterization on the M1 Mac, Node 22.23.4, base rules 351e432. One usable sample per deal. Of 192 development and 512 holdout attempts, 9 and 12 respectively ended before the designated prompt. No remaining cases lacked a prompt. The development fit picked a coefficient of 0.5 on (completed sets + cards in property lanes / 4). The longer horizon resolved **all 56 of 500 games** that were still open after the shorter horizon. Counting them as losses would have penalized some configurations disproportionately.

| Variant, seats | Development | Holdout | Open at 160 | Open at 640 | Subset games | Unfinished rollouts A / B | Model gap | Equal-seat Brier | Simulation Brier |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Classic 2 | 24 | 64 | 0 | 0 | 16 | 0 / 0 | 10.4 pp | .501 | .545 |
| Classic 3 | 24 | 64 | 0 | 0 | 16 | 5 / 7 | 13.5 pp | .671 | .581 |
| Classic 4 | 24 | 62 | 6 | 0 | 15 | 6 / 11 | 10.0 pp | .794 | .655 |
| Classic 5 | 22 | 60 | 15 | 0 | 16 | 12 / 11 | 2.1 pp | .844 | .583 |
| No Mercy 2 | 24 | 64 | 3 | 0 | 16 | 0 / 0 | 18.8 pp | .559 | .575 |
| No Mercy 3 | 23 | 64 | 7 | 0 | 16 | 6 / 4 | 16.7 pp | .705 | .626 |
| No Mercy 4 | 22 | 64 | 8 | 0 | 16 | 10 / 15 | 18.8 pp | .779 | .701 |
| No Mercy 5 | 20 | 58 | 17 | 0 | 14 | 19 / 17 | 6.0 pp | .822 | .886 |

Both Brier columns use the subset and *sum* squared errors over every winner class plus “unfinished”; lower is better. Each subset prompt used six shared allocations. A uses Easy, B sometimes uses a second-ranked opponent action instead. The recorded opponent sometimes plays table-first instead of either policy. Neither search nor the reviewer sees the actual future order. The independent reference sampler uses visible inventory alone and deliberately does not reconstruct constraints from past play.

- At 160 commands, the board model on all 500 holdout games reduced categorical Brier from .7073 to .6526 and mean log loss from 1.3477 to 1.2348. At 640, .6770 → .6176 and 1.2091 → 1.1035. However viewer calibration error increased at both horizons (.0608 → .0936 and .0832 → .1128). Predictive skill and calibration are **not** interchangeable.
- On 125 holdout subset games, shrunk simulation vs equal seats: categorical Brier .6401 vs .7071, paired difference −.0670 (95% interval −.1190 to −.0153); log loss 1.1827 vs 1.3413, difference −.1586 (−.2498 to −.0693). Viewer calibration error .0529 vs .0910. It did **not** beat equal seats in every cell. Intervals are descriptive percentile bootstraps with 4,096 resamples of whole paired deals within cells.
- Across 1,500 continuations, 123 were unresolved at 160 commands. The mean absolute model gap in viewer probability was 12.1 points; 69/125 prompts exceeded 15 points. With six worlds, one different result already means 16.7 points. This is a stress signal, not a precise behavioral effect. The reference ran 46.5 continuations/s, with median/p95 prompt wall time 256/425 ms. It is not the shipping path's latency.

## Release experiment design

Freeze before examining the release split. Use the actual local review entry point on complete, independently generated replay logs, default rules, one human and Easy seats. Each of eight cells attempts 256 previously unseen deals. At the first non-forced human main prompt after two rounds, record the Easy choice. All seats then use a held-out symmetric continuation: one third of non-forced decisions prefer a table-first action and the rest follow Easy. This is a behavior-shift test, not a clone of the reviewer's policies. Track games with no eligible prompt, unfinished continuations through 640 further commands, rejected recordings, withheld estimates and unresolved worlds separately. The first 16 attempts per cell also exercise detailed alternatives; this subset only characterizes the cost and grading behavior.

**Primary endpoints:** point forecast for the viewer at that prompt, in the fast odds-only mode. Compare binary Brier and log loss to 1 / seat count on exactly the same scored cases. Also show the fixed public-board reference (no unfinished class on completed logs). Do not clip, replace or recalibrate any displayed forecast at scoring time. Report coverage, five equal-width reliability bins with Wilson intervals and expected calibration error (weighted absolute gap). Bootstraps resample independent paired deals, not individual moves or simulation worlds. Pooled intervals are descriptive 95% percentile intervals. Within each primary cell use 32,768 bootstrap draws and Bonferroni-adjusted tails over 8 × 2 comparisons. Secondary board comparisons are exploratory. All conditional intervals describe this synthetic test distribution, not guaranteed user outcomes.

**Controls:** change hidden cards, future ordering, subsequent choices and resulting winners while preserving the visible opening decision. On 100 pairs per cell compare the complete masked input, choices and every sampled world at fixed work. Separately check both policy actions at the same actor observation, a changed visible-hand positive control, and end-to-end numeric and label equality on one pair per cell. The tactical stress study constructs matching recordings that either make an immediate winning placement or pass instead; it is not representative of decision frequencies. Neither comparison is allowed to change the odds before taking the action.

**Small exact games:** one choice wins in three out of four chance outcomes; its rival requires guessing a hidden fair bit. A legal policy wins the guess 50%, not the 100% an omniscient solver would assign by choosing differently in each world. A subsequent reveal can make the posterior 100% without changing the 25-point ex-ante disadvantage of guessing. Two incomplete pairs in the five-pair censoring example permit a true sample difference anywhere from −20 to +20 points, even before sampling error. The exact sign checks integrate the multinomial law over all possible counts of wins gained, wins lost and ties, with both policies sharing outcomes. They **do not** double n or estimate real-world error rates.


### Forecast disclosure rule, fixed before unblinding

Apply the calibration criteria above per cell, **not** to the pooled score. Release decisions must also pass the separate leakage, numerical, comparative-label and client checks. No tier establishes human calibration.

- **Conditional**: both simultaneous upper bounds vs equal seats below zero, ECE ≤5 percentage points, every bin with ≥30 observations within 10 points, ≥200 scored and ≥90% coverage. Report the model and uncertainty.
- **Illustrative**: one or more of those loss or calibration hurdles missed without a serious failure. Describe simulation outcomes as such, not calibrated chances for the person or precise player ratings.
- **Withhold**: fewer than 200 scored, under 90% coverage, ECE above 10 points, any populated bin off by more than 20 points, or a simultaneous *lower* loss bound above zero on either metric. Suppress authoritative odds and aggregate accuracy. Public proofs and paired comparisons require separate evidence; a failed integrity check overrides all tiers. A zero likelihood is a fatal scoring failure, not clipped or omitted.

These rules apply to the tested configuration. A new method cannot inherit a prior result without verification. Pilot output is deliberately ungraded.

## Independent integrity checks on the release candidate

The forecasting study was frozen at `fe65a56` and run against review candidate `1bb8c2a` using Node 22.23.4 on Apple M1. A single low-priority process ran at a time, with a separate lease for each cell. Primary scores use the actual `reviewGame` entry point with `maxAlternatives: 0`; calls for detail use the default settings. Eligible cases are not tuned or re-dealt.

The follow-up controls use `246340e` against `35e0d5c`. The latter tightens award eligibility, distinguishes multi-pile choices and adds disclosure metadata. It does not change the pre-decision forecast algorithm, budgets, deals or primary scoring rules. The primary experiment measures fixed-work forecasts, not how often the UI decorates a choice.

### Unseen allocations

The pilot identified substantial catalog-position bias. Reusing the same 24 permutation streams at every opening gave an opponent at least one Wild in **56.11%** of Classic samples against a conditional hypergeometric expectation of **42.91%**. No Mercy: **54.34%** observed vs **40.01%** expected. Different visible hands had too much in common; this was not a precise statement about any individual hand.

The fixed sampler separates its streams by visible position, not by the true hidden cards. For 500 synthetic seven-card openings per variant × 24 worlds, the first opponent’s five cards now include a Wild in **42.01% / 40.64%** of Classic / No Mercy worlds, against the same **42.91% / 40.01%** expectations. Across every tested category the largest absolute mean error is **0.98 / 0.65 percentage points**. This aggregate check does not establish a perfect posterior over all legal histories. Recycled discards also get fresh forecast randomness, shared across decisions, rather than replaying a deterministic future that a player could not know.

### Decisions, sensitivity and power

The shipping comparison uses fixed paired bets on bounded outcome differences (or a direct binomial interval with one known outcome), not the independent reference's Hoeffding proposal. A single unresolved sample in either policy prevents a definite label for that comparison. With two ordinary simulated branches, the following table integrates every possible gain/loss/tie count. These are exact probabilities for **one** alternative, budgeting for two candidates, two policies and both tails. Both policies give identical outcomes in this particular power calculation. Different policies can reduce support.

| Independent worlds | Worst false direction under four tested nulls | Power at +10 pp | Power at +30 pp | Power at +60 pp | Lowest interval coverage in eight scenarios |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 24 | 0.054% | 0.28% | 6.22% | 58.48% | 99.95% |
| 48 | 0.028% | 0.44% | 25.76% | 98.51% | 99.97% |

The four nulls use equal gain/loss probabilities of 0, .05, .25 and .50. The three power columns use (gain, loss) of (.25, .15), (.40, .10) and (.65, .05), respectively. The eighth case is a sure gain. These are simulated-decision **direction** tests, not probabilities of a Blunder or Brilliant award. A small true advantage will often go undetected: **uncertain does not mean equal**.

The shipped direction rule differs from the conservative proposal above: it requires a simultaneous lower bound strictly above zero in both policies, not a fixed +5-point margin or agreement to within 15 points. It can support an improvement's *direction* even when its *size* is unstable. Example from `policy.test.ts`: 24 paired worlds, no wins on the recorded option, 24 alternative wins under Standard and 12 under Pressure. The smoothed deltas are +96 and +48 points; the interval shown spans **+7 to +100**, not just the range for Standard. At replay index zero, the stronger match-wide Pressure lower bound is −11, so the large displayed difference alone does not earn a Blunder. If the two policies demonstrate opposite directions, there is no supported improvement.

For awards, the per-decision allocation is proportional to `64 / ((64+i)(65+i))`. The weights telescope to 1 over all nonnegative replay indices, so choosing a dramatic moment from a match does not silently buy another 5% false-alarm budget. Awards require a robust 10-point margin after this additional correction. The stricter award and aggregate-score filter also rejects any disagreement over 15 points between the two displayed policy deltas or fewer than 24 worlds per simulated branch. A public immediate result needs no samples. A Brilliant additionally requires all legal options covered, no payment shortcut and a different choice from Standard. This protection concerns Monte Carlo noise under the model, not model misspecification.

### Selected tactical positive control

A short, deliberately selected Classic three-player, one-set example gives the probability calculation an independent check. The viewer holds three Railroads on the table, chooses one of exactly two legal $6 rent targets and has no counter in hand. Seat 3 holds the fourth Railroad and only $5 of total assets. If Seat 3 cannot counter, payment transfers the Railroad and ends the game immediately. With five unknown cards in that hand, three counters among 81 unseen cards and no further constraints, the chance of holding none under the uniform model is

```text
C(78,5) / C(81,5) = 0.8239568683
```

This is a lower bound for winning on that line, not the exact probability of eventually winning after a counter. The ordinary game reducer independently confirmed a single response and compulsory, winning payment on all 40 of the 48 sampled worlds without a counter. The other eight worlds held one or more counters. The reviewer's 40/48 wins vs 9/48 on the alternative are consistent with that explanation. This example was found by searching for a striking move and **does not** estimate how frequently such a move occurs, or improve the calibration score.

## What passed and what did not

**Classic two-player at the tested default settings is the only conditional tier.** The other seven configurations are illustrative; none hit the withhold thresholds. No collapse across cells, retuned calibration curve or retry of borderline cells. Custom rules and Hard were not tested on this grid and cannot inherit a better tier. The table qualifies model presentation on these tests, not a claim that a person's ability or every phase of a game has been calibrated.

- Out of 2,048 attempts, **53 games ended before the designated decision**. All other 1,995 qualified and were scored: 1,992 sampled forecasts and three exact immediate outcomes for the Standard choice. No uncompleted recorded outcomes, rejected logs or censored primary worlds. On the 1,992 simulated forecasts alone, Brier was .1760 vs .2132 for equal seats, and log loss .5302 vs .6165.
- Across the scored games, the model beat both reference predictors on both pooled losses. Against the public board: Brier Δ −.0161 (95% paired interval −.0234 to −.0089), log Δ −.0368 (−.0564 to −.0167). A constant equal-seat forecast still had **lower pooled calibration error** (2.13 points vs the review's 3.87). It cannot distinguish strong from weak positions in the same seat count. Calibration and predictive skill are different.
- Classic three-player and No Mercy four-player met calibration targets but did not establish either loss gain after correction. Classic five-player beat both losses but missed the populated-bin tolerance by 1.36 points. In Classic four-player, the 20–40% bin averaged 29.2% yet won 47.9% over 48 games. In No Mercy two-player the public-board predictor had lower losses than review. Other failed criteria appear in the tables below.
- **Do not generalize pre-decision results to post-move calibration.** All 125 detailed baselines matched the preview, but the smaller recorded-action sample had binary Brier .1974 vs .2124 for equal seats (Δ −.0150; 95% interval −.0489 to +.0207), log loss .6199 vs .6142 (Δ +.0057; −.1021 to +.1267), ECE 6.30 points. Neither loss gain was established. Of 250 early-turn alternatives, 231 were uncertain and 19 sensitive; none merited a definite direction or award. Paired comparisons ask a different question from absolute prediction and should never be promoted to counterfactual ground truth.
- Median and p95 Node odds latency were 177/317 ms; details 1,061/2,018 ms. The latter misses the proposed p95 target. The detail subset is too small to establish per-cell tails or separate warm/cold performance. Pointwise forecast intervals averaged **32.3 points wide** before model uncertainty. This argues for surfacing ranges, raw counts and abstentions rather than fine-grained ratings.

## Held-out results on the actual review path

All 2,048 attempts use the same frozen policy. “Equal” predicts 1 / seat count. “Board” is the independent public-table baseline. Each loss is the binary viewer-win loss; **lower is better**. Δ and intervals are review minus equal, negative favors review. The pooled row is descriptive only, never the disclosure rule.

| Cell | Eligible | Scored | Coverage | ECE (pp) | Max gap¹ (pp) | Tier |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Classic 2 | 255 | 255 | 100.0% | 4.60 | 8.25 | conditional |
| Classic 3 | 255 | 255 | 100.0% | 4.76 | 8.22 | illustrative |
| Classic 4 | 251 | 251 | 100.0% | 9.96 | 18.75 | illustrative |
| Classic 5 | 235 | 235 | 100.0% | 3.19 | 11.36 | illustrative |
| No Mercy 2 | 256 | 256 | 100.0% | 7.49 | 8.02 | illustrative |
| No Mercy 3 | 256 | 256 | 100.0% | 7.55 | 11.45 | illustrative |
| No Mercy 4 | 252 | 252 | 100.0% | 4.04 | 3.46 | illustrative |
| No Mercy 5 | 235 | 235 | 100.0% | 5.47 | 5.26 | illustrative |
| Pooled | 1995 | 1995 | 100.0% | 3.87 | 7.66 | — |

¹ Maximum absolute predicted minus observed gap for a bin with at least 30 deals. ECE includes sparse bins too.

| Cell | Brier: review / equal / board | Δ Brier (interval) | Log: review / equal / board | Δ log (interval) |
| --- | ---: | ---: | ---: | ---: |
| Classic 2 | 0.1982 / 0.2500 / 0.2182 | -0.0518 (-0.0884, -0.0128) | 0.5828 / 0.6931 / 0.6240 | -0.1103 (-0.2030, -0.0061) |
| Classic 3 | 0.2046 / 0.2379 / 0.2114 | -0.0333 (-0.0703, +0.0056) | 0.6001 / 0.6691 / 0.6103 | -0.0690 (-0.1642, +0.0342) |
| Classic 4 | 0.1772 / 0.2239 / 0.2116 | -0.0466 (-0.0827, -0.0109) | 0.5532 / 0.6422 / 0.6191 | -0.0890 (-0.1993, +0.0401) |
| Classic 5 | 0.1042 / 0.1600 / 0.1358 | -0.0558 (-0.0886, -0.0265) | 0.3298 / 0.5004 / 0.4262 | -0.1706 (-0.2511, -0.0917) |
| No Mercy 2 | 0.2389 / 0.2500 / 0.2332 | -0.0111 (-0.0406, +0.0201) | 0.6728 / 0.6931 / 0.6580 | -0.0203 (-0.0868, +0.0508) |
| No Mercy 3 | 0.2016 / 0.2205 / 0.2017 | -0.0189 (-0.0547, +0.0176) | 0.5991 / 0.6329 / 0.5911 | -0.0338 (-0.1237, +0.0615) |
| No Mercy 4 | 0.1337 / 0.1617 / 0.1476 | -0.0280 (-0.0604, +0.0042) | 0.4197 / 0.5057 / 0.4654 | -0.0860 (-0.1685, +0.0016) |
| No Mercy 5 | 0.1381 / 0.2009 / 0.1685 | -0.0627 (-0.1094, -0.0158) | 0.4540 / 0.5948 / 0.5200 | -0.1408 (-0.2731, +0.0020) |
| Pooled | 0.1757 / 0.2138 / 0.1918 | -0.0381 (-0.0466, -0.0296) | 0.5294 / 0.6180 / 0.5662 | -0.0886 (-0.1116, -0.0638) |

#### Reliability by displayed forecast

Each bin lists **n: mean forecast → observed win percentage [95% Wilson interval on observed wins]**. Bins include their lower edge. An empty bin is not zero. Wilson intervals are descriptive and not simultaneous; high-probability bins often have very few games.

| Cell | 0–<20 | 20–<40 | 40–<60 | 60–<80 | 80–100 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Classic 2 | 41: 11.0→9.8 [3.9, 22.5] | 57: 30.4→38.6 [27.1, 51.6] | 65: 49.6→53.8 [41.9, 65.4] | 52: 70.8→67.3 [53.8, 78.5] | 40: 89.8→85.0 [70.9, 92.9] |
| Classic 3 | 88: 11.1→19.3 [12.4, 28.8] | 76: 29.0→32.9 [23.4, 44.1] | 53: 50.8→50.9 [37.9, 63.9] | 22: 69.6→68.2 [47.3, 83.6] | 16: 90.8→81.2 [57.0, 93.4] |
| Classic 4 | 151: 8.1→15.2 [10.4, 21.8] | 48: 29.2→47.9 [34.5, 61.7] | 28: 47.7→60.7 [42.4, 76.4] | 18: 68.0→72.2 [49.1, 87.5] | 6: 96.2→83.3 [43.6, 97.0] |
| Classic 5 | 163: 7.6→6.7 [3.8, 11.7] | 45: 28.6→40.0 [27.0, 54.5] | 13: 47.7→46.2 [23.2, 70.9] | 8: 70.2→75.0 [40.9, 92.9] | 6: 93.3→100.0 [61.0, 100.0] |
| No Mercy 2 | 14: 15.4→28.6 [11.7, 54.6] | 76: 29.6→36.8 [26.9, 48.1] | 105: 49.9→41.9 [32.9, 51.5] | 53: 67.5→62.3 [48.8, 74.1] | 8: 83.5→75.0 [40.9, 92.9] |
| No Mercy 3 | 89: 12.1→23.6 [16.0, 33.4] | 93: 28.4→25.8 [18.0, 35.5] | 37: 48.6→40.5 [26.3, 56.5] | 25: 68.4→56.0 [37.1, 73.3] | 12: 88.7→83.3 [55.2, 95.3] |
| No Mercy 4 | 137: 8.6→5.1 [2.5, 10.2] | 62: 28.2→27.4 [17.9, 39.6] | 33: 49.5→48.5 [32.5, 64.8] | 14: 66.9→42.9 [21.4, 67.4] | 6: 87.5→66.7 [30.0, 90.3] |
| No Mercy 5 | 152: 7.2→12.5 [8.2, 18.7] | 38: 30.1→28.9 [17.0, 44.8] | 15: 51.5→66.7 [41.7, 84.8] | 13: 69.5→69.2 [42.4, 87.3] | 17: 94.8→82.4 [59.0, 93.8] |
| Pooled | 835: 8.9→12.7 [10.6, 15.1] | 495: 29.1→33.9 [29.9, 38.2] | 349: 49.6→48.7 [43.5, 53.9] | 205: 68.9→63.9 [57.1, 70.2] | 111: 90.5→82.9 [74.8, 88.8] |

#### Coverage, work and elapsed time

Unresolved/attempted counts below are Standard worlds (not independent deals). The early-turn detail subset has at most 16 requests per cell; its tail latency is descriptive, not a device SLA. Milliseconds include validating the completed recording. These are synchronous, uncached Node timings, not screen responsiveness or iPhone measurements.

| Cell | Prompt | Recorded | Alternatives | Mean 95% width (pp) | Odds n: p50/95/99 | Detail n: p50/95/99 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Classic 2 | 0/6216 | 0/384 | 0/768 | 35.9 | 255: 118/152/174 | 16: 699/944/944 |
| Classic 3 | 0/6288 | 0/384 | 0/768 | 34.5 | 255: 164/214/236 | 16: 978/1312/1312 |
| Classic 4 | 0/6480 | 0/408 | 0/816 | 29.1 | 251: 202/280/331 | 16: 1210/2118/2118 |
| Classic 5 | 0/6336 | 0/384 | 0/768 | 26.3 | 235: 229/373/436 | 14: 1478/2330/2330 |
| No Mercy 2 | 0/6168 | 0/384 | 0/768 | 40.1 | 256: 139/173/187 | 16: 820/939/939 |
| No Mercy 3 | 0/6336 | 0/384 | 0/768 | 34.9 | 256: 186/257/383 | 16: 983/1383/1383 |
| No Mercy 4 | 0/6480 | 0/408 | 0/816 | 30.6 | 252: 226/349/434 | 16: 1325/2932/2932 |
| No Mercy 5 | 0/6312 | 0/408 | 0/816 | 26.1 | 235: 241/361/485 | 15: 1447/2244/2244 |
| Pooled | 0/50616 | 0/3144 | 0/6288 | 32.3 | 1995: 177/317/396 | 125: 1061/2018/2330 |

## Follow-up controls

### Would it notice a missed win?

Of 110 synthetic control attempts, 48 supported paired recordings where the same player could visibly win immediately by placing a property or moving a Wild, or pass the turn. The review identified the immediate win as an exact 100% outcome with **zero simulation draws** in all 48. Passing did not change any forecast made before the choice. All 48 alternative lists contained the winning choice, 39 supported it as an improvement and 20 passed the stronger Blunder threshold. **36 of 48** players who passed still won the recorded game. Missing an immediate win is not necessarily a large expected loss, and an eventual win does not vindicate the decision.

| Case (six each) | Classic 2 | Classic 3 | Classic 4 | Classic 5 | No Mercy 2 | No Mercy 3 | No Mercy 4 | No Mercy 5 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Supported improvement | 3 | 6 | 6 | 4 | 5 | 5 | 6 | 4 |
| Pass earns Blunder | 0 | 4 | 2 | 3 | 2 | 4 | 3 | 2 |
| Passed but still won | 5 | 6 | 5 | 4 | 5 | 3 | 5 | 3 |

### Can the future or an opponent's hidden cards change the review?

The opening check passed **800/800** paired synthetic recordings (100 per cell). Changing hidden hands, draw order and the continuation changed the winner **540** times. No masked inputs or sampled positions differed across **19,200** paired worlds. Both policies made identical choices on each masked pair (1,600 checks). End-to-end results, including labels, matched on one pair per cell. Distinct visible hands were the positive control.

For later turns the corrected `--privacy` fixture (`0bf2b52`, engine `8108e73`) reverses just the unconsumed deck. Reversing already drawn cards could invalidate a past debt response without a named draw. The fixture checks the visible prefix before comparing predictions. Of 65 attempts, one ended early. All **64** remaining pairs (eight per cell) matched across 48 worlds each and both bot policy checks. The winner changed in 34 pairs and the reviewed action's own draw annotation changed in six. These tests cover specific perturbations, not every reachable history.

### How often is there a clear answer?

- **Policy sensitivity.** Eight early control positions per cell × 24 paired worlds × two actions (recorded and first shortlisted alternative) × two continuation policies = **6,144** runs, none censored. Switching policies moved the displayed played rate by 6.13 points on average in absolute terms and the estimated advantage by 3.44. Three point estimates changed sign; three advantages moved by over 15 points. There were 62 unclear and two sensitive comparisons, no definite edges. This includes sampling noise, not just behavioral differences.
- **Whole games.** Eight consecutive, separate two-player Classic controls, default rules, alternating viewer. All seats used a mixture of Easy and table-first. All **304/304** decision details returned. The counts graded were **0/55, 1/14, 0/55, 0/35, 0/26, 0/47, 1/36, 0/36**. Seventeen decisions had a sensitive alternative and none earned an award. Median / p95 detail time was 606 / 1,057 ms in Node. Full-game processing took 8.9–35.0 seconds.
- **Interpretation.** Six of these eight games had no score. That means insufficient evidence for a grade, **not** mistake-free play. The two scores each describe a single decision, not whole-game skill. These dependent turns are a UX check, not 304 independent validation games or a forecast of how often people will get grades.
