# Monopoly Deal

Monopoly Deal for the web and iOS: Classic and No Mercy, pass-and-play, bots, live rooms and turn-by-turn rooms, with web and iOS players able to share a room.

Live at https://monopoly-deal-smoky.vercel.app. Working on the code? Start with `AGENTS.md` and `docs/PARALLEL_WORK.md`.

## Features

- 2 to 5 player local and private-room matches with custom player names
- Today’s Deal is a seeded solo Classic game against Daily Rival; the web table keeps the turn goal in view
- Table School offers two repeatable Classic puzzles on the table. Practice paying rent without breaking a set and deciding when to use Just Say No.
- Turn flow enforcement (draw, up to 3 plays, discard to 7, pass)
- Play handling for money, properties, wild cards, and action cards
- Counter flow with `Just Say No` chains
- Payment flow for card effects (including multi-opponent effects like `It's My Birthday`)
- Winner detection at 3 complete property sets
- Undo for reversible plays during the active turn
- Match history and lifetime win stats
- Dedicated Settings screen for display options and dev tooling
- The same look and feel as the iOS app: a full-screen felt table, illustrated cards and ten table styles
- A hand you can tap to play from, drag up from, or hold and slide along to read each card, with a shake and a reason when a card can't be played. In landscape the whole fan clears the bottom edge; a narrow portrait table shortens the win condition rather than cutting it off.
- Cards fly between hand, board and discard for every player's moves, with a spotlight on opponents' action cards and a gold burst for each completed set
- A floating panel for every interruption, a bottom-sheet chooser, and sheets for an opponent's board, the discard pile, the game log and an inspected card
- Wide windows get a side column for opponents, and glass gives way to solid panels under Increase Contrast and Reduce Transparency
- In-match Pause/Resume control with persistent paused state
- Dev Mode tools to seed or reseed sample stats/history data
- Property cards with rent ladder cells for faster set-to-rent readability
- Post-game brag image share (clipboard with download fallback)
- Explicit pending-action messaging (rent, debt, counter chains, and steals) shown directly in the active UI, not just the event log
- In-panel "money requested" banners so payment requests are obvious for the affected player
- Risky action confirmation dialog for high-impact targeted/rent plays
- Auto-Select pays from the bank first. When a property is needed it keeps spare cash if a cheaper mix is available without risking another set or Wild. You can still adjust the cards before paying.
- Payment validation hardening for manual debt selection (must satisfy amount when possible; shortfall only when total assets are insufficient)
- Zero-asset debt/payment requests can be confirmed as a valid $0 shortfall so turns never get stuck
- Official banking split enforced: Property cards (including Wilds) cannot be banked; money/action/building cards can be banked
- In-game rules reference drawer with property set/rent lookup and pending-flow help
- Stats filters (player/winner/date range) and settings data controls for clearing local stats/history
- Growth telemetry counters (starts/completions/rematches/share conversion/LAN activity/coach usage + multiplayer funnel/push health) surfaced in Stats & History
- Manual saved-game slots (up to 5) with load/save-over/rename/delete controls
- One-click multiplayer room flow (host/join/reconnect) with no manual server URL entry
- Invite-link multiplayer onboarding (`/join/:roomCode` deep links with auto-filled join code)
- Full multiplayer in-match table view (same board/event/action surfaces as local play)
- Multiplayer winner overlay with clear winner callout at match end
- Host-controlled multiplayer pause/resume and checkpoint save/load/delete controls
- Lobby host can start a match directly from an available checkpoint when lineup is compatible
- Lobby ready-check state, session presets (`Standard`, `Fast`, `Teaching`), and quick preset reactions
- Multiplayer activity feed (joins/reconnects/host changes/ready/reactions/checkpoints)
- Collapsible multiplayer activity panels, grouped room/host controls, and lobby snapshot cards with turn tagging for lower clutter on mobile layouts
- Multiplayer chat dock (bottom-left pill) with unread badge, typing indicators, mention highlighting (`@name`), and aria-log message semantics
- Chat auto-follows recent messages by default; when reviewing history it shows a `Jump to Recent` shortcut instead of forcing scroll snaps
- Multiplayer reconnect recovery UX that auto-clears stale sessions and avoids endless syncing states
- Multiplayer screen now surfaces a browser-local `Resume Your Room` card so refresh/reopen flows can recover the stored live room without re-entering the code
- UNO-style quick reactions via chat tray with transient per-player reaction bursts on lobby/table surfaces
- Flagship lobby presentation refresh with structured roster table, clearer status pills, and stronger action hierarchy
- Multiplayer in-match tables now carry a dedicated live-room pulse band with room/seat/rejoin/update context so online play reads differently from local hot-seat
- Hybrid live updates: Socket.IO transport (primary) with SSE/polling fallback
- Installable iPhone/Android PWA with Home Screen launch and offline app-shell fallback
- Multiplayer `Exit Match` (keeps reconnect session) and `Forget Room` (permanent disconnect) actions
- Multiplayer undo/reset-turn controls for the active player with server-authoritative snapshots
- In-match per-player connection pills and richer lobby disconnect timing labels
- Lobby leave behavior now frees seats immediately to prevent ghost rows and false `room_full` outcomes
- Copy actions now use consistent temporary feedback (`Room code copied.`, `Invite link copied.`) that auto-clears
- Pending deal interactions (`Sly Deal`, `Forced Deal`, `Deal Breaker`) support card-click selection flows
- Rent action cards now show compact rent summaries; compact rent ladders have improved readability
- Card type ribbons improve visual distinction between rent action cards and property cards
- Property steal outcomes are now surfaced with an in-table alert banner and temporary source/target/card highlights
- Draw actions now animate from deck to hand (respects reduced-motion/reduced-effects settings)
- Post-game recap now highlights winning move, momentum shift, and standout cards
- Experimental feature flags for AI opponents, AI coach hints, replay timeline, daily challenges, achievements, and custom rules
- Custom rule limits are reflected in table prompts, discard counts, action rails, and AI pass timing
- Auto-save + resume via `localStorage`
- First-class `Classic` and `No Mercy` variants with variant-aware decks, multiplayer lobbies, saves, checkpoints, and rematches

