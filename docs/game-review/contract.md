# Game Review: local contract v1

The [TypeScript types](../../src/gameReview/types.ts) are authoritative. The engine exports two synchronous,
side-effect-free operations. Use the [local worker or JavaScriptCore wrapper](integration.md) rather than
calling the simulation on the UI thread. Do not transmit, add storage for or log inputs, hands, hidden draws, raw commands,
match or player identifiers. Start only after the player opens Review on a completed local solo replay.

```ts
import { reviewGame, summarizeReview } from '../../src/gameReview/index';

const catalog = reviewGame({ log, source });
if (catalog.status === 'ready') {
  const preview = reviewGame({ log, source, index, options: { maxAlternatives: 0 } });
  const selected = reviewGame({ log, source, index });
  // Keep the catalog, not selected.decisions, as the coverage denominator.
  const summary = summarizeReview(catalog.decisions, completedDetails, catalog.qualification);
}
```

## Reading a result

- `source` is the local `MatchRecordV1` associated with the `GameReplayLog`. A bad, unfinished, shared,
  oversized or mismatched source returns `unavailable` with no decisions. An unsupported masked position
  returns `unsupported`. Never surface a raw exception or synthesize a missing estimate.
- Omit `index` for the inexpensive decision catalog. A numbered call returns only the matching decision
  (if any). All indices are the existing **zero-based position before action i**. Link to that index in the
  existing replay/practice flow. There is no executable action in the result. A catalog entry may still
  lack a usable comparison, e.g. because one continuation could not finish.
- `position.before`: modeled result from that prompt playing normally, even for a bot turn. A preview
  and detail have identical baseline samples at a given index. A live table, uncompleted match or online
  position is not a supported input. The terminal position is a fact, not a forecast.
- `detail.after`: force the recorded choice on that **same before-move information set**. An alternative
  forces one other legal action. New information belongs to `index + 1`, never the cost of a move.
  All estimates use the solo human's perspective. The result is absent at forced and bot prompts.
- An estimate has whole-percent `percent` (null if insufficient), `low`, `high`, `simulations` (includes
  `censored`) and, for a complete simulation estimate only, integer `wins`. A known outcome has zero
  simulations and censoring, no `wins`, and equal endpoints and point value at 0 or 100. Don't infer wins
  by multiplying the rounded estimate by the sample size.
- Each alternative has a safe display label, estimate, signed `delta` = alternative minus played and
  `low`/`high` **in percentage points**. These are paired comparisons, not subtractions of the two
  marginal intervals. `supported` means the alternative did better in both models; `worse` means the
  opposite. `uncertain`, `sensitive` or `insufficient` is not evidence of equivalence. A direction can
  be clearer than its magnitude. `best` indexes the supported alternative with greatest robust lower
  bound, or is null. This is not proof of optimal play.
- Only use `detail.award` for a named move. A swing in the graph, a win or a conspicuous number is not a
  label. `lossRange` is a simultaneous bound for the best tested improvement, floored at zero. If absent,
  the prompt cannot count for accuracy. The optional session `summary` reports accuracy, range and
  `evaluated`/`total` coverage over the current catalog. Keep only completed, matching details in a
  single replay; don't mix retries or recordings. Null accuracy means unscored, not 0 or 100.

## Disclosure is part of the contract

Every ready result carries `qualification`. Use it even when numbers exist for validation or paired math:

| Tier | Allowed presentation |
| --- | --- |
| `conditional` | Model-based estimates and uncertainty, qualified paired evidence, eligible accuracy with coverage. Not personal or human-calibrated odds. |
| `illustrative` | Bounded simulation counts and ranges, explicitly simulation-only comparisons and supported awards. No authoritative odds or aggregate score. |
| `withhold` (also missing/unknown) | No scalar forecast, odds chart, aggregate or forecast award. Only public proof or independently qualified paired findings. |

Verification failures override tiers. Custom modes and nonstandard budgets never inherit conditional status.
Default work is 24 or 48 worlds, 384 or 512 commands per continuation and up to two alternatives.
`maxAlternatives: 0` is the preview path; other overrides exist for controlled tests. See
[methods and limits](engine.md), [release evidence](validation.md) and [presentation](product.md).
