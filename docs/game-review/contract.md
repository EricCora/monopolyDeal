# Game Review engine contract v1

**Integration, product and evaluation can target this interface now.** The engine lane owns `src/gameReview/index.ts` and `src/gameReview/types.ts`. Integration owns the web worker, generated local bundle, Swift bridge and cancellation. Run the same TypeScript in JavaScriptCore with a plain-data `structuredClone` shim. No network, logging, persistence or live advice. Only call from an opt-in finished replay.

```ts
import { reviewGame } from '../../src/gameReview/index'
const result = reviewGame({ log, source, index, options: { worlds: 24, maxSteps: 160, maxAlternatives: 2 } })
```

Single synchronous JSON-in / JSON-out function. `log` is the existing `GameReplayLog` / `GameLog` (opening and actions). `source` is the matching `MatchRecordV1` / `MatchRecord`. Scope is a completed, compatible local solo game against bots. Reject unavailable, incomplete and mismatched recordings. Do not pass match data outside the local process. No real cards, names, actions, states or random inputs in results, errors or logs.

- Omit `index` for the lightweight list of eligible human decisions. `index` always means zero-based replay position **before** action i. It is the existing replay / practice reference. To scrub, request the actual paused index, including forced, bot and final positions. Prioritize the latest request.
- At a decision, `before` is the model's chance from the prompt under normal policy play. `after` forces the recorded move using only information available **before** the move. `alternatives` compare other legal choices against `after` on paired worlds. All estimates refer to the human's chance of winning.
- A freshly visible draw, opponent choice or resolution belongs to `index + 1`'s `before`, **never** to move regret. At non-decisions only `before` is provided. A finished position is factual. Unsupported or insufficient evidence must remain visible. Show model risk even when ranges are narrow.
- All probabilities are integer **percent**, differences integer **percentage points**. A null point means withheld. Bounds include uncertainty and censoring. Display regret only for `supported`, otherwise no demonstrated improvement. `best` is an index into `alternatives`, null if none supported. Never describe it as optimal play.

```ts
type ReviewRequest = { log: GameReplayLog; source: MatchRecordV1; index?: number; options?: {
  worlds?: number; maxSteps?: number; maxAlternatives?: number
} }
type ReviewDecision = { index: number; turn: number; kind: string; played: string; choices: number }
type Estimate = { percent: number | null; low: number; high: number; simulations: number; censored: number }
type Alternative = { label: string; estimate: Estimate; delta: number | null; low: number; high: number;
  status: 'supported' | 'uncertain' | 'sensitive' | 'insufficient' | 'worse' }
type ReviewResult = {
  version: 1; status: 'ready' | 'unavailable' | 'unsupported'; decisions: ReviewDecision[];
  position?: { index: number; before: Estimate; terminal: boolean }
  detail?: { index: number; after: Estimate; alternatives: Alternative[]; best: number | null }
}
```

Labels are short descriptions built from visible choices. No executable move is returned. Link via the index to the original decision and leave the existing practice flow in control. A missing detail is never a zero-regret observation. Bounds are per prompt, not simultaneous across the whole match. A uniform allocation of compatible unseen cards misses signaling. The two continuation models approximate behavior, including bot difficulty. Neither represents perfect play.
