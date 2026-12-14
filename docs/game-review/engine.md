# Game Review: estimating consequences without hindsight

**Question.** At this prompt, with your hand and what was on the table, how often would a
model continuation win if you chose A instead of B? This is not a judgment based on whether
you won the recorded game. It is not an omniscient solver, personal rating or equilibrium strategy.

[Client contract](contract.md) · [Validation and disclosure gates](validation.md) ·
[Production entry point](../../src/gameReview/index.ts)

## The information boundary

1. [Validate the recording](../../src/gameReview/replay.ts). Require a complete local solo match
   with one human, 1–4 bots, a matching result, compatible opening fields, one full physical deck,
   1–1,024 recorded actions and a legal replay to the recorded winner and turn count. A catalog
   query lists eligible human decisions with no simulation. A numbered query freezes the information
   set just **before** that action. The rest of the replay is for validation, not prediction.
2. [Mask the state](../../src/gameReview/visibility.ts). The model sees the viewer's own hand, public
   assets, discards, pending effects, rules, relative seats, bot settings and sizes of other hands and
   the pile. No opponent hand contents, private debt card between opponents, real future draws,
   raw event messages, analytics, clocks, names or recorded random seed enter its choices. An
   unresolved third-party debt card makes that position unavailable. The original replay may need
   draw picks to reproduce the recording; intervention commands never inherit those picks. Assumption:
   draws are blind. A user deliberately choosing future cards is outside the model.
3. [Track observations](../../src/gameReview/knowledge.ts). A property discard constrains the remaining
   hand to properties, not subsequent draws. A Classic Double Rent requires a playable rent. Tough Luck
   reveals actual transferred cards to participants but only a category and count to a bystander.
   A held card cannot have come from newly recycled discards. Inconsistent or unsupported observations
   stop analysis rather than admitting a private card to fill a gap.
4. [Sample synthetic deals](../../src/gameReview/worlds.ts) from the physical catalog less known cards,
   **not** from the real hidden distribution. Maintain separate draw pools across refills. For a
   constrained slot with permitted categories, weight each category by its number of remaining copies
   times the number of compatible ways to fill subsequent constrained slots. Then uniformly permute
   the free pool and the hands. Rejection for disjunctive rent constraints is bounded to 64 attempts;
   a failure is censored. The result models feasible present allocations, not a Bayesian inference over
   all prior strategies. Slot removal favors narrower-compatible slots. It does not weight allocations
   by how likely a player was to pass, counter or favor a particular color.
5. [Advance legal actions](../../src/gameReview/advance.ts) with the existing game reducer. Actual
   playback preserves the event count needed for a refill. Forecasts independently reshuffle the newly
   recycled cards only, preserving preexisting held cards and any unrecycled part of the draw.
   Each acting policy receives **its own** observation, never the sampled deal in full. A forecast
   may adapt to cards that have now been drawn, not to those that have not.

A deterministic stream separates positions by public counters, hand/pile sizes and the catalog-ordered
multiset of unseen card types. It ignores identities, physical duplicate numbers, recorded move, controls,
timestamps and suffix. A second channel pairs decision noise by world, turn, seat and within-turn prompt;
another pairs corresponding refills. All candidates receive the same sampled worlds. This reduces variance
without assuming the two actions are independent. Repeat views are the **same** trials, not fresh evidence.

## What we simulate

- [Normal play](../../src/gameReview/policy.ts) uses the game's board-aware heuristic. Pressure play
  emphasizes set building, leader denial and early draws, sometimes taking a close second choice.
  Hard mode is a tactical proxy, **not** the normal hard bot looking at the real hidden state. Both
  use the game's payment suggestion during continuations. Pressure is a sensitivity check, not a claim
  of a stronger opponent. No training service or paid API is involved.
- [Before](../../src/gameReview/rollout.ts) uses normal policy play regardless of the move made. The
  recorded choice and tested alternatives each force one command, then resume play. The difference
  between a choice and its alternative is the comparison. The jump to the next actual position may
  include luck, someone else's response or newly revealed information and is never used to grade.
- Select up to two other distinct legal suggestions under the normal policy **before** simulations.
  Prioritize provable immediate wins. A payment may be user-composed even if missing from the engine's
  suggestions. Compulsory shortfalls and portfolios of over 16 items do not trigger combinatorial search.
  Equivalent visible choices are grouped. This is a shortlist; untested choices might be better.
- Normally 24 worlds per policy, raised in advance to 48 if a player has one set left and an unfinished
  color within one entry of completion. Stop at 384 more actions for 2–3 seats or 512 for 4–5. Trials
  end as a viewer win, a viewer loss or censored (invalid, incomplete or no compatible deal). A **public**
  immediate terminal placement, Wild move, transfer, payment or completed final position is resolved
  exactly; it requires no trials. One completed streak never proves a guaranteed win.
- Experimental inputs are bounded: up to four alternatives, 512 actions and at most
  `min(256, floor(270336 / (11 × maxSteps)))` worlds, including an envelope for the baseline and
  two policies on five moves. Preview and detail always use the same baseline budget.