### New in this version

- **[Game Review](docs/game-review/product.md).** Finish a solo game against bots and tap **Review Match** in Results or Stats & History. Compare your choice with tested alternatives, scrub to the exact decision, then **Try another move** without changing your result. Default two-player Classic against an Easy bot can show model win chances and accuracy over graded decisions. Other supported games show simulation counts instead of a personal score. Reviews run on your device only when opened. Ordinary replay and live play stay unchanged.
- **Turn clock in every mode.** It counts up normally, and Speed gives 30, 45 or 60 seconds a turn before a bot moves for you.
- **Best of three**, locally and in rooms.
- **Match history you can open.** Any recent game has its full log and a replay, with the option to reveal any player's hand. The last 50 are kept on iOS, and the last 20 on the web.
- **Play It Again.** Open a finished solo bot game from Results or Stats & History → Watch Replay. Choose **Play It Again**, select one of your decisions, then **Try another move**. Try paying another way, even when the bot asked for rent on its turn. Your hand, deck order and rules start exactly as they were; bots play from there. Your original result, save and stats never change. Only the latest finished attempt appears under that match. Daily, shared, online, Nearby and incompatible recordings offer no practice.
- **Retry This Turn.** Pause a finished local bot match replay on your turn to try a different play from its original draw step. The retry is untimed and separate from your saves and stats.
- **Table styles and card backs** are available immediately in Settings. New profiles start in Carbon. Pick **Christmas** for a snowy railway village or **Pink Christmas** for a rose velvet table and glowing sweet shop. Each card has a miniature illustration, including repeated copies. Rent cards have a single key and Double Rent has a pair. Glass ornaments light up with completed sets. Both styles wrap your chosen deck in a gold bow. Reduce Effects or system Reduce Motion keeps the scene still. Your choice stays local, including in a room.
- **Bots fill dropped seats** so a live room keeps playing.
- **Bots beside people.** A room's host can add bots and pick each one's difficulty.
- **A lobby between matches.** After a game, everyone stays in the room with chat, the roster and settings.
- **Spectators.** Watch a live room with every hand hidden.
- **Turn-by-turn rooms** that last 60 days, with web push where the browser supports it. These need the setup under Deploying Online Multiplayer.
- **Reactions fly across the table**, and a Just Say No stamps it.

