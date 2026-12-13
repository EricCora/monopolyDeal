# LLM Agent Guide

Purpose: give coding agents enough context to make correct, low-regression changes without re-learning the whole codebase every run.

## Current Handoff Focus

There's no active handoff. Start from `AGENTS.md` and `docs/PARALLEL_WORK.md`, and use `docs/README.md` to tell current docs from historical ones. Newest feature specs are in `docs/specs/`.

## Architecture Snapshot

- `apps/ios/`: native SwiftUI app. See `apps/ios/README.md`. `DealKit` mirrors `src/engine`, `src/ai` and `src/stats`, and recorded traces hold the engines together.
- `apps/server/src/`: `gameService.ts` holds room rules: seats, bots (`addRoomBot`, `nextRoomAutomation`, `runRoomAutomation`), options, series, replay logs, and the room between matches (`rematchSeats`). `index.ts` is the live server on Render. `turnRooms.ts` serves the same rules for six-letter turn-by-turn rooms through a `TurnRoomStore`, with `api/turn-rooms.source.ts` as the Vercel Function and Blob store.

- `src/engine/`
  - Pure game rules engine.
  - `src/engine/core.ts` centralizes reusable engine helper utilities (ruleset access, draw/shuffle, payment option generation, property move helpers).
  - Exports: `createGame`, `getLegalActions`, `applyAction`, `isGameOver`, `getNextPrompt`, `getSetCompletionCount`, `getSuggestedPaymentCards`.
- `src/cards/`
  - Separate Classic and No Mercy card catalogs, set sizes, rent scales, and display helpers. `getCardCatalog(variant)` is the deck boundary; do not encode No Mercy as Classic house-rule toggles.
- `src/persistence/`
  - `localStorage` read/write wrappers for active game, manual saved slots, stats, and UI preferences.
  - `UiPreferencesV1` includes additive `tableStyle` (`premium_tabletop` | `classic_green` | `neon_arcade`) with backward-compatible defaulting to the premium tabletop preset.
  - `src/persistence/multiplayerRecovery.ts` owns browser-local multiplayer recovery entries. The v1 UI shows a single resumable room, but the storage API is intentionally registry-style (`load/save/remove/clear`) so later recent-room or multi-room recovery can extend the same model.
- `src/stats/`
  - Match record creation, lifetime aggregation, and dev fixture data.
  - Match records now carry additive session metadata (`mode`, `surface`, optional `presetId`, optional `roomCode`) so multiplayer completions appear in the shared history dashboard.
  - Retention helpers (`src/stats/retention.ts`) for achievements and daily challenge progression.
- `src/ai/`
  - Heuristic and rollout decision helpers plus explainable coach hint generation.
- `src/replay/`
  - Play It Again: `practice.ts`, `apps/ios/DealKit/Sources/DealStats/PracticeReplay.swift`. A choice indexes the position *before* its action, and may be on another player's turn. Restrict to a completed replay of an eligible local solo match. Keep practice metadata separate from official stats, autosave and replay persistence. Cross-client sample deal: seed 3446, two players, one set to win; see PlayItAgainTests / PlayItAgainUITests and `src/test/play-it-again.test.tsx`.
  - Deterministic replay normalization + fingerprint helper (`src/replay/serialize.ts`) used by replay tests and verification script.
- `src/network/`
  - Hosted multiplayer client API wrappers (`src/network/multiplayerClient.ts`) for room create/join/reconnect/start/state/action/leave plus pause/resume/undo/reset-turn/checkpoint flows.
  - Adds preset selection (`/preset`) and same-room rematch (`/rematch`) helpers; stale revisions still map to structured client errors.
  - Adds lobby-ready (`/ready`) and quick-reaction (`/reaction`) helpers.
  - Adds multiplayer chat (`/chat`) and typing heartbeat (`/typing`) helpers with user-facing error mappings (`chat_rate_limited`, `chat_too_long`, `chat_empty`).
  - Lobby variant selection (`classic` / `no_mercy`) is host-controlled and ready-state invalidating; the selected variant is immutable after match start.
  - Adds live room event subscription (`/events`) with polling fallback behavior.
  - Adds LAN invite-origin discovery helper (`/api/multiplayer/dev/lan-origins`) used to copy shareable links when host is on localhost.
  - In local dev, Vite proxies `/api/multiplayer` to `http://localhost:8787` so LAN clients can use same-origin API calls from the UI host URL.
  - Legacy LAN wrappers remain for development fallback.