## Estimates and intervals

The [statistical implementation](../../src/gameReview/statistics.ts) treats sampled worlds as independent
draws from the specified model, approximated by reproducible pseudorandom streams. **All ranges describe
simulation error**, not missing strategic information, model misspecification or out-of-sample human error.
The [frozen validation study](validation.md) tests the viewer's normal forecast at a designated synthetic
prompt, not every possible turn or counterfactual.

- For `w` wins in `n` completed simulations show the Jeffreys-smoothed rate
  `100 × (w + ½)/(n + 1)`, rounded to whole percent and clipped to 1–99. Keep the raw win count
  separately. Before and played rates have marginal 95% exact binomial (Clopper–Pearson) intervals;
  alternative rates split error across the tested alternatives. If n < 16 or any run for that estimate is censored, omit
  the point and use an envelope treating every unknown as a loss for the lower bound and a win for the
  upper. Never discard failed trials or repeat them until successful.
- The displayed alternative delta is its normal smoothed percent minus the played percent. For pairing,
  each world's outcome difference `D = win(other) − win(played)` is −1, 0 or 1. To test
  `E[D] ≤ m`, each factor `1 − t + t(D + 1)/(m + 1)` is nonnegative and has expectation ≤1.
  Across independent worlds its product therefore has expectation ≤1 under the null, as does the
  average of those products over fixed stakes `t = 1/16, 1/8, 1/4, 1/2, 3/4, 1`. Reject when that
  average reaches `1/α` (Markov's inequality). Invert by bisection, apply the same test to −D and
  round endpoints outward. With missing outcomes use the most unfavorable and favorable completions.
  If one side is a public proof, shift or reflect the other side's exact binomial interval instead.
- At each prompt allocate `α = 0.05/(2 tails × 2 policies × tested alternatives)`. Envelop both
  policies. A strictly positive lower endpoint supports a better alternative; a strictly negative upper
  endpoint supports the recorded move against that alternative. One-model significance or a reversal
  of at least 10 points between model deltas is flagged as sensitive; otherwise an overlapping interval
  is uncertain. Two policies do not double the number of independent worlds.
- For awards and the aggregate range, multiply that budget by
  `64/((64+i)(65+i))` at zero-based replay index i. Those weights telescope to 1 over even an
  unbounded match. This guards against cherry-picking a spectacular turn without using the final game
  length. Neither the direction nor magnitude of any one result is guaranteed on a different model.

## Player-facing conclusions

An award or accuracy contribution requires at least 24 complete trials under each policy on simulated
branches, with no alternative's displayed uplift differing by more than 15 points across policies.
Public proofs require no sampling. Direction can be supported even when magnitude is too
sensitive for a grade.

- **Blunder**: at least one tested alternative's match-adjusted lower bound is ≥10 points better.
- **Brilliant**: the chosen move was not the normal policy's pick and beats every alternative by ≥10
  points even at the match-adjusted bound. The raw legal count must match the complete distinct tested
  menu. A truncated menu, merged duplicates or a user-composable payment cannot earn this label.
- [Accuracy](../../src/gameReview/summary.ts) is **100 minus average estimated lost win-probability
  points** over covered decisions. A decision needs a supported direction against at least one
  alternative and no sensitive or insufficient comparison. Its loss is the largest positive tested
  uplift, or zero, including estimates of close calls. Take the same maximum with zero over simultaneous
  lower and upper bounds, then invert their means for the accuracy interval. Report the range and
  evaluated / total count. This is a descriptive score on reviewed choices, not a fraction of perfect
  moves or a whole-game rating. Maximizing noisy estimates can overstate loss; undecided moves do not
  count as perfect. No qualifying decisions means **no score**.
- [Disclosure](../../src/gameReview/qualification.ts) is cell-specific. Only default Easy two-seat
  Classic cleared the conditional gate. All other tested cells show simulation evidence only, without
  aggregate accuracy. Hard mode, custom rules and experimental budgets cannot inherit conditional
  qualification. There is no human calibration claim.

## Reproduce the controls

```sh
npm run test -- src/test/game-review-*.test.ts src/test/review-property-sets.test.ts --maxWorkers=1
```

Two deliberately selected fixtures illustrate behavior. Neither estimates how frequent an award is:

- **3446** (Classic, two players, first to one set), position 27: the banked Hotel won 47 of 48,
  Orange 48 of 48. The paired difference spans −12 to +21 points: no defensible ranking. Paying Utility
  immediately completes the other player's set, a public loss requiring no forecast.
- **1032** (Classic, three players, first to one set), position 51: both recorded games ended in victory.
  Charging Seat 3 rather than Seat 2 forces a winning Railroad transfer unless countered. The model
  won 40/48 rather than 9/48; the paired advantage spans +30 to +85 points. The independent chance of
  **no counter in hand** is `C(78, 5)/C(81, 5) ≈ 82.40%` under the uniform unseen-card assumption.
  The award reverses when the target changes, even though the recorded winner does not.