### Final play replays

Win by stealing a complete set with Deal Breaker to unlock **Watch final play** and **Share replay** in the results. The short replay shows the attempt, any Just Say No responses, and the set changing hands. Anyone with the link can watch in a browser. Online players can use **Rematch** to return to the same room with their saved seats and ready up.

## Classic Rules

- Two-color Rent charges every opponent through separate counter/payment windows; any-color Rent charges one chosen opponent.
- A complete set needs at least one standard Property card. Excess properties belong to separate sets and are not protected by another complete set of the same color.
- An any-color Wild on its own earns no rent. Wilds can only occupy supported colors, including after a Forced Deal.
- Houses and Hotels attach to individual complete sets, excluding Railroads and Utilities. Each set allows one House and one Hotel; a Hotel requires a House.
- Custom Classic play, hand-limit, and victory presets remain available.

## No Mercy Rules

- New Game and multiplayer lobbies let the host choose `No Mercy`; the choice is locked once play starts and automatically uses the official 2–5 player rules.
- No Mercy uses its own reproducible 115-card playable deck (plus the physical reference cards), including the new action cards and the $15 money card. Classic's 106-card catalog remains unchanged.
- Every player starts with three debt chips. After drawing, debts are settled before normal plays; each repayment card counts as one of the three plays. If a player cannot fully pay, all payable Bank/property cards transfer and one debt chip records the creditor.
- Debt chips, Shack attachments, variant selection, and all No Mercy pending selections are carried through autosaves, checkpoints, reconnects, rematches, and deterministic replay state.
- Every-color Wilds cannot complete a set by themselves or be used as payment. Shacks add $5 rent and move with the property they are attached to.
- No Mercy action cards include Rent/Double Rent, Deal Breaker, Forced Debt, Go Again, Heist, Market Crash, Pass Go, Go Go!, Repossession, Shack, Super Sly Deal, Tax Collector, Tough Luck, Unfair Trade, Yoink!, and Just Say No. Global effects expose independent counter windows so one player's Just Say No does not cancel another player's outcome.

## iOS App

A native SwiftUI app lives in `apps/ios/`, with the same local and online features. It needs Xcode 27 and runs on iOS 27 or later.

```bash
open apps/ios/MonopolyDeal.xcodeproj
```

To run it on an iPhone, select your phone in Xcode and press Run. iOS and browser players can share a room. See `apps/ios/README.md` for a device checklist.

- On the Circuit table, tap a fixed-color property with one legal placement or plain money with one deposit to play it immediately, even on the last play. Wilds and action cards still open options. When a card like Sly Deal can target several rivals on landscape iPhone, Bank and the eligible player names share the dock. On landscape iPhone, tap the selected card or the board to cancel a preview, or tap another card to use it.
- Nearby play: iPhones close together can play at one table with no internet, over Bluetooth and peer-to-peer Wi-Fi. One phone hosts and runs the rules. This is iOS only, because a browser can't make those connections.

- Rules: `apps/ios/DealKit/Sources/DealEngine` mirrors `src/engine`. `npm run traces:record` records games from the TypeScript engine, and the Swift tests must reproduce them exactly.
- For changes use [the verifier](docs/verification.md). The full iOS suite also runs in the background on `master`.
- Links: `monopolydeal://join/CODE` opens the app on a room code.

## Tech Stack

- React 19
- TypeScript
- Vite
- Vitest + Testing Library
- ESLint

## Quick Start

### Prerequisites

- Node.js 20+ (Node.js 22 recommended)
- npm

### Install

```bash
npm install
```

### Run the app

```bash
npm run dev
```

Open the local URL shown by Vite (usually `http://localhost:5173`).

### Install on iPhone

The deployed HTTPS site can be installed without the App Store:

1. Open the site in Safari.
2. Tap the Share button.
3. Tap `Add to Home Screen`, then `Add`.

The installed app opens in its own full-screen window. Local saves and settings remain on that iPhone. The app shell can reopen without a connection after it has been loaded once, while live multiplayer still requires internet access.

## Scripts