- `apps/server/`
  - Multiplayer API server with room lifecycle, reconnect windows, timeout retirement, host migration, gameplay revision guards, turn snapshots, checkpoints, and atomic debounced snapshot persistence.
  - Room state now includes additive session metadata for `presetId`, ready-gated `canStart`, and ready-gated `canRematch`.
  - Match start/rematch both derive rules from the selected multiplayer preset through the existing engine `GameConfig.ruleset` path.
  - Adds server push event stream endpoint (`GET /api/multiplayer/rooms/:roomCode/events`) for hybrid push updates.
  - Adds dev LAN origin endpoint (`GET /api/multiplayer/dev/lan-origins?uiPort=...`) for invite-link generation.
  - Room state now includes player-ready state and bounded activity feed entries.
  - Room state now includes bounded chat history and typing indicators with TTL cleanup; legacy room snapshots are normalized with default chat fields.
  - `roomView` preserves disconnected state; reconnect now requires explicit `/reconnect`.
  - Lobby lifecycle policy: disconnected seats are not reserved in `lobby` (leave/stale heartbeat removes participant immediately).
  - Active/finished lifecycle policy: reconnect windows still reserve player seats until expiry.
  - Recommended two-device startup command: `npm run dev:lan:all` (LAN UI + multiplayer server with stale port cleanup for `5173`/`8787`).
