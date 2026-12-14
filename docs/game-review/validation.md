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

The study harness was frozen at `fe65a56`. The review candidate is `1bb8c2a`. Node 22.23.4 on Apple M1, a single low-priority process. Follow-up tests of the policy comparison do not change the frozen forecast, deals, or qualification rules.

### Unseen allocations

The pilot identified substantial catalog-position bias. Reusing the same 24 permutation streams at every opening gave an opponent at least one Wild in **56.11%** of Classic samples against a conditional hypergeometric expectation of **42.91%**. No Mercy: **54.34%** observed vs **40.01%** expected. Different visible hands had too much in common; this was not a precise statement about any individual hand.

The fixed sampler separates its streams by visible position, not by the true hidden cards. For 500 synthetic seven-card openings per variant × 24 worlds, the first opponent’s five cards now include a Wild in **42.01% / 40.64%** of Classic / No Mercy worlds, against the same **42.91% / 40.01%** expectations. Across every tested category the largest absolute mean error is **0.98 / 0.65 percentage points**. This aggregate check does not establish a perfect posterior over all legal histories. Recycled discards also get fresh forecast randomness, shared across decisions, rather than replaying a deterministic future that a player could not know.

### Decisions, sensitivity and power

The shipping comparison uses fixed paired bets on bounded outcome differences (or a direct binomial interval with one known outcome), not the independent reference's Hoeffding proposal. A single unresolved branch in either policy prevents a definite label. With two ordinary simulated branches, the following table integrates every possible gain/loss/tie count. These are exact probabilities for **one** alternative, budgeting for two candidates, two policies and both tails. Both policies give identical outcomes in this particular power calculation. Different policies can reduce support.

| Independent worlds | Worst false direction under four tested nulls | Power at +10 pp | Power at +30 pp | Power at +60 pp | Lowest interval coverage in eight scenarios |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 24 | 0.054% | 0.28% | 6.22% | 58.48% | 99.95% |
| 48 | 0.028% | 0.44% | 25.76% | 98.51% | 99.97% |

The four nulls use equal gain/loss probabilities of 0, .05, .25 and .50. The three power columns use (gain, loss) of (.25, .15), (.40, .10) and (.65, .05), respectively. The eighth case is a sure gain. These are simulated-decision **direction** tests, not probabilities of a Blunder or Brilliant award. A small true advantage will often go undetected: **uncertain does not mean equal**.

The shipped direction rule differs from the conservative proposal above: it requires a simultaneous lower bound strictly above zero in both policies, not a fixed +5-point margin or agreement to within 15 points. It can support an improvement's *direction* even when its *size* is unstable. Example from `policy.test.ts`: 24 paired worlds, no wins on the recorded option, 24 alternative wins under Standard and 12 under Pressure. The smoothed deltas are +96 and +48 points; the interval shown spans **+7 to +100**, not just the range for Standard. At replay index zero, the stronger match-wide Pressure lower bound is −11, so the large displayed difference alone does not earn a Blunder. If the two policies demonstrate opposite directions, there is no supported improvement.

For awards, the per-decision allocation is proportional to `64 / ((64+i)(65+i))`. The weights telescope to 1 over all nonnegative replay indices, so choosing a dramatic moment from a match does not silently buy another 5% false-alarm budget. Awards require a robust 10-point margin after this additional correction. This protection concerns Monte Carlo noise under the model, not model misspecification.

### Selected tactical positive control

A short, deliberately selected Classic three-player, one-set example gives the probability calculation an independent check. The viewer holds three Railroads on the table, chooses one of exactly two legal $6 rent targets and has no counter in hand. Seat 3 holds the fourth Railroad and only $5 of total assets. If Seat 3 cannot counter, payment transfers the Railroad and ends the game immediately. With five unknown cards in that hand, three counters among 81 unseen cards and no further constraints, the chance of holding none under the uniform model is

```text
C(78,5) / C(81,5) = 0.8239568683
```

This is a lower bound for winning on that line, not the exact probability of eventually winning after a counter. The ordinary game reducer independently confirmed a single response and compulsory, winning payment on all 40 of the 48 sampled worlds without a counter. The other eight worlds held one or more counters. The reviewer's 40/48 wins vs 9/48 on the alternative are consistent with that explanation. This example was found by searching for a striking move and **does not** estimate how frequently such a move occurs, or improve the calibration score.