- `npm run dev` - start local dev server
- `npm run dev:all` - start UI + multiplayer server for same-machine local development
- `npm run dev:lan` - start Vite on LAN (`0.0.0.0:5173`) for cross-device testing
- `npm run dev:lan:all` - start LAN UI + multiplayer server together, auto-clearing stale local dev listeners on ports `5173`/`8787`
- `npm run dev:lan:all:raw` - original concurrent LAN start without auto-cleanup
- `npm run lan` - alias for `npm run dev:lan:all`
- `npm run dev:multiplayer-server` - start the Node multiplayer API for local backend development
- `npm run build` - type-check and build production assets
- `npm run preview` - preview the production build locally
- `npm run lint` - run ESLint
- `npm run test` - run tests once
- `npm run test:watch` - run tests in watch mode
- `npm run quality` - standalone web checks for troubleshooting, already included where needed by the verifier
- `npm run tree` - print a trimmed repo tree snapshot
- `npm run replay:verify` - deterministic replay fingerprint verification (seed + command log)
- `npm run build:game-review` - rebuild the local iOS evaluator from the same source as the web worker; see [runtime checks](docs/game-review/integration.md) and [model validation](docs/game-review/validation.md)
- `npm run traces:record` - record games for the Swift engine to match, after a rule or bot change
- `npm run verify` - run the checks a change needs directly. AgentRunner can share identical work and route waiting iOS checks on already published commits to free public macOS runners. See [verification](docs/verification.md) for local-only checks and evidence.
- `npm run verify:stats` - summarize local verification time and failures by tier. Add `-- --replay` to check historical failure selection.
- `npm run ios:verify` - the whole iOS suite: Swift tests, app build and every UI test on iPhone and iPad. `-- --skip-ui` leaves out the simulators
- `npm run build:turn-api` - bundle the turn-by-turn room function, after server or engine changes
- `npm run verify:turn-live` - play a short turn-by-turn game against the deployed site

## Settings

In a match, open **Game menu → Settings** to change device preferences without leaving the table. In a replay, use the gear in the playback controls. The Match Settings overlay leaves live turn clocks running and keeps match rules, developer tools, and data controls out of reach.

Use the full `Settings` screen from Home to control:

- Reduce Effects, High Contrast, sound and haptics (on by default; iPhones have no vibration in a browser)
- Coach hints, Thorough Coach and Custom Classic Rules
- Text scale (`normal` / `large`)
- Table density (`cozy` / `compact`)
- Risky action confirmations on/off
- Experience Preview: independently turn Table Scoreboard, Rent on the Table, Card Feedback, and Simpler Home on or off. Off restores that feature’s previous presentation without changing your saves or other switches.
- Rules hint visibility on/off
- Dev Mode toggle and sample data reseed tools
- Local data controls (clear match history + lifetime stats + growth telemetry)
- Experimental features toggle section (bots/replay/challenges/achievements/event log)
  - Collapsed by default to reduce settings clutter
  - Includes multiplayer rollback toggles for live push updates and reactions
- Table style and card back previews with selections saved in local preferences

## Saved Games

- Home now surfaces primary modes for `New Game (Hot Seat)`, `Practice vs Bots`, and `Play Multiplayer (Live Online)`.
- `Resume Saved Game` on Home is a quick-resume shortcut for the active autosave.
- `Saved Games` opens manual slots (up to 5) with `Load`, `Save Here`, `Rename`, and `Delete`.
- In-game `Save Game` opens the same slot manager and can save the current match to a new or existing slot.

When a live match is open, the top bar includes `Pause` / `Resume`. Paused state is persisted, so reopening a saved match restores the paused overlay until resumed.

## Project Structure

```text
src/
  engine/        # Rules and action resolution. The source of truth
  cards/         # Card catalogs and metadata
  ai/            # Bots and the coach
  stats/         # Match records, lifetime stats, achievements
  persistence/   # localStorage saves, replays
  replay/        # Rebuilding and fingerprinting games from their moves
  network/       # Room client and routing
  app/           # App hooks, including useMultiplayerRoom
  ui/            # Screens, table pieces and theme
  test/          # Engine, server and UI tests
apps/server/src/ # Room rules, live server (Render), turn-by-turn rooms
api/             # Vercel Function for turn-by-turn rooms. turn-rooms.js is generated
packages/shared/ # Room protocol types shared by client and server
apps/ios/        # SwiftUI app: DealKit package (engine, bots, stats, rooms) and App screens
scripts/         # Verification, trace recording, bundling
docs/            # See docs/README.md for what's current
```