- `src/ui/` + `src/App.tsx`
  - `App.tsx` owns state/actions and passes typed props to screen containers.
  - `src/ui/experience.ts` is the shared source of truth for table-style presets and match-mode definitions used by Home, Settings, and table-shell screens.
  - The same file now defines multiplayer session presets (`standard`, `fast`, `teaching`) so lobby UI, rematch behavior, and server ruleset selection stay aligned.
  - `src/app/useFeedback.ts` encapsulates sound/haptic emission.
  - `src/app/useMultiplayerRoom.ts` encapsulates multiplayer room state, actions, live-push subscription + polling fallback, reconnect lifecycle, and host/player controls (pause/undo/checkpoints/ready/reactions/chat/typing) plus `Exit Match` (retain reconnect session) vs `Forget Room` (clear session).
  - Preset selection and same-room rematch now flow through this hook so lobby and finished-room surfaces stay server-authoritative.
  - Recovery decisions (bootstrap auto-resume, explicit `Resume Room`, and manual join with matching room code) now flow through the same hook path so reconnect UX does not fork into inconsistent behaviors.
  - Reconnect compatibility path now supports canonical `seatId`/`resumeToken` aliases while preserving legacy `playerId`/`sessionToken` payloads during migration.
  - Reconnect UI scaffolding is always active and exposes explicit connection UI phases (handshake, resync, recovered, terminal failure states).
  - `Forget Room` uses operation-version invalidation so stale in-flight refresh/reconnect responses cannot silently restore cleared sessions.
  - Stale reconnect terminal states (`room_not_found`, `reconnect_expired`) now auto-clear persisted session and expose explicit recovery notice state for UI.
  - Multiplayer lobby copy affordances (`Copy Room Code`, `Copy Invite Link`) now share a temporary, auto-dismissing status notice for consistent UX.
  - `src/ui/screens/` contains home/setup/game/stats/settings/post-game screen composition; Home now surfaces primary mode cards for hot-seat, practice, and live-online entry points plus a quick-facts strip and cleaner decorative hero tableau.
  - `src/ui/screens/SavedGamesScreen.tsx` manages manual save slots (load/save-over/rename/delete).
  - `src/ui/layout/` contains shared shell/top bar/action rail primitives.
  - `src/ui/components/ActionConfirmDialog.tsx` handles risky-action confirmation flow.
  - `src/ui/components/MultiplayerChatDock.tsx` provides the bottom-left multiplayer chat pill/panel, unread badge, mention highlight, typing line, and aria-log stream.
  - `src/ui/components/RulesDrawer.tsx` provides in-game rules/set/rent quick reference.
  - Selection pending flows now support property-card click interactions for deal actions; keep action-button fallback intact.
  - Main-phase wild repositioning supports direct table clicks (select movable wild card, then choose highlighted destination lane); keep legal-action fallback intact.
  - Game table panels include explicit request-state banners (payment/selection/response) so required actions are visible without opening the event log.
  - `GameTableScreen` now centers a condensed match header (mode, active seat, prompt state, table counts), moves history/social toggles into the top action groups to keep the play surface calmer, and gives the pass-device shield a next-player/step preview before reveal.
  - Discard pile UI supports both quick-stack preview and an expandable horizontal browser (newest-to-oldest) for turn-by-turn inspection.
  - `MultiplayerScreen` room controls are grouped by task area (invite/session/host), recent activity is user-collapsible, and the lobby includes snapshot cards plus current-turn tagging.
  - Lobby and finished-room UX now center the selected preset, explicit ready-blocking copy, and host rematch availability instead of exposing dead buttons.
  - When a recovery entry exists, `MultiplayerScreen` shows a dedicated `Resume Your Room` card above host/join forms; this is the v1 recovery surface for the browser-local registry and should be extended into recent/joined rooms rather than replaced with ad hoc state later.
  - `MultiplayerChatDock` now keeps auto-follow behavior only while the user is near the latest messages; if they scroll up, a `Jump to Recent` control appears.
  - `src/ui/theme/` contains tokenized CSS split by base/components/screens.
  - `GameShell` applies root table style classes (`table-style-premium-tabletop`, `table-style-classic-green`, `table-style-neon-arcade`) to drive felt/theme variants.
  - `SettingsScreen` now uses compact grouped cards, custom switch UI, and a collapsed-by-default Experimental accordion.

## Data Model Cheat Sheet

### Engine state

`GameState` (`src/engine/types.ts`) contains:
- Turn cursor (`currentPlayerIndex`, `turn.phase`, `turn.playsUsed`)
- Zones (`drawPile`, `discardPile`, player `hand`/`bank`/`properties`)
- Interrupt/interaction state (`pending`)
- Event history (`history`)
- Win marker (`winnerId`)
- Variant (`classic` / `no_mercy`, omitted legacy snapshots normalize to Classic)
- No Mercy debt ledger (`debts`/`debtsOwed`, creditor ids, chip ids, remaining chip count) and Shack attachment metadata

### Interaction model

`pending` is a tagged union with exactly one unresolved item:
- `counter`
- `payment`
- `rent`
- `sly_deal`
- `forced_deal`
- `deal_breaker`
- `debt_card` and `no_mercy` selection flows

Do not model multiple simultaneous pending effects.

### Event details metadata

`GameEvent.details` is additive and optional:
- Draw details: `{ kind: 'draw', playerId, count, reason }`
- Property steal details: `{ kind: 'property_steal', sourcePlayerId, targetPlayerId, cardIds, mode }`

UI layers (steal banners/highlights, draw animation) should prefer `details` and only fall back to text parsing when necessary.

### Card identity

- Definitions use base ids (`debt_collector`, `brown_1`, etc.).
- Runtime instances are suffixed (`debt_collector#d1`) for uniqueness.
- `getCardDefinition` strips suffix via `split('#')[0]`.

## Rule Boundaries And Invariants