## Agent Documentation

For AI coding agents working on this repository:

- `AGENTS.md` - default operating instructions, invariants, and done criteria
- `docs/PARALLEL_WORK.md` - running several agents at once: worktrees, ports, conflict-prone files
- `docs/README.md` - which docs are current, and which are historical
- `docs/LLM_AGENT_GUIDE.md` - deeper architecture map, change playbooks, and test matrix
- `docs/REFRACTOR_SAFETY_PLAYBOOK.md` - refactor safety workflow and regression gates
- `DECISIONS.md` - rule and behavior decisions, with reasons

## Engineering Quality Guardrails

To reduce regressions during refactors:

1. Define behavior contracts for impacted flows before code changes.
2. Add characterization tests when behavior is currently untested.
3. Keep refactor commits small and phase-based.
4. Use focused tests while editing and the [single verification gate](docs/verification.md) before handoff.
5. Update both user docs (`README.md`) and agent docs (`docs/LLM_AGENT_GUIDE.md`) for workflow or UX changes.

## Persistence

Game state and stats are stored in browser `localStorage` under versioned keys:

- `monopolyDeal.activeGame.v1`
- `monopolyDeal.savedGames.v1`
- `monopolyDeal.matchHistory.v1`
- `monopolyDeal.lifetimeStats.v1`
- `monopolyDeal.growthMetrics.v1`
- `monopolyDeal.uiPreferences.v1`
- `monopolyDeal.multiplayerRecovery.v1`
- `monopolyDeal.practiceResults.v1` - latest completed practice per original (up to 20); never part of match history or stats
- `monopolyDeal.replays.v1` and `monopolyDeal.activeReplay.v1` - finished games' moves, the latest 20, and the running game's
- `monopolyDeal.localMatch.v1` - the running game's Speed and series settings

## Current Scope

- Local pass-and-play, and practice against bots
- Live rooms and turn-by-turn rooms, with bots beside people
- Native iOS app with the same features (`apps/ios/`), plus nearby play between iPhones with no internet
- Private invite-link multiplayer (`/join/:roomCode`)
- Installable PWA for iPhone and other modern mobile browsers
- Legacy LAN scaffold is retained in the repo for development fallback but is not the primary user flow

### Multiplayer Match Controls

- Active multiplayer matches now open the full game table experience.
- Rules Reference drawer is available from active multiplayer matches.
- Host controls: `Pause/Resume`, `Save Checkpoint`, `Load Checkpoint`, `Delete Checkpoint`.
- Lobby host controls include `Start Match` and `Start From Checkpoint` (when checkpoint data exists).
- Start/rematch are ready-gated: the host can begin only when every connected room player has marked ready for the selected preset.
- Room presets are host-selectable in `lobby` and `finished`: `Standard` (default), `Fast` (2 complete sets to win), and `Teaching` (standard rules with clearer support copy).
- Finished multiplayer matches support same-room `Play Rematch` with the same roster, host, and selected preset.
- Lobby includes `Copy Room Code` and `Copy Invite Link` actions.
- **Edit name** in the Online lobby changes just your display name and keeps your seat and ready status. On iPhone, Back keeps your seat; joining the same code reclaims it. Forget Room gives it up. Retry a failed leave before switching rooms.
- `Copy Invite Link` resolves a LAN-shareable URL when hosting from `localhost`; if LAN origin discovery fails, room code is copied instead.
- Opening an explicit `/join/:roomCode` invite link now prefers join intent over silently auto-resuming an unrelated stored room session from the same browser profile.
- Multiplayer recovery is browser-local today: the screen shows one resumable live room from this browser profile, backed by a collection-ready recovery registry so recent/joined-room expansion can build on the same model later.
- Both copy actions show a short-lived in-UI notice and auto-dismiss after a moment.
- Lobby includes player-ready status, room chat, and chat-tray quick reactions.
- Player session controls: `Exit Match` (retain reconnect) and `Forget Room` (clear session).
- Active-turn controls: `Undo Last Play`, `Reset Turn Plays` (when snapshot history exists).
- Gameplay mutations reject stale game revisions; authenticated reconnects accept an older revision and return a fresh snapshot. Chat and presence use a separate event sequence so they do not invalidate moves. Exact action retries are scoped to the player and payload.
- Room snapshots expose only opaque deck placeholders (the remaining count), never the ordered draw-pile card identities.
- Multiplayer completions are written into Stats & History with session metadata (`mode`, `surface`, preset, room code) so live-online matches appear alongside local results.
- Multiplayer activity feed and host-change notices are surfaced in lobby/in-match UI.
- In local/dev contexts, multiplayer screens show a status chip that explicitly reports reconnect/version/pause policy activation, live-update transport state, and room runtime state.
- Dev status now includes explicit transport mode (`socket_primary` or `http_fallback`) so hidden rollout state is never ambiguous during local testing.
- Lobby disconnect policy: leaving in `lobby` removes your seat immediately; reconnect windows remain for `active`/`finished` matches only.
- Lobby stale-heartbeat policy: connected lobby seats are pruned after a 90s inactivity window to reduce false disconnects during tab/device switching in local beta testing.
- Active/finished stale-heartbeat policy: seats are marked disconnected after ~20s of missed heartbeat to keep in-match presence accurate when browser unload signals are dropped.
- Active matches pause during reconnect grace. When a seat expires, that competitor retires: their cards are discarded, affected interactions are resolved or canceled, and their turn is skipped. Matches continue with two or more remaining competitors; a sole remaining competitor wins. An expired host is replaced by a surviving competitor. Retirement clears undo/checkpoint history so the departed seat cannot be restored. Manual pause/resume cannot bypass a disconnect pause.