- Turn play budget is capped at 3 plays.
- Passing turn with >7 cards is invalid.
- Win is 3 complete sets.
- Banking follows official split: Property cards and Wild Property cards cannot be banked; money/action/building cards can.
- `just_say_no` uses counter chain flow (`pending.kind === 'counter'`) before resolving/canceling an effect.
- Counter windows are opened for counterable targeted effects regardless of whether a `Just Say No` is in-hand, to avoid hidden-hand information leaks.
- Multi-target payment (two-color Rent and `It's My Birthday`) runs a target chain via `remainingTargetPlayerIds`.
- Buildings (`house`, `hotel`) are treated as non-movable for property steal/swap flows.
- Payment selection must satisfy requested amount when payer can cover; if payer cannot cover, all available bank/property cards must be paid.
- If payer has no payable bank/property cards, an empty `pay_request.cards` submission is valid and resolves as a shortfall.
- No Mercy debt repayment happens after draw and before normal plays; each repayment consumes one play. Every-color Wilds cannot complete a set alone or be used as payment, and Shacks add $5 rent while moving with their attached property.

## Change Playbooks

### 1) Add or change a rule in the engine

1. Update types first if action/effect shapes changed (`src/engine/types.ts`).
2. Update legal action generation in `legalPlayActions` / `legalForPending`.
3. Update `applyAction` handling and any helper constraints.
4. Ensure event and turn transitions remain consistent.
5. Add/adjust tests in `src/test/engine.test.ts`.

### 2) Add a new action card

1. Extend `ActionKind` in `src/cards/catalog.ts` if new kind.
2. Add card definition entry with `quantity`, value, and rent matrix (if needed).
3. Extend legality generation and resolution in `src/engine/game.ts`.
4. Add tests:
- Action is offered only when valid.
- Action resolves correctly.
- Invalid usage yields stable error behavior.

### 3) Change UI behavior

1. Keep engine as source of truth.
2. Pull legal actions/prompts from engine selectors, not custom ad-hoc UI logic.
3. For high-impact actions, respect `LegalAction.requiresConfirmation` and related metadata.
4. Update component tests (`src/test/*.test.tsx`) when interaction surface changes.

### 4) Change persistence or stats schema

1. Keep v1 readers backward-compatible unless explicit migration is introduced.
2. If schema changes are unavoidable:
- Version the payload.
- Add migration/read fallback logic.
- Document key names and version changes in `README.md`.

## Minimal Test Matrix By Change Type

- Engine rule update:
  - Positive path
  - Invalid path
  - Turn progression
  - Win check
- New pending flow:
  - Flow entry
  - Response/selection handling
  - Flow exit cleanup (`pending = null` when done)
- New card metadata:
  - Definition lookup
  - Legal action visibility
- UI-only change:
  - Rendering + user interaction test

## Replay Determinism Gate

- Deterministic replay verifier: `scripts/replay_verify.mjs` (included by the verifier for rule, bot, card and replay changes)
- Determinism tests:
  - `src/test/replay.test.ts`
  - `src/test/determinism.test.ts`
- Replay hash contract:
  - fingerprint is computed from normalized replay state (timestamps stripped) in `src/replay/serialize.ts`

## Regression Prevention System

Use this section when a change risks "silent behavior loss" during refactors.

### A) Behavior Contract Mapping (before coding)

For each touched area, record:
1. User-visible contract (what must still work).
2. Invariant contract (what must still be true internally).
3. Test coverage location.
4. Missing coverage to add before or during refactor.

Suggested contract anchors in this repo:
- Turn progression and pending exclusivity: `src/test/engine.test.ts`
- Multiplayer lifecycle/action legality: `src/test/multiplayer-room-service.test.ts`
- App orchestration and screen transitions: `src/test/app.test.tsx`
- Card visual model/theme assumptions: `src/test/card-ui.test.tsx`

### B) Refactor Change-Set Rules

1. Characterization tests first for previously untested behavior.
2. Structural refactor and behavior change should be separate commits when feasible.
3. Keep branch slices phase-based with tracker updates after each phase.
4. Add explicit rollback notes for risky deltas (what to revert first if regression appears).

### C) Regression checks before handoff