## Multiplayer Deployment Notes

HTTP JSON bodies are limited to 64 KiB (`MULTIPLAYER_MAX_JSON_BODY_BYTES`). Room creation is limited to 10 attempts per minute per socket address (`MULTIPLAYER_ROOM_CREATION_MAX_PER_WINDOW`, `MULTIPLAYER_ROOM_CREATION_WINDOW_MS`) with a 100-room process cap (`MULTIPLAYER_MAX_ACTIVE_ROOMS`). Behind a reverse proxy, clients sharing its socket address share that limit; forwarded headers are not trusted automatically.

Room persistence uses debounced atomic JSON snapshots in `apps/server/.multiplayer-room-snapshots.json`, with a flush on graceful shutdown. Persistence errors are logged; a corrupt/unreadable snapshot stops startup so it cannot silently be replaced with an empty store. Keep this path on a persistent disk. Abrupt process or machine failure can lose the most recent unflushed updates.

Set `VITE_MULTIPLAYER_API_URL` to your deployed multiplayer API origin.
See `.env.example` for the expected variable.
Production realtime requires a persistent Node multiplayer service (Socket.IO + HTTP API). Host the frontend separately (for example on Vercel) and point `VITE_MULTIPLAYER_API_URL` at that Node service.
For reconnect/resume implementation details and execution tracking, see `docs/multiplayer-reconnect-contract.md` and `docs/IMPLEMENTATION_TRACKER.md` (Epic C section).
Final closure artifact and acceptance mapping: `docs/PROGRAM_CLOSURE.md`.

Optional multiplayer behavior flags:

- `VITE_MULTIPLAYER_SOCKET_ENABLED` (`true` by default) to allow client Socket.IO realtime transport.
  - In local/LAN dev, Vite must proxy both `/api/multiplayer` and `/socket.io` to the multiplayer server (`:8787`) so socket commands do not stall before fallback.
  - Client transport now uses a short socket-failure cooldown (`12s`): after a socket failure it routes commands directly to HTTP fallback, then probes socket-primary again after cooldown.
- `VITE_MULTIPLAYER_PUSH_ENABLED` (`true` by default) to enable client push subscriptions.
  - Socket.IO is attempted first for room events.
  - SSE remains as fallback push transport, with an immediate bootstrap event and a 5s open-timeout guard.
  - If neither push transport establishes, UI falls back to polling automatically.
- `VITE_MULTIPLAYER_REACTIONS_ENABLED` (`true` by default) to enable quick reactions.
- Reconnect handshake, bounded reconnect retry/backoff, reconnect UI states, stale-action rejection, and disconnect pause/end policy are always active.
- `VITE_MP_RECONNECT_DEBUG` (`false` by default) to show reconnect diagnostics panel in multiplayer UI (dev-focused).
- `MULTIPLAYER_SOCKET_ENABLED` (`true` by default) emergency server-side kill switch for Socket.IO transport.
- `MULTIPLAYER_PUSH_ENABLED` (`true` by default) to enable server event stream endpoint.
- `MULTIPLAYER_REACTIONS_ENABLED` (`true` by default) to enable server reaction endpoint.
- `MP_RECONNECT_GRACE_MS` (`90000` default) to configure reconnect grace duration.

For local multiplayer development, the backend service is required.
Use the one-command startup:

1. Two-device LAN host flow: `npm run dev:lan:all`

## Deploying Online Multiplayer

Recommended production split:

1. Deploy the frontend to Vercel.
2. Deploy the multiplayer backend to Render using [`render.yaml`](./render.yaml).
3. In Vercel, set `VITE_MULTIPLAYER_API_URL` to your Render backend origin, for example `https://your-service.onrender.com`.
4. Redeploy the Vercel frontend after setting or changing that env var.

### Render backend

- The backend service is the persistent Socket.IO + HTTP server in [`apps/server/src/index.ts`](./apps/server/src/index.ts).
- Render can deploy it directly from this repo using the included Blueprint file [`render.yaml`](./render.yaml).
- Health check path: `/api/multiplayer/health`
- Start command: `npm run start:multiplayer-server`

Blueprint import link pattern:

```text
https://dashboard.render.com/blueprint/new?repo=https://github.com/EricCora/monopolyDeal
```

After the service is live, copy its public URL and use that as `VITE_MULTIPLAYER_API_URL` in Vercel.

### Vercel frontend

- Vercel builds the Vite app using [`vercel.json`](./vercel.json).
- Add this environment variable in the Vercel project settings:

```text
VITE_MULTIPLAYER_API_URL=https://your-render-service.onrender.com
```

- The frontend can then create rooms, join rooms, and reconnect over the internet using the hosted backend.

### Turn-by-turn rooms

These run as a Vercel Function, not on Render. They need a private Vercel Blob store connected to the project, which sets `BLOB_READ_WRITE_TOKEN`. Web push also needs `TURN_PUSH_PUBLIC_KEY` and `TURN_PUSH_PRIVATE_KEY` (make a pair with `npx web-push generate-vapid-keys`), and optionally `TURN_PUSH_SUBJECT`. Without the keys, rooms still work and only the notifications are off. Without the store, the room button reports an error.

Vercel's free plan never bills for this, but it allows about 2,000 moves a month, roughly a dozen full games. Past that, turn-by-turn rooms stop for up to 30 days. Live rooms use Render and aren't affected. Other players' moves can take up to about 90 seconds to appear.

### How updates work after setup

For normal app changes, yes, you redeploy.

- Backend changes: push to GitHub and Render will redeploy the multiplayer server from the updated repo.
- Frontend changes: push to GitHub and Vercel will rebuild and redeploy the web app.
- If you only change frontend code, only the Vercel deploy needs to update for users to see the change.
- If you change server gameplay, room logic, reconnect rules, or networking behavior, Render needs a fresh deploy too.
- If you change `VITE_MULTIPLAYER_API_URL` or any other Vite env var, Vercel needs a redeploy because those values are baked into the frontend build.

If you want, I can handle those redeploys for you whenever you make changes, as long as the deployment access is available in this environment.
2. Share the Vite `Network` URL (example: `http://192.168.1.123:5173`) with Player 2.
3. Player 2 opens that URL, goes to `Multiplayer`, enters name + room code, and joins.

Notes:
- `dev:lan:all` now attempts to stop stale local Node/Vite/tsx listeners on `5173` and `8787` before boot.
- If either port is held by a non-dev process, startup aborts with a targeted message instead of silently failing.

For same-machine development, you can still run:

1. UI + multiplayer server together: `npm run dev:all`

If you prefer split terminals, you can still run:

1. App UI: `npm run dev`
2. Node multiplayer server: `npm run dev:multiplayer-server`

In production, users should only need to press `Play Multiplayer (Live Online)`.

## License

No license file is currently defined in this repository.