Follow [the verification guide](verification.md). Use focused tests as you work. Commit and run the selected gate once with any required regression. The feedback watcher owns that last step for its fixes. Update `README.md` for user-visible changes and this guide for architecture or workflow changes.

### D) UI/Visual Reliability Rule

When card rendering, responsive layout, or modal/prompt orchestration changes:
1. Add/adjust targeted UI tests for the changed contract.
2. Include at least one explicit manual smoke path in the implementation summary.
3. If exact visual fidelity is critical and not captured by tests, log follow-up snapshot coverage work in tracker docs.

## Known Hotspots

- `src/engine/game.ts` is large; regressions are likely when changing shared helpers.
- `src/App.tsx` coordinates many UI states (chooser, payment selection, pass-and-play shield, pause state, settings routing, undo snapshots).
- In multiplayer mode, `GameTableScreen` is reused for active matches; server room state remains authoritative for pause/snapshots/checkpoints.
- Host migration now includes original-host re-preference after reconnect; preserve this when modifying reconnect/migration logic.
- Lobby `Start From Checkpoint` uses checkpoint participant compatibility checks (id + name) before starting from saved state.
- Checkpoint starts must also match the selected preset ruleset; `standard` and `teaching` are compatible, while `fast` requires a 2-set checkpoint ruleset.
- Multiplayer legality matching must treat `pay_request.cards` as order-insensitive to avoid false `illegal_action` rejects for manual payment selection order.
- Multiplayer rules drawer is available in both local and multiplayer game screens; when changing screen gate logic, preserve this parity.
- Growth telemetry uses `monopolyDeal.growthMetrics.v1` and is surfaced in `StatsDashboard`.
- Multiplayer growth telemetry now includes funnel + push health counters; keep additive compatibility for v1 payload readers.
- Multiplayer match completion history is deduped by room/revision so reconnect refreshes do not double-write the same finished result.
- Room push dedupe depends on `lastEventId`/`revision`; avoid duplicating refresh storms when touching event subscription logic.
- Multiplayer chat unread/typing state is maintained in `App.tsx`; keep best-effort typing behavior non-blocking.
- Multiplayer stale-session recovery UI is split between `useMultiplayerRoom` and `MultiplayerScreen`; avoid reintroducing `session && !roomView` infinite loading loops.
- In-table social signaling now uses chat-dock reaction tray + transient reaction bursts; avoid restoring tiny fixed reaction rows.
- Steal visibility and draw animation are driven by `GameEvent.details`; preserve additive compatibility for older histories with no `details`.
- Night Exchange: the original skyline plate lives in the iOS asset catalog; web imports the same SVG via `src/ui/theme/exchange.css` after the base styles. Home switches to two columns on wide screens. Phones retain the sideways hand and portrait oval; wide web tables use upright, individually scrollable seat rows when the measured table is at least 760 × 302. Preserve the order of chooser options for number keys, keep risk previews ahead of generic card effects, and derive the result color strip from the actual winning player’s completed lanes. `ExchangeUITests/testPlayEffectAndBankChoice` plays a seed-3 Classic practice hand and checks both actions through the UI.
- Card rendering/fit is split between `src/ui/components/CardView.tsx`, `src/ui/components/HandFan.tsx`, and `src/ui/theme/components/cards.css`. Card movement is `src/ui/components/CardFlights.tsx`, table pieces are in `src/ui/table/`, and `apps/ios/App` is the visual reference.
- Card visual metadata now includes optional action SVG icon paths; keep text badge fallback visible for resilience.
- Draw-phase prompt intentionally uses rail hand layout for readability; non-draw prompts still use auto-fit.
- Rent/double-rent/counter interactions and manual `pay_request` validation are edge-case heavy.

## Milestone Gate Checklist

Use this checklist for feature-milestone commits:

1. Keep each commit cohesive (feature + tests + minimal docs).
2. Do not mix structural refactors with behavioral changes unless required.
3. Report the selected checks, outcomes and remaining gaps from the [verification guide](verification.md).
4. Confirm invariant safety:
- Turn phase progression remains valid.
- Single pending interaction model remains intact.
- End-turn hand-limit behavior still enforced.
5. For persistence/stat changes:
- Keep `version: 1` readers backward-compatible.
- Treat new fields as additive + optional defaults.
6. For refactors:
- Confirm behavior contract mapping exists for impacted flows.
- Confirm at least one regression test was added/updated for each bug class fixed.

## Recommended Agent Prompt Template

Use this template when asking an agent to implement changes:

```text
Goal:
- <what to change>

Constraints:
- Preserve turn-phase and pending-flow invariants from AGENTS.md.
- Keep engine as source of truth.
- Do not break localStorage v1 compatibility.

Implementation hints:
- Touch only: <file list>
- Add tests in: <test files>

Validation:
- Use focused tests while editing. Follow docs/verification.md for the final gate.
- Summarize changed behavior + risks
```

## Quick File Map

- Core rules: `src/engine/game.ts`
- Core engine helpers: `src/engine/core.ts`
- Rule and action types: `src/engine/types.ts`
- Card metadata: `src/cards/catalog.ts`
- Save/load: `src/persistence/storage.ts`
- App orchestration hooks: `src/app/useFeedback.ts`, `src/app/useMultiplayerRoom.ts`
- Risky-action confirm modal: `src/ui/components/ActionConfirmDialog.tsx`
- Rules quick reference modal: `src/ui/components/RulesDrawer.tsx`
- Saved slots manager screen: `src/ui/screens/SavedGamesScreen.tsx`
- Match/lifetime models: `src/stats/types.ts`
- Match aggregation: `src/stats/records.ts`
- Dev fixture data: `src/stats/devFixture.ts`
- Main app orchestration: `src/App.tsx`
- AI decision helpers: `src/ai/heuristic.ts`, `src/ai/rollout.ts`, `src/ai/explain.ts`
- Multiplayer screen + client: `src/ui/screens/MultiplayerScreen.tsx`, `src/network/multiplayerClient.ts`
- Multiplayer server entry: `apps/server/src/index.ts`
- Legacy LAN fallback: `src/ui/screens/LanPlayScreen.tsx`, `src/network/lanClient.ts`
- Tests: `src/test/engine.test.ts`, `src/test/app.test.tsx`, `src/test/card-ui.test.tsx`
- Set rules and pile rejoining: `consolidatePropertySets` in `src/engine/core.ts`, tested in `src/test/set-rules.test.ts`
- Auto-Select and bot decisions: `suggestPayment` in `src/engine/core.ts`, `src/ai/heuristic.ts`, tested in `src/test/auto-decisions.test.ts`
- Who won, for achievements: `viewerWon` in `src/stats/records.ts`, tested in `src/test/who-won.test.ts`
- Game log model: `src/ui/table/gameLog.ts`, `src/ui/components/RecentEvents.tsx`, `apps/ios/DealKit/Sources/DealStats/GameLogModel.swift`
- Replays and match history: `src/persistence/replays.ts`, `src/ui/screens/ReplayScreen.tsx`, `src/ui/screens/StatsScreen.tsx`, `apps/ios/App/Views/Table/ReplayView.swift`, `apps/ios/App/Views/Menus/MatchDetailView.swift`
- Rooms: `src/test/room-features.test.ts`, `src/test/room-bots.test.ts`, `src/test/server-rejected-action.test.ts` (which runs the real server), `scripts/verify_turn_rooms.mjs` (which plays on the live site)

## Multiplayer behavior notes

- A dropped socket keeps a lobby seat for 30 seconds (`disconnectRoomSeat`); `leaveRoom` is for leaving on purpose.
- The server ignores a client `seed` unless `MULTIPLAYER_ALLOW_CLIENT_SEED=true`.
- Undo history is capped at 32 snapshots per turn and cleared by any play that takes cards off the deck.
- See `DECISIONS.md` for the reasons.
