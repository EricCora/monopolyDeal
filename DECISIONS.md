# Decisions

Decisions and their reasons. Superseded entries stay, marked as such.

## 2027-01-01 | A full check sends a test for one device only to that device

A full check failed three iPad tests with "Lost connection to testmanagerd". All three are for the iPhone and skip on an
iPad. Xcode records the screen of every test. When a test skips at once, the recording is told to stop a tenth of a second
after it starts. Apple's test helper then hangs for 30 seconds and can crash, which fails the test running at that moment.

- **The 19 iPhone-only tests no longer go to the iPad, nor the iPad-only one to the iPhone.** They checked nothing there. `--only` and the smaller selections already worked this way. It also saves about 8 minutes of iPad time.
- **The skip guard is stricter to match.** A test for one device must run on it. Skipping there now fails the check, as no other device is asked.
- **The background run on `master` does the same**, so the crash can't file a false report.
- **Not changed:** a wide selection (not a full one) still asks the iPhone for the iPad-only test, as its own test requires.
- **Rejected:** trying a test again when the helper crashes, which hides the cause. Turning recordings off, because the failure pictures come from them.

## 2027-01-01 | UI tests play no sounds

A simulator plays through the speakers of whoever's Mac it runs on, and that bothered them. The app is silent when it was
started with a test folder (`-storeDirectory`), which every UI test uses. The sound setting still saves and shows as
before, so its tests are unchanged. No test listens for a sound, so nothing is checked less.

## 2026-12-31 | The full check on the network runs in parts

A full check took 110 minutes on one Mac, and a lost connection near the end meant starting over. Building took 33 seconds
of it, so dividing it costs little.

- **The parts are fixed names, and the plan decides what is in them.** Each part works the plan out from the commit, as a whole run does, so there is no list to hand over that could be wrong.
- **The judge trusts no part.** It makes its own plan and accounts for every test and step. A missing, repeated, skipped or unexpected one fails the check.
- **A failure is still compared with `master` inside its own part**, by the same code as before.
- **Only `ios-full` is divided.** A small change's check is often shorter than installing and building five times.

## 2026-12-31 | A UI test skipped on both devices fails the check

Some tests are for the iPhone or the iPad only and skip the other. Nothing noticed if a test skipped both, so a wrong
device condition could have hidden it behind a pass. `npm run verify` now names such tests and fails, also when `master`
skips them. The full check of 2026-12-31 had 20 skips, none of them on both.

## 2026-12-31 | The iOS checks can run on another Mac

- A Mac in the AgentRunner network gets only the pushed commit and makes new simulators for each check, so its owner's simulators stay as they were. The verifier takes the simulator IDs it is given and fails if a device is missing, rather than falling back to one with the same name.
- The checks run the normal verifier. Only fetching `master` and saving failure pictures are separate, in `scripts/verify/network.mjs`. `npm run verify` on your own Mac is unchanged.

## 2026-12-31 | The background test run is named, and its failure reports survive interruptions

- **Each piece saves its own name** ("Full test on iPad, part 12 of 16") with its result. Queue Watch listed a night of these as "Other job". The name travels in the record, so a page that was closed while the piece ran still shows it.
- **A finished run keeps its new failures until their report is pushed to the inbox.** Before, the run was marked complete first, so a restart or a failed push at that moment lost the report. The same commit's failures are never filed twice, even if the first report was already fixed.
- **Progress is replaced in one step.** A half-written file would have read as no progress and no baseline, so real failures could have passed as already known.
- **Both apps list these reports under Found by Automatic Tests** (approved by Eric), with the red dot when one needs an answer. Before, the apps listed only what that device had sent, so a question from December 13 went unseen. The watcher publishes a plain title with each one.
- An interrupted piece still runs again from its start. Eric chose to keep the run going overnight.

## 2026-12-30 | A sideways replay fits the whole table

Eric's phone showed a No Mercy replay with the hand cut off and set counts spilling out of the table. Two rows of replay controls plus a third for Retry This Turn needed more height than any iPhone has on its side.

**The hand and sets shrink in a replay, not in play.** Nothing in a replay's hand is played, so whole small cards beat large cut-off ones. Retry This Turn shares the slider's row, as on the web, and stays there dimmed when it can't be used so the slider never changes length mid-drag. A rival's debts sit beside their name. Upright phones, iPad and live games keep their sizes.

## 2026-12-29 | Second playtest: fair bots, readable hands, more to learn

Four models played and reviewed the game. The [spec](docs/specs/2026-12-29-four-phases.md) lists the four phases. The choices that weren't obvious:

**Hard never sees hidden cards.** Before it tries a move it pools every card it can't see and deals them again at random, discards included, because their order gives away the next reshuffle. The same visible table gives the same move. It doesn't yet remember cards it has legitimately seen. Hard won't end its turn while it can bank money, place a property or building, or draw with Pass Go. In 66 two-player Classic games it won 35 against Easy, which is too few to call it stronger, so setup says it thinks ahead rather than that it plays better.

**The log says what moved, not what was owed.** "Anna paid Eric $5 for $2 owed." Exact and short payments read as before.

**An upright phone scrolls its hand.** Seven overlapped cards hide their names, and the wrong one gets played. Cards sit side by side once overlapping would cover names, a new draw scrolls into view, and a swipe can never become a play. Holding still magnifies without playing. Landscape and iPad keep the fan. Web follows the same idea. This replaces the 2026-12 rule that the web hand never scrolls; the page itself still never does.

**Practice lessons share one data file.** Both apps read `DealSchool/lessons.json`. A finished lesson says whether its goal was met.

**Progress counts only results this device knows.** Older matches without a recorded local winner are left out rather than guessed. Pass-and-play counts everyone at the table.

**A returning online player sees what changed.** The device keeps only its position in the public log, never cards or event text.

**The final-play lead-in stays on the device.** Share links still carry only the public exchange.

**Pass and Play is named for what it is.** "New Game" sounded like the way into every mode.

## 2026-12-28 | Playtest fixes: keep the game, tell the truth, show the table

Three agents played nine games. The [spec](docs/specs/2026-12-27-playtest-ux.md) lists the approved changes. The choices that weren't obvious:

**Starting another game never discards an unfinished one.** A game with a move in it, or a best-of-3 already under way, is parked in a free save slot with its replay log and options, and an Undo bar shows. Ask only when all five slots are full. A parked slot leaves the list when loaded; renaming it or saving over it makes it the player's own. A game already saved exactly as it stands isn't parked twice, and one already counted in history is never counted again. The switch is written as a plan first, so an app closed halfway finishes it on the next launch. If a write failed and the player went on playing, the plan is dropped instead: replaying it would undo their later moves.

**The local turn clock counts only play.** Pause, the opening deal and time away from the table stop it, and what is left survives a relaunch while paused. Each game has its own clock.

**Undo belongs to the person taking the turn.** Automated moves never leave an undo point, on local, Nearby or online tables.

**A loss shows its last set.** It uses the winning reveal without the win sound or confetti, and holds still under reduced motion.

**Prompts say only what is certain.** A counter prompt names a card only when the engine leaves one possible pick; otherwise it lists the candidates, because the response comes before the pick. Only wording on screen changed. Engine events and saved strings stay as they were, so old saves and replays still read. Cancel appears only on the rent target, the one place the engine can take a play back.

**"You" means one person.** It stands in only for a lone human who never picked a name, and never for a spectator.

**Skipping Accept can't give anything away.** It happens only when Accept is the sole legal move and every other seat is a bot. With another person at the table, a missing pause would reveal that you hold no Just Say No. The guided first game always asks, so a new player learns the response.

**The payment sheet asks the engine whether a card completes a rival's set.** It runs the real transfer on a copy rather than counting colors itself.

**Announce plays, never discards.** Announcements follow the public action and the seat that acted. A few bot moves that arrive bundled in one turn-by-turn update stay unannounced; naming the wrong player is worse.

**Card travel copies the card.** The real card is already in its place, hidden until the copy lands, so input and bots never wait. No face ever flies into a hand that isn't the viewer's.

**One guide explains the action cards.** Both apps read `ActionCardGuide.dataset`. The guided first game is an ordinary practice game plus tips, offered once to someone who has never played.

## 2026-12-14 | Review the decision, not the ending

Offer **Review Match** only from the original result or history of a complete, compatible local game with one human and bots. No live advice, shared-hand or network games, daily challenges or practice results. Selecting a move returns to the position **before** it. **Try another move** uses the existing isolated practice session. Watching a replay normally does not start a review.

The actual hidden hands and deck order can explain a replay but would give a player impossible foresight. Instead, compare choices in the same sampled deals consistent with the player's observations. Keep newly revealed information out of the comparison. A possible improvement is not necessarily a blunder, and a tight comparison is not proof that the choices are equal. Require stronger evidence for awards. Only default two-player Classic against Easy qualified for model odds and an accuracy summary over graded choices in the [held-out study](docs/game-review/validation.md). Elsewhere show counts from the simulations or withhold the estimate. Human skill and untested alternatives remain unknown.

One [evaluator](docs/game-review/engine.md) runs in a local web worker or the app's bundled JavaScriptCore context. A seek cancels obsolete work; a timeout or interruption never substitutes a previous estimate. Pausing and continuing preserves completed comparisons in the open session. Closing it discards the review cache. No server, telemetry, saved scores or ongoing service costs. See the [runtime guide](docs/game-review/integration.md) for limits and reproduction.

## 2026-12-13 | Christmas by lamplight

Both Christmas styles use the same [card index](apps/ios/App/Assets.xcassets/ChristmasCardMap.dataset/ChristmasCards.json) on web and iOS. It maps each real deck ID to one cell of an original four-by-four image sheet. Sharing across variants keeps the 106 Classic and 115 No Mercy cards to 155 illustrations. Use one collectible motif per effect with individual variations for each copy. Base IDs in previews and nonstandard replay suffixes use the first copy. Face-down cards never select face art.

On iOS, crop the sheet to one tile before SwiftUI lays out the card. Clipping a larger image after layout can make its accessibility frame extend beyond the visible hand. Keep the live preview inside its own hit area. For the oval table, bound the outer cards' tilt by the available margin rather than shrinking the cards or moving their tap targets.

Live card text, color bands, Wild orientation and prices stay independent of the pictures. Light the glass ornaments from the displayed player's public complete sets and current match goal so a steal, undo or custom goal stays accurate. A public set cue lights the village. Keep snow and lamps behind controls and put the moving train in previews and results. Disable decorative motion with Reduce Effects or system Reduce Motion. High contrast uses the ordinary card layout. Carbon, stored preferences, room state and the game clock stay unchanged.

## 2026-12-13 | Practice branches from a decision, never from a saved game

Rebuild the finished local deal once. Offer the human prompts before each recorded choice, not just the turns they owned: a rent payment often happens on a bot's turn. Keep the same deck and hidden information; bots answer new moves instead of following the old log. Require a matching, completed single-human record and a compatible opening. A partial replay remains watch-only wherever it can be played safely. No seed-only reconstructions or network forks.

Use the existing isolated retry session. Only **Play It Again** saves a small sidecar (source ID, original decision label, win / loss), keeping the latest completed practice for each retained match. Abandoning practice keeps its previous result. The existing quick turn retry remains ephemeral. No alternate game enters the stats, daily, achievement, saved-game, series or multiplayer paths.

## 2026-12-12 | Verify the risk of the whole diff

The [audit and evaluation](docs/verification-evaluation.md) found a one-file seat fix selected every iPhone test and missed the iPad audit that exposed the clipping. Follow [one verification policy](docs/verification.md) in all handoffs. Use a focused check while editing and one final gate, owned by the watcher for feedback fixes. The gate now includes deterministic replay for engine, bot, card and replay changes.

- Documentation gets a prose check. Isolated app and UI-test Swift changes get the test-index checks and their native plan. Cross-language fixtures and shared art keep web quality because the web build reads them. The ordinary CI job follows the portable portion and defaults to web quality and replay when the base is unavailable.
- Distinguish shared callers from dead ends, trace local helper methods, and select supported devices. A narrowly recognized layout edit gets explicit affected-screen checks. Installation progress uses report tests because its UIKit overlay sits outside the SwiftUI graph. Keep changed cases and reported regressions mandatory. A missing or skipped required result cannot be excused by a baseline failure.
- Preserve broad and full fallbacks, smoke for behavior changes, Swift conformance and full background testing. The remaining risk is that source tracing can miss an unrelated interaction until a later sweep. Record step timings and failures locally and compare old and new plans before changing the policy. No hosted results are required to run this evaluation.

## 2026-12-12: Christmas is a table style, not a timed event

The shared artwork described here was superseded by Christmas by lamplight on December 13. The two platforms keep the same village, train and gift ribbon. Keep Carbon
as the default; Christmas is always available, remembers the independent deck
choice and never changes play, property colors, audio or room state. Motion
stays behind content; the train runs only in previews and celebrations. Reduce
Effects and system Reduce Motion park it. No new sound or tracking.

## 2026-12-12: Make all player targets visible in the iPhone dock

A live-room bar left the last Sly Deal target below the visible list. Keep Bank
and up to four uniquely targeted options in a compact grid, each at least 44 pt
high. Preserve action order, target IDs and risk badges; use the server's legal
actions rather than inferring targets from the displayed set counts. Other long
lists still scroll, now with an explicit count and cue. No rule changes.
## 2026-12-12 | Auto-Select doesn't spend cash it doesn't need

When the bank can cover a payment, use the existing bank-only suggestion. Otherwise, if that suggestion overpays, look for a cheaper legal mix without giving up more properties, another Wild, an attached building or any new card in a complete set. A $2 Orange alone covers $2 even when the bank contains $1. This is a human payment-sheet refinement only: the engine, bots, replays, compulsory shortfalls and manual selection stay unchanged.

## 2026-12-12 | Online names follow seats

A host or guest can edit their own name in a live or turn-room lobby. Never infer identity from a name. Preserve turn order, host, readiness, completed games and seat tokens. Re-entering the same code on iPhone reclaims the saved seat first, even with a new name. An explicit leave waits for confirmation; a network failure keeps the credential for a retry. No additional polling or writes on keystrokes.

## 2026-12-12 | Share verification and use free overflow on published code

Separate worktrees used to repeat an identical gate and then wait behind the same simulator. A live claim now identifies the attempt by revision, environment, rules, base, selection and local constraint. Reuse a completed hosted pass only within its own evidence store. Explicit local runs, watcher deferrals and work in progress stay on the Mac.

The project is public. Its read-only standard Actions workflow can check an already pushed revision when a local wait would be expensive. Require matching Xcode, runtimes, test evidence and the independently computed selection. Preserve failures, cancellations and proven baseline exceptions. No publication, external accounts, paid capacity, artifact storage or new background service are needed. See [verification](docs/verification.md) and the [spec](docs/specs/2026-12-12-free-overflow.md).

## 2026-12-12: One-tap fixed properties and money on Circuit

A single fixed-color placement or plain money deposit needs no extra button.
Keep the chooser for Wilds, actions (even bank-only), discards and repayments.
Selecting an immediate play replaces only an uncommitted hand preview. Ignore
repeat hand taps while cards move so a shifted card cannot spend another play.
Keep in-match Settings in Game menu alone to free space on the status row.
Replay controls and restricted screens keep their existing access rules.

## 2026-12-11: Observe the verifier without changing the queue

Use the optional AgentRunner lock observer, not a second journal. A heavy lock
proves occupancy only. Standalone verification reports its own final status;
a background run reports only the chunk that ran. Observer failures do not
change locking, scheduling, simulator ownership, exit status or saved results.

## 2026-12-11: Preview every hand play on the landscape iPhone table (partly superseded 2026-12-12)

For Circuit, a tap always selects rather than spending a card. One legal option,
a restriction such as a missing rent combo, a named opponent and a long list all
stay in the same right dock. Switching cards, tapping again or touching the board
cancels only an uncommitted preview. Targeting and other pending decisions still
belong to the game and cannot be dismissed this way. The one-tap rule for money
and properties remains in other layouts. See the two-turn seed 4136 UI test.

## 2026-12-11: Circuit live iPhone table and menus

A new iOS profile opens in Carbon. Existing table and card-back choices remain valid, and
all cosmetic options, including Harbor, can be selected straight away. The live preview
shows the felt and card back together, without changing property colors or match rules.
Home and room setup keep their normal phone orientation. Live phone games use Circuit
in landscape, preserving the same actions and privacy shield. School, replay and
spectator sessions keep their specialized layouts. Five-player fixture data and
the loopback-room profile are debug-only and simulator-only.

## 2026-12-11 Table School uses fixed positions and the regular table

School starts with a fresh in-memory snapshot so Retry can restore the exact same decision and practice cannot affect saves or stats. Rent and Just Say No use the existing payment and counter controls. The scripted rival uses ordinary legal moves so the explanation reflects what happened on the board.

## 2026-12-10: Keep iOS in-match Settings to device preferences

Open Settings from the game menu without leaving the table, changing the match's rules, pausing a room, or bypassing Pass & Play handoff. Match setup, developer and data controls remain in Home Settings.

## 2026-12-08: Verify shuts down only its own simulators, and keeps one with an AgentRunner lease
Other sessions share this Mac's simulators (other agents, Claude's simulator panel, Xcode). Before this, `shutdownOtherSimulators` stopped every booted simulator on the Mac, and `keepSimulatorBriefly` left a detached timer that shut the kept device down 10 minutes later even if another session had started using it. Now verify shuts a device down only if it booted it (in this run, or in an earlier run whose keep hasn't ended, recorded in `simulators-owned.json`) and no other session holds a keep lease on it. The keep is an `ar sims keep` lease. When the lease ends, AgentRunner's simulator reaper shuts the idle device down after about 10 more minutes, once nothing is using it. That is slower than the old timer, but the reaper can tell when another session is using the device. `MD_SIM_KEEP_MINUTES=0` still shuts verify's own device down at once. Without AgentRunner there is no reaper, so verify shuts it down at once. Tests: `src/test/verify-sim-ownership.test.ts`.

## 2026-12-08: Keep Daily Deal independent of New Game setup

The daily hand is a reproducible solo challenge against the easy Daily Rival on standard Classic rules, matching the native start flow. Its seed and opening hand must be independent of local match settings. The challenge target is shown on the web table only while it applies to that daily match. The live lobby puts Ready and Start Match before setup options without changing room protocol or readiness rules.

## 2026-10-31: Deck exhaustion ends the game
With no cards in the deck, the discard pile or any hand, nobody can act again. The winner is decided by complete sets, then table value, then seat order. The printed rules don't cover this; seat order keeps the result deterministic.

## 2026-10-31: Debt left over when a player can't pay carries to their next turn
When plays or cards run out during the No Mercy debt phase, the turn moves on and the debt stays. The alternative, forfeiting the debt, would let players escape it by emptying their hand.

## 2026-10-31: A property that would complete a set with two Shacks starts a new set
Each loose property may carry a Shack, but a complete set may hold only one. Refusing the play could strand the card in hand, so it starts a new physical set.

## 2026-10-31: Cards in transit when the game is won go to the discard pile
The game is over, so nobody needs them, but every card stays accounted for.

## 2026-10-31: Deck-revealing plays can't be undone; the forced draw can
Undoing Pass Go gave a free look at the deck. The start-of-turn draw stays undoable because the same cards come back and no other choice is available before it.

## 2026-10-31: Clients can't set the match seed
Deck order is hidden information. `MULTIPLAYER_ALLOW_CLIENT_SEED=true` re-enables it for test servers only.

## 2026-10-31: Lobby seats survive a dropped connection for 30 seconds
**Superseded on 2026-11-01 (see below).**

Start is blocked while a seat is inside that window, so a refresh can't lose a place in the match. It's shorter than the 90-second match window because an empty seat holds up the host. A full room can still reclaim the seat for a new player.

## 2026-10-31: Automatic rejoin depends on how the page was opened
On `/`, the app returns to a live room unless the player chose Exit. On a `/join/` link it resumes only after a refresh of the same tab, tracked in sessionStorage, because a fresh link may be for another room. Existing tests require the manual Resume in that case.

## 2026-10-31: Forget Room retires the seat at once
Forgetting a room means the player won't return, so the others shouldn't wait out the grace period. Exit Match keeps the seat and the grace period.

## 2026-10-31: Duplicate names get a suffix
A second "Ann" joins as "Ann (2)" rather than being refused, so nobody is blocked from joining.

## 2026-11-01: The production backend URL is pinned in `vercel.json`
Vercel's dashboard held a `VITE_MULTIPLAYER_API_URL` for a suspended Render service, which broke multiplayer for every player. Setting it in the build command keeps the value in the repo and overrides the dashboard. The client connects to Render directly rather than through the rewrites, because Vercel rewrites may not carry WebSockets (assumed, not tested); the server already allows any origin.

## 2026-11-01: Lobby seats are held for 90 seconds, and Start waits only 30
Sharing an invite from a phone means leaving the browser, which drops the connection, so 30 seconds could cost the host their seat. The seat now gets the full reconnect window, while Start stops waiting after 30 seconds. An absent seat is removed when the match starts.

## 2026-11-01: The iOS app is a native Swift rewrite, kept honest by recorded games
SwiftUI with a Swift engine, rather than a web wrapper or the TypeScript engine running in JavaScriptCore. Offline games stay fast, including hard bots, because iOS apps can't use a JIT for JavaScript. The cost is two engines, so `npm run traces:record` records 1,000 games from TypeScript and Swift must reproduce every state, event, prompt and legal action. A rule change fails `npm run quality` until it's re-recorded, and then `npm run ios:verify` until Swift matches. In an online room the server runs the rules, so cross-play doesn't depend on this.

## 2026-11-01: The iOS bot scores It's My Birthday as intended; the web bot still has a bug
**Superseded** by "The web bot scores It's My Birthday too" below.

The web score table's key is `birthday` but the card's kind is `its_my_birthday`, so that card scores NaN in `src/ai/heuristic.ts`. Swift uses the intended 430. The recordings mark positions where the card is legal, and the bot comparison skips them. The hard bot can't be compared move for move, because NaN reaches its simulations, so it's tested by beating the easy bot. Fixing the web bug is a separate change, and it would let the comparison cover those positions.

## 2026-11-01: The iOS app talks to rooms over HTTP and SSE, not Socket.IO
The server already supports both, and this keeps the app free of third-party packages. An open event stream doesn't count as being seen, and the server marks a seat disconnected after 20 seconds, so the app also fetches the room every 15 seconds.

## 2026-11-01: Actions are sent to rooms as exact wire text
The server decides legality by comparing `JSON.stringify` of the action, so key order matters. `Action.wireJSON` writes keys in the TypeScript order, and the recorded games check that text.

## 2026-11-01: One tap plays money and properties; anything else asks first (superseded for Circuit on 2026-12-11)
On a phone a mis-tap is easy. Unlike the web app, an action card whose only option is the Bank, a discard or a debt repayment opens the chooser even with a single option.

## 2026-11-01: iPhone is portrait only (superseded 2026-11-05)
A hand, a board and opponents don't fit a phone's landscape height at a readable card size. iPad supports every orientation.

## 2026-11-01: iOS build output stays out of the repo
The project sits on a Desktop that syncs to iCloud, which uploads build folders and offloads files until they're read. `npm run ios:verify` builds in `~/Library/Caches/MonopolyDealBuild`.

## 2026-11-01: A hard bot on iOS can move Wilds at most twice per turn
Moving a Wild costs no play. The search sometimes keeps rating it highest, which freezes the game forever (seed 65, three-player No Mercy, turn 32). The web hard bot has the same bug and freezes at the same step; that fix hasn't been made.

## 2026-11-01: The hard bot's search stops after 2.5 seconds on iOS
A five-player Forced Deal can offer over 200 moves, which took up to 6.5 seconds on a Mac. Under the limit, moves are tried in heuristic order, so running out of time only drops the weakest. Games are no longer strictly repeatable move for move, which is acceptable because the hard bot isn't compared with the web bot.

## 2026-11-01: A disconnected seat reclaims itself
The server answers `invalid_session` both for a bad token and for a seat it marked disconnected, so the app tries to reconnect before treating the seat as lost.

## 2026-11-01: Two Wilds stay short of a complete Classic set (superseded)
Eric reviewed this while playing on iOS and kept the rule. The app now says why, instead of changing it. **Superseded 2026-11-02** by the decision below.

## 2026-11-02: Only a win by someone on this device counts as your win
Wins, quick wins, the unlocks built on them, and the daily challenge used to count any finished game, so a bot beating you earned "First Win". Records now carry `viewerWon`. Online that means this seat won. Locally, any person at the device counts, including in pass-and-play, and bots don't. Older records keep counting as before, and nothing already earned is taken away. Web online games now also count toward achievements, as iOS already did.

## 2026-11-02: The table wraps onto rows
The player's piles used to scroll sideways with empty table below them. They now wrap, and scroll down only if they outgrow the space.

## 2026-11-02: A two-color Wild and an any-color Wild make a complete set
Eric hit this in a playtest and said it's valid. Classic now matches No Mercy: only a set made entirely of any-color Wilds falls short.

## 2026-11-02: Auto-Select pays from the bank first, and bots hold strong cards
Auto-Select used to prefer an exact single card, so it could hand over a property while the bank could cover the debt. It now spends the bank first, plain money before banked action cards, then cards outside complete sets, then the cheapest complete set. A banked Deal Breaker is only $5, so paying with it beats giving up properties. It still gets used when it's the only bank card. The real fix is upstream: bots and timed-out turns no longer bank a Deal Breaker, Just Say No, Sly Deal, Forced Deal or Super Sly Deal unless the hand is over the limit.

## 2026-11-02: Rent choices run from most to least, and show the amount
Eric's message said a rent card "shouldn't" show this order. The chooser wasn't sorted at the time, so that was read as a typo for "should". **Assumption, not confirmed.** To undo it, remove `orderRentChoices` (web) and `orderingRent` (iOS).

## 2026-11-02: Bots are real seats in a room
A bot added by the host is a participant that's always connected and ready, with no client holding its token. Difficulty is stored per seat, and also applies to a bot covering a dropped player, with a room default until the host picks. Hard bots on the server have a 900 ms search limit, because the room server has one thread. In turn-by-turn rooms bots move inside the request that reached them, so a whole bot turn costs one Blob save.

## 2026-11-02: A finished room works as the lobby between matches
Nobody needs a new server state: a `finished` room accepts chat, ready, settings, bots and new players, and the host's Start is a rematch. Results stay up per client until that player taps Back to Lobby, so one player leaving doesn't interrupt another's results. Someone who dropped more than 30 seconds ago, or left for good, no longer blocks the next game; they lose their seat.

## 2026-11-02: Partial piles of one color rejoin by themselves
Paying with a card can leave 2/3 and 1/3 piles, and standard cards can't be moved by hand, so a player could hold a winning table and never win. When nothing is mid-resolution, the engine moves cards from later partial piles to the first, carrying Shacks along. It skips a move that would put two Shacks on a complete set.

## 2026-11-01: The iOS hand reacts to a hold after 60 ms
Spreading starts before a tap has ended, so a touch released within 250 ms without moving still counts as a tap. Slower thresholds felt laggy on a real phone.

## 2026-11-01: The iOS hand uses a UIKit touch recognizer instead of a SwiftUI gesture
Timing on an iPhone 18 Pro Max showed SwiftUI's `DragGesture(minimumDistance: 0)` delivering a resting finger about 700 ms late, and a tap only when the finger lifted. A `UIGestureRecognizer` on the same view got touches about 17 ms after they happened. The delay's source wasn't identified. A hold now responds as soon as the finger lands, at 60 ms.

## 2026-11-01: The web bot scores It's My Birthday too
The web score table now uses the card's real kind, so the card scores 430 on both platforms. The recordings no longer mark those positions, and the bot comparison covers every position in the 200 bot games. This changes how web bots play that card.

## 2026-11-01: Recorded games replay in parallel
The replay was most of `ios:verify`'s time. It now uses half the cores, so the Mac stays usable, and took 103 seconds here against about 12 minutes before. The checks are the same.

## 2026-11-01: The web hard bot gets the same Wild limit as iOS
A hard bot may move Wilds twice per turn on both platforms. Without the limit, a game could freeze with the bot moving a Wild back and forth, because a move costs no play. This changes only the top difficulty's choices.

## 2026-11-01: Accessibility rules for the iOS app
Reduce Transparency and Increase Contrast swap Liquid Glass for solid panels, and Increase Contrast also strengthens quiet text. Menus follow any text size. The table's text stops growing at `accessibility1`, because past that the board doesn't fit a phone.

Xcode's accessibility audit now runs with the UI tests, with these exceptions, each named in `AccessibilityAuditTests.swift`:
- Text on a card is artwork that scales with the card, and holding the hand or opening a card enlarges it.
- The table skips the Dynamic Type check, because of the limit above.
- The home title's gradient and the "Draw to start" status were flagged for contrast, but both read clearly in screenshots.
- iPad skips the contrast check, because there the audit fails white labels on dark glass that pass on iPhone and read clearly in screenshots.
- Assumption: the home screen's nameless "inaccessible text" issue is the decorative hero cards. The audit gives no element for it.

## 2026-11-01: The status line uses a dark panel with a colored border
A tinted glass panel washed out the white text on your turn. A dark panel with a border in the theme's color stands out as much and stays readable.

## 2026-11-01: Invite links use the web address from the GitHub repo's homepage
Invites now carry `https://monopoly-deal-smoky.vercel.app/join/CODE` as well as the app link. The page and its room server proxy were both confirmed to answer. The earlier `monopoly-deal.vercel.app` guess belongs to another site.

## 2026-11-01: The web app's presentation follows the iOS app
The web table, cards, menus and feedback were rebuilt to match `apps/ios/App`, down to card proportions and hand gesture timings (a 60 ms hold, a 250 ms tap window). The iOS screens are now the reference for how the game looks and feels; web-only features stay, in the Game Log sheet, Settings and the results screen. Rules, the server and saves didn't change.

## 2026-11-01: Cards are drawn in CSS and fly through one component
Each card is laid out in 100 units scaled by one variable, as in `CardView.swift`. `CardFlights` measures every marked card before and after a game update and flies a copy in a layer above the table, because scrolling boards would clip a real card. At most 28 fly at once, longest first, and the rest snap. The old ghost cards stay as a soft glow ahead of the card, since tests rely on them and it reads well.

## 2026-11-01: Ask-first applies to touch on the web, and a mouse stays one click
A mis-tap is a finger problem. A touch on an action card with one option, a discard or a debt repayment opens the chooser, as on iOS. A mouse or keyboard plays it directly, which is also what the existing tests require.

## 2026-11-01: Practice is a button plus a menu on the web
**Superseded 2026-12-03** by "Home puts your table up top": Practice always asks, on both platforms.

iOS's Practice opens four options. The web's button still starts a Classic game against an easy bot at once, because a test requires that, and a small chevron beside it opens the same four options.

## 2026-11-01: Bots, the daily challenge, achievements, sound and haptics are on by default on the web
They're always available on iOS. Browsers with saved preferences get these turned on once, tracked by `monopolyDeal.iosParityDefaults.v1`, and later changes in Settings stick. iPhones get sound but no vibration, because Safari has no vibration API.

## 2026-11-01: The rounded card font is bundled
SF Rounded only exists on Apple devices, so cards and titles fall back to Nunito, a 39 KB file bundled from `@fontsource-variable/nunito`. It's a build-time dependency with no request to a font service.

## 2026-11-01: Old table copy stays in the page for existing tests
Some tests pin copy from the old layout, such as "Monopoly Deal Local" and "Premium Tabletop Match Night". It's kept as screen-reader text or in the Game Log sheet, so no test was edited. Those tests no longer prove the text is visible.

## 2026-11-01: Turn-by-turn rooms run on Vercel, with private Blob storage
Render's free tier sleeps and forgets its memory and disk, so a room that lasts for days can't live there. Six-letter room codes route to a Vercel Function at `/api/turn`, which stores each room in a private Blob and uses compare-and-swap so two players' moves can't overwrite each other. Letting clients hold the snapshot was rejected, because an offline player's stale copy would lose moves. Web push uses VAPID keys set as Vercel environment variables. Eric chose this only if it stays on free accounts. **Checked 2026-11-01:** Vercel's Blob pricing page says Hobby users "will not pay for any additional usage". Instead, Blob stops for up to 30 days once a limit is passed.

## 2026-11-01: The function is bundled and the bundle is committed
Vercel can't run this repo's extensionless and `.ts` imports, so `api/turn-rooms.source.ts` is built by esbuild into `api/turn-rooms.js`. `npm run quality` fails if the two have drifted. Run `npm run build:turn-api` after changing server or engine code it includes.

## 2026-11-01: Turn rooms are built around Blob's free limits
Hobby allows 2,000 writes and 10,000 uncached reads a month. Every move is a write, so that's about a dozen full games a month, and this limit can't be engineered away while each move saves the room. Polls were using two reads each, which would have used up the month in about 17 hours of one open app. They now read through the CDN cache, which is free on a hit and can be up to a minute old, every 30 seconds. A client reads past the cache for 15 seconds after opening a room or changing it, so your own move always shows at once. Other players' moves can take up to about 90 seconds to appear.

## 2026-11-01: Room saves take their version from `head`
The ETag on `get` was refused by `ifMatch` after a blob's first overwrite, so only a room's first update saved. The in-memory test store couldn't show this, so `npm run verify:turn-live` plays a short game against real storage. Run it after changing the store or deploying the function.

## 2026-11-01: The server is now type checked
`apps/server/src/` wasn't in any TypeScript project. A refactor moved two helpers out of `index.ts` without importing them, and any rejected move then crashed the real server. Neither lint nor the tests noticed; a browser run did. `tsconfig.node.json` now includes the server, and `src/test/server-rejected-action.test.ts` drives the real process.

## 2026-11-01: Every mode shows a turn clock
Eric asked for this. It counts up normally. Speed counts down from 45 seconds and goes red under 10, and on expiry a heuristic bot moves, with later steps at 1.5 seconds. Bots aren't timed.

## 2026-11-01: New live rooms turn bots on from the client
The server's default stays off, so existing tests and older clients see no change. The web and iOS clients set it after creating a room. Bots and Speed aren't available in turn-by-turn rooms.

## 2026-11-01: iOS turn-by-turn rooms have no push
Push needs a paid Apple developer setup. iOS checks every 30 seconds while the app is open. Web push works where the browser supports it.

## 2026-11-01: The hand never scrolls sideways
Eric approved replacing two layout tests that required the old sidebar order and a sideways-scrolling tight hand. Scrolling and hold-and-slide want the same finger movement, so the hand always overlaps its cards to fit, as on iOS. The new tests check that the table stays on screen and that touches on the hand go to its gestures.

## 2026-11-02: The repo lives at ~/Developer/monopolyDeal
iCloud offloads files on the Desktop, including `.git` objects, which stalled every tool. Eric approved moving it. The Desktop copy went to the Trash, with its one unique item saved as the local branch `archive/no-mercy-wip`.

## 2026-11-02: Replays are kept per match, for the history
A game in the history opens to its log and replay, matched by the record's id. iOS keeps 50 games, the same as its history. The web keeps 20, because localStorage is small and shared with saves. Online games fetch and save their replay as soon as they finish. A replay can show any player's hand, because the game is over.

## 2026-11-02: One agent at a time on simulators and rules
Eric plans to run agents concurrently. Tests, ports and iOS build folders are safe per worktree, but simulators and the phone are shared, and a rule change touches two engines and recorded traces. `docs/PARALLEL_WORK.md` has the working rules.


## 2026-11-02: The home screen has its own look
**Superseded 2026-12-03** by "Home puts your table up top".

Eric asked for a home screen matching a reference image: a dusk sky with a skyline, a wordmark, a gold New Game button, colored Practice, Online and Daily Challenge tiles, a Continue Playing panel and a row of four tiles. It keeps that sky whatever the table style, which still applies to every other screen. The reference's mascot isn't drawn; a fanned hand of the game's own cards stands in its place. The Online tile says "Play with friends" instead of a live player count, because nothing counts players. The web's Practice tile still starts an easy game at once, with a small corner button for the other choices, so its tests and quick start are unchanged.
## 2026-11-02: Nearby play runs on the host's phone, over Multipeer Connectivity
Eric asked for games between nearby phones with no internet. One phone hosts and runs the Swift engine, playing the part of the room server: it masks hands, the deck and other people's debt cards as `maskForViewer` does, checks every move, and keeps the turn's undo history. Multipeer Connectivity was chosen because it uses both Bluetooth and peer-to-peer Wi-Fi with no router, and encrypts the link. The Network framework's peer-to-peer option has no Bluetooth. Letting every phone run the engine on shared moves was rejected, because each phone would then hold every hand. The spec is `docs/specs/2026-11-02-nearby-play.md`.

## 2026-11-02: Nearby play is iOS only
This is an exception to "every feature ships on web and iOS". A browser can't make Bluetooth or peer-to-peer Wi-Fi connections without a server to introduce the two, and that needs the internet. Nearby games are recorded in the history as their own mode, `nearby`, which only the iOS app writes.

## 2026-11-02: A nearby table pauses for anyone away, and the host decides
A dropped phone's seat waits with no time limit, unlike an online seat, because everyone is in the same room. The host can let a bot play for that seat, and the player takes it back when their phone returns. A move made against an older board is refused, as in a room. The screen stays on during a nearby game, because a locked phone drops its link. Chat, reactions, checkpoints, spectators, Speed and best-of-three are left out: the players can talk.

## 2026-11-02: The game is played around a poker table
Eric asked for the table to look like playing around a real one. Opponents sit on the rail of an oval, and each player's sets and Bank are built on the felt in front of them, turned to face their owner, so you watch the sets grow. Face-down hands show only as a count, which says as much as card backs in less room. The seat geometry is shared in spirit between `TableLayout.swift` (in `DealStats`, the one package target the app already links that can hold unit tests) and `src/ui/table/seatLayout.ts`, with the same tests on both sides. Opponents' cards shrink as a seat fills, and their labels carry the rent once the cards are too small to show it. The hand folds into a bar on other players' turns to give the table room. Eric approved replacing the layout test that pinned the old grid areas; the new one checks the new areas, and the check that the table stays on screen is unchanged. Spec: `docs/specs/2026-11-02-poker-table.md`.

## 2026-11-04: Property cards can't be discarded at the hand limit, unless the hand holds nothing else
Eric's call: properties, wilds included, aren't thrown away. The printed rules allow any discard. When every card in hand is a property, any of them may go, because a hand of properties alone would otherwise never get under the limit and the turn would freeze. Bots follow the same rule, as they choose from the legal moves.
## 2026-11-04: Bots are named by seat, not at random (superseded below)
Eric asked for bots with names instead of "Player 2" or "Bot 1". Lifetime stats are keyed by player name, so a local bot seat always gets the same name: a random one each game would scatter one seat's record across many names. Online rooms and nearby tables give an added bot the first name on the list that nobody at the table has. A name someone typed is never replaced. "House Bot" and "Daily Rival" keep their names. Spec: `docs/specs/2026-11-04-bot-names.md`.

## 2026-11-04: Bots draw a random name each game
Supersedes the entry above: Eric doesn't want a bot's name to be the same every time. A bot seat without a name of its own is blank in setup ("Random bot name") and draws a name nobody at the table has when the game starts; online rooms and nearby tables draw one when the bot is added. A name someone typed is kept. Lifetime stats are keyed by player name, so each bot name gets its own row.

## 2026-11-05: On iPhone the game table is landscape
Supersedes "iPhone is portrait only". Eric plays card games sideways and wanted bigger, less crowded cards, so he picked screens A3 and A5 from the landscape design canvas. Opponents sit in a strip along the top, since the oval's seats need height that landscape doesn't have. Your sets and Bank, the piles and the turn button share the middle row, and the hand is about 128 pt wide, fanned along the bottom edge and hanging off it. Draw and End Turn sit at the right edge of that row, where a thumb rests, because the top of a sideways phone is the hardest place to reach. Only the table turns: menus, setup and sheets were designed upright and stay that way, so the app turns the screen when a table opens and back when it closes. A Landscape Table setting brings back the portrait poker table. On the web, a short landscape window (a phone on its side) gets the same layout, as a browser can't lock orientation. Spec: `docs/specs/2026-11-05-landscape-table.md`.
## 2026-11-05: A bot seat shows its random name as soon as it's made a bot
Refines the entry above: Eric wants the name filled in, not blank. Switching a seat to Bot fills in a random name nobody at the table has, which you can then change. Switching back to Human gives "Player N" back if the seat still has a name from the bot list, so a typed "Ada" goes too (accepted, as the simplest rule that doesn't remember who typed what). A bot seat that's cleared still draws a name when the game starts.

## 2026-11-07: iPhone UI tests wait for the table to turn sideways
After the landscape merge, seven iOS UI tests failed. None were gameplay bugs. The table opens upright and turns a moment later, and the tests tapped Draw during the turn, so the tap landed where the button had been. Tests that start a game now wait for the landscape table (`table.opponents`) before touching it. That also asserts that the iPhone table turns. The table audit measured the card areas before the turn too. Once it measured them after, it found real problems in the new layout: faint text on the board and in the opponent strip, and a status line that cut off at larger text sizes. Those were fixed in the app on iOS and web. The audit still reports "Your Bank and properties go here." as low contrast, but the screenshot it takes shows white text on a near-black pill. That label joins "Draw to start your turn." as a known misread, for contrast only.

## 2026-11-07: The history test picks the replay's second player by position
It looked for "Player 2", which no longer exists, because bots draw random names (2026-11-04). The replay's player menu now gives each entry an id, and the test checks that the menu switches to that player's hand.

## 2026-11-10: A replay retry starts at the draw step and stays separate from saved games
Retry This Turn is available on a human turn in a complete, local replay with exactly one human seat. Starting before the draw lets you revisit the full turn with the original cards, deck order, rules and bots. The retry uses its own in-memory game and pause state so it can be played to completion without replacing an active save, updating stats or advancing a series. Speed is off so the player can think through a different line. Returning to the paused replay preserves the selected move.

## 2026-11-12: Problem reports go to a private GitHub repo and are fixed on Eric's Mac
The bug button (iOS and web) posts to `/api/feedback`, which commits each report to the private repo `EricCora/monopolyDeal-feedback`. Public issues were rejected because this repo is public and reports hold screenshots. Vercel Blob was rejected because passing its free limits stops it for up to 30 days, which would take the turn rooms down too. Fixes run on the Mac, not in the cloud, because `ios:verify` and phone installs need Xcode. Eric chose on 2026-11-12 to have each fix merged, pushed to `master` and offered as a new build without asking him, so the watcher pushes for this pipeline only. Claude asks him only when a note is ambiguous or would change the rules. The watcher, not the Claude session, runs the checks and pushes, so a session can't merge work that fails `npm run quality`. The report key is therefore as sensitive as push access: it is never committed and lives only in the watcher config, Vercel, the phone build and Eric's browser. A UI test that already fails on `master` doesn't block a fix (the watcher reruns failures on `master` to tell), because otherwise one broken test would stop every iPhone fix. Details: `scripts/feedback/README.md`.

## 2026-11-12: A new build is installed only when Eric taps Install
Reinstalling closes the app, so a fix never installs mid-game on its own. The banner offers it, the game is saved first, and the new build reopens it.

## 2026-11-18: A chosen draw travels as part of the move, and the deck is shown only to the seat that asks on its turn
God mode (the table hold) sends the cards it picked inside the draw or Pass Go move, and the engine checks them. Rearranging the deck on the device instead would break undo, replays and every room, where the server deals. The room shows the pile only on request, only to the current seat, and never stores that the request happened, so other phones see nothing different. A finished room's replay log keeps the pick, because the replay needs it.

## 2026-11-18: A report that needs no change says so, instead of showing as failed
A fix session can end with `no_change` (a test report, something already working as intended, or already fixed). The app shows "No change needed" in gray, the watcher sends no notification and removes the worktree. Before this, a "Test 2" report showed as Failed, which read as something broken. Fix sessions still run as background `claude -p` sessions: the desktop app doesn't list those, and no supported way was found for the watcher to start a desktop session. Their transcripts stay in `~/.claude/projects/`, and the watcher log gives each one's resume command.
## 2026-11-18: The host sets the turn order in the lobby
Seat order is turn order, and it used to be arrival order only, so a bot added before a friend joined always played first. In the lobby before the first deal, the host can now hold a player and drag them anywhere, their own seat included. (The server also accepts it between matches; the apps don't offer it there yet.) Joiners and new bots still go to the end, ready states stay as they were, and the order lasts until the host changes it. The order travels as the full list of seat ids and is refused unless it names every seat once, so someone joining mid-drag can't be dropped. It rides on the existing `bots` route (`op: 'order'`) rather than a new route, because that route is already the host's seat management in both servers and the request router. Spec: `docs/specs/2026-11-18-lobby-turn-order.md`.
God mode (the table hold) sends the cards it picked inside the draw or Pass Go move, and the engine checks them. Rearranging the deck on the device instead would break undo, replays and every room, where the server deals. The room shows the pile only on request, only to the current seat, and never stores that the request happened, so other phones see nothing different. A finished room's replay log keeps the pick, because the replay needs it. **Superseded in part (2026-11-18, below):** every draw is now logged with its cards.

## 2026-11-18: God mode belongs to one seat, and every draw is logged the same way
Only the player who switched god mode on may be able to tell it exists. At a pass-and-play table the device is shared, so the mode records the seat that held the table (by name) and the picker opens only for that seat's draws. A mode switched on before owners were kept counts only in games with a single human seat. Replays (room, nearby and local) used to show a `pick` only on chosen draws; now every draw is logged with the cards it took, which replays to the same game, so a chosen draw looks like any other. A draw that reshuffled the discards keeps its plain form, because those cards weren't in the pile to name. The hold is now 5 seconds, and holding the hand never counts, on iOS as on the web.

## 2026-11-18: A build is offered only when it's newer, with notes, and fixes show their progress
- **Decision:** the inbox publishes the newest app change on master with the last 60 commits, and the apps offer it only when it's above their own commit (or newer by date). The New Build sheet lists fixes from Eric's reports, then other app changes. Fix sessions stream their actions, and each fixing report shows a phase and a one-line step, written at most every 30 seconds.
- **Why:** on 2026-11-18 the phone ran `132fe35` (installed from Xcode) and was offered the older `6291017`, because the check was "different", not "newer". Builds made by hand carry no date, so only a published log can place them. Builds are now offered whenever master changes app code, not only after a fix, so other sessions' work reaches the phone through Install. The step line names only the action and a file or command, so no code or output reaches the inbox. Spec: `docs/specs/2026-11-18-build-notes-and-live-progress.md`.

## 2026-11-19: Saved Games lists the game in progress
- **Decision:** when Saved Games opens from home, it shows the autosaved game in progress at the top with a Resume button, on web and iOS. The "No saved slots yet" message appears only when there's no game in progress either. Opened from inside a game, it lists only the saved slots, because that game is already open.
- **Why:** report 20261118-235940-rno7. Home's Continue Playing read the autosave, but its See All button opened Saved Games, which listed only manually saved slots, so it showed nothing. Listing the autosave there makes See All always show the game Continue Playing just offered.
## 2026-11-18: The iPhone table shows only its felt until it has turned sideways
The table asks the phone to turn when it appears, so its first frames were laid out upright and the old portrait oval flashed before the sideways layout. Eric reported this as a bug. Until the window is wide, the table now shows only its background. Turning the phone before the table opens was rejected, because the menus would turn sideways for a moment instead. If the turn hasn't come after 1.5 seconds, the upright table shows, so a refused turn can't leave an empty felt. The web has no such flash, as a browser can't turn the screen and its layout follows the window from the first frame.

## 2026-11-19: Saves delete at once with Undo, not after a dialog
- **Decision:** on Saved Games, deleting a slot or the game in progress happens immediately, and an Undo bar stays for 6 seconds. Undo puts back exactly what was removed (same id, name, dates and place). On the web the countdown waits while the pointer or focus is on the bar. On iOS it doesn't run while VoiceOver is on, and rows also delete by swiping left. The "Are you sure?" dialogs are gone.
- **Why:** Apple's guidance keeps alerts for destructive actions that can't be undone, and an undo prompt is the lighter, standard pattern for deliberate deletes. Dialogs on every delete train people to tap through them. The game in progress had no way to be removed, so an unwanted game stayed on Home until it was played out. Undo of a slot is refused, with a message, if all 5 slots have filled since. Spec: `docs/specs/2026-11-19-delete-saved-games.md`.

## 2026-11-27: Report fix sessions leave the full iOS suite to the watcher
Both real reports so far (20261118-235940-rno7, 20261127-080654-vpgu) hit the 90-minute session limit and were marked "ended without a result". vpgu had committed its fix after 23 minutes, then spent an hour rerunning flaky iPad drag UI tests that the watcher's own gate would have rerun and compared with master anyway. The kill then threw the committed work away.
- The prompt now asks the session for `npm run quality` and only the UI tests it added or changed, once, then `result.json`. The limit drops to 60 minutes.
- A session that stops without `result.json` but has commits gets one 10-minute wrap-up turn. Otherwise the report fails with the reason and the branch, not "ended without a result".
- A stop kills the session's process group, so background `xcodebuild` runs don't outlive it.

## 2026-11-28: The watcher retries what it caused, and never throws a fix's work away
- **Retries:** a report that failed for a reason the session didn't decide (out of time, crashed, a watcher error, checks that kept failing) is tried again by itself after 15 minutes, up to three times, in the same worktree and session. The phone says so. Only a `failed` the session itself wrote is final. Records from before this field are read by their summary, so the two stuck reports are picked up without resubmitting.
- **Work kept:** a report's worktree is reused, or its branch checked out again, instead of being reset to master; a branch is deleted only when master has all of it. (Before: a reply or a resume after a lost worktree reset the branch, and "no change" deleted a branch even with commits on it.)
- **Measured cause of the time-outs** (transcripts): rno7 spent 58 of its 90 minutes in `ios:verify` runs, partly waiting for another `ios_verify` process; vpgu's new drag test passed on iPhone and failed on iPad, and each `--only` run on both took 10 to 34 minutes. So the prompt also steers UI tests away from gesture timing (a button or accessibility action next to the gesture, tested through that).
- **With AgentRunner on the Mac,** `ios:verify` takes its heavy-job lock, so an iOS suite never runs alongside a hub check or another agent's; without AgentRunner nothing changes.
- **Rejected:** running the watcher's gate through AgentRunner's sandbox. The fix session itself already runs unsandboxed with auto permissions, so it would add little, and `ios:verify` can't run in the sandbox until AgentRunner's simulator user exists.
- **The gate's own limits (measured in the See All replay, 2026-11-28):** the full iOS suite took 67 minutes on iPhone and ran past the old 90-minute cap on iPad, so the gate now allows 180 minutes (reruns 120) and runs each check in its own process group, ended whole on a timeout (an `xcodebuild` had outlived its run). A check that runs out of time is an infrastructure failure, retried later as checks only; it is never sent to the session as the fix's fault. A gate that passed is reused for the same tree on the same `master` (a retry, or a dry run before the live run).
- **What a session leaves running is stopped before the gate (measured in the vpgu dry run, 2026-11-29):** the session reported "fixed" while its own background `ios:verify` was still running, and the gate's run shared that checkout's room server and build cache, so 17 DealKit tests failed that pass on their own. Now the watcher stops processes in the worktree that started after the session began and have no terminal. A shell or editor someone has open there is left alone; the first version wasn't that narrow and stopped two such shells. The prompt also asks the session to let its checks finish before reporting.

## 2026-11-29: Checks sized to the change, chosen by `npm run verify`

Partially superseded by the December 6 tiers and December 12 whole-diff policy above.
- **Decision:** one command, `npm run verify`, decides from the diff what a change needs. `quality` always; DealKit for rules, bots, multiplayer, saves and the room server; the UI tests that reach the changed code, plus a five-test smoke set, on iPhone and iPad; the whole suite on iPhone for rule changes; everything for build settings, the verification tooling and any path the rules don't know. Fix sessions, ordinary sessions and the report watcher's gate all use it. Spec: `docs/specs/2026-11-29-fast-verify.md`; measurements and tiers: `docs/verification.md`.
- **How UI tests are chosen:** the identifiers a changed view shows (`"saves.inProgress"`), or, for model code and helper views, the screens that use what changed, followed upwards; each UI test is indexed by the identifiers it and its helpers touch. Wholly new code isn't traced (its callers are in the diff). Anything it can't place escalates to the whole suite on iPhone. Checked against both real reports: See All selects its 2 tests plus smoke (6 in all); rearrange players selects the 5 New Game tests, its 2 changed tests and smoke (11).
- **The gate uses the watcher's own copy of the rules,** not the fix's: a fix doesn't choose its own checks. A change to the rules themselves runs everything.
- **No check runs twice:** a pass is recorded by tree, base and rules version, so the watcher reuses the session's own run; master's per-test results are recorded by commit, so a failure is compared with master's known result instead of rerunning master.
- **Fixes ship after these checks; the whole suite then runs on master in the background,** a chunk at a time between reports (DealKit, then six UI tests on one device), only on power and without memory pressure (AgentRunner's admission rules). A test that newly fails twice there becomes a report in the inbox, so the watcher fixes it like one from the phone, and the Mac notifies. The web deploys on push; the iPhone gets a fix only when Eric installs it, which limits what a missed regression can reach.
- **Rejected:** coverage-based test selection (needs a per-test coverage run of the whole suite to stay current, and file-level coverage of HomeView would select nearly everything); running iPhone and iPad simulators at once (8 GB: 28% free memory with one); deleting or skipping the slow game-playing UI tests (they're the only end-to-end check that every prompt has a working control); shortening the server's 20-second disconnect window for tests (with DealKit's classes in parallel it doesn't change wall time, and it's production code).

## 2026-11-29: The lobby drag test failed for three reasons, none of them drag timing
- **iPhone:** a hosted nearby table was saved in Application Support, outside the test's throwaway `-storeDirectory`. The first passing run left a reordered table; every later run tapped Continue, found a bot on top, and failed its first assertion (`"Nora, Easy Bot, Remove Nora"`) before dragging. A test run now keeps its nearby table (and guest session) in its own folder.
- **iPad:** the test's `app.tap()` (there to let the local-network alert's monitor run) taps the middle of the screen, which on the 13-inch iPad is Close Table. Its confirmation popover then swallowed the drag (seen in the run's screenshot). It now taps the top edge. The assertions are unchanged.
- **Both, once those were fixed:** the test read seats in the query's order, which isn't the screen's (a diagnostic print showed Ivy, Eric, Theo for a roster showing Eric, Ivy, Theo), and the host's row reports a frame as tall as the whole roster, so "the middle of the first row" was the second row. It now orders seats by their top edge and drops inside the top row. It passes on iPhone and iPad (2026-11-29), with the same assertions. Eric approved correcting a test when the evidence shows the test, not the app, is wrong.
- **Not fixed, noted:** the host row's accessibility frame covering the whole roster may also confuse VoiceOver's highlight.

## 2026-11-29: DealKit runs its classes in parallel; one simulator stays up for 10 minutes
- **DealKit:** `swift test --parallel`, with results read from its xUnit file (in parallel, the log names neither passes nor failures). Measured: all 147 tests in 134 s, against 327 s one after another; a run that reports no tests isn't a pass. The conformance replay already used half the cores, so it's still the longest class.
- **Simulators:** measured with one short UI test on iPhone: 129 to 200 s from a shut-down simulator, 54 s from a booted one. An idle booted simulator holds about 3.4 GB of the 8 GB (free memory 72% → 30%). So the last one stays up for 10 minutes (a session's check is followed by the gate's, or one background chunk by the next), a run starts with whichever device is booted, and only one is ever booted.
- **Rejected:** keeping simulators booted all the time (the memory), shortening the server's 20-second disconnect window for the two 30-second DealKit tests (production code, and in parallel they don't set the wall time).


## 2026-11-30: A view member can narrow checks, and duplicate invocations share a verdict

When a SwiftUI member builds a view and shows identifiers the tests recognize, select its checks and those of the child views it builds. Body, shared state and actions still select the entire view. The same See All diff went from 22 to six tests on each device. An atomic claim joins identical runs in one checkout and returns the active run's verdict. The fixer waits for the final verification result before handing off to the watcher.

## 2026-11-30: An interrupted gate keeps the finished fix and requires its regression checks

The watcher saves a pending gate before verifying a committed fix. A restart resumes checks on the kept commits. The gate requires each named background regression test to pass on the device that reported it, even if the baseline already failed it. Baseline comparisons get the baseline room server and its own dependencies so they don't exercise the candidate server.


## 2026-11-30: The report submission test taps the first line of the note

The isolated iPhone submission failed before the HTTP request. XCTest located the landscape form's multiline field, then reported that the center tap left it without keyboard focus. The test now taps inside the first line and keeps the same typing, send and cleared-note assertions.


## 2026-11-30: The watcher owns the final report gate

The rearrange-players replay lost its in-progress verification after the fix session reached its 30-minute shell limit, even though the iPhone checks had passed. The fix session now runs focused checks, commits and returns the fix to the watcher. The watcher runs the same automatic plan with its own deadline. Ordinary coding sessions still use the same verification command. A regression report's required test and device are available to both entry points.

## 2026-11-30: Room protocol and server bot code trigger cross-platform checks

The Swift room client mirrors the TypeScript protocol, and the room server imports the TypeScript bot. Edits to those inputs now select DealKit and relevant multiplayer UI checks on both simulators. The compatibility documentation remains a web quality check.


## 2026-11-30: The playthrough submits an already selected payment

On iPhone the pre-release room playthrough looked up Auto-Select 133 times and never looked up Pay. Once the payment was ready, Auto-Select still won the driver's priority check. The driver now prefers the enabled Pay button, with Auto-Select available to choose cards when payment is still disabled. A focused regression test reproduced the wrong priority before the fix.

The same release gate caught a match-history navigation failure. The failure hierarchy showed the portrait New Game screen still open after the test tapped Back. The test now waits for the game cover to dismiss and the Back button to be on the restored screen before tapping. The existing history and replay assertions stay in place.


The corrected room run showed two Auto-Select taps followed by Pay. It later stalled in a card preview after tapping coordinates from an earlier hand snapshot. The playthrough now resolves the chosen playable hand card again before tapping. The same release check showed a missed Game Log menu tap after the bank sheet closed and a delayed Hard selection. The tests now wait for those controls or states without changing what they assert.

The release check of 2026-12-01 failed `testLocalGameScreens` on iPhone, twice. Two causes, both in the test. First, it closed the bank sheet by tapping a fixed spot, but that sheet fills the sideways iPhone screen, so only a swipe down closes it (the recording showed it still open). The sheet is only reached when a bank card is visible, so earlier runs never took that branch; the corrected playthrough driver did. Second, a bot's Rent play left an Accept prompt waiting, and the game menu did not open until it was answered. The test now swipes the sheet down and checks it closed, and answers any prompt left waiting before opening the menu. What the test asserts is unchanged: the Game Log opens.
## 2026-12-01: Bots put a property where it builds a set
- **Decision:** when a bot plays a property or Wild, it scores the pile it joins: completing a set first, then the fullest open pile, then a new color. An any-color Wild starting a new color scores lowest, because it can't complete a set on its own. The hard bot drops each card's weaker placements before simulating, since its simulations only count complete sets. Under a time limit it now tries the most promising moves first and stops when time runs out, as on iOS, instead of letting an unsimulated move win on its raw score. Same on web, iOS and room servers. Not a rule change.
- **Why:** report 20261201-075959-e2q2. Every placement used to score the same, so ties went to the first color in the list, Brown. Milo (hard) put an any-color Wild alone in Brown while his Orange held a Wild Pink/Orange.
## 2026-11-27: Turn order on the local New Game screen
- **Decision:** before a local game, players and bots can be put in any turn order, as room hosts already can. On iOS you hold a player card and drag it, with the same hint as the lobbies, or use the card's turn order menu (Move Up, Move Down), which also serves VoiceOver and anyone who'd rather tap. On the web a Turn Order card under the player cards does it, the same card the room lobby uses (drag, or the arrows). Each seat's name, Human or Bot, and bot level move with it. The top seat goes first, as before.
- **Why:** Eric reported that only online and nearby lobbies let you rearrange players. This only changes setup: engine seat ids are still `p1`, `p2` and so on by position, so the rules, saves and traces are unchanged. The iOS UI test uses the menu, because synthesized drags were unreliable on the iPad simulator (the lobby drag test fails there too). The web keeps a separate card, rather than making its player cards draggable, because those cards are full of inputs and the room card already handles touch, mouse and keyboard.
## 2026-11-29: The turn order is shown as numbers, not explained
- **Decision:** lobby rows (online rooms and nearby tables, iOS; the web's Turn Order card) show each player's place as a number before their name, gold for the first. The host's rows have the standard reorder grip (≡), and the sentence "Hold a player and drag to change the turn order. The top player goes first." is gone.
- **Why:** Eric asked for the order itself to be visible instead of a blurb. The web card already numbered rows; iOS now matches. The number is hidden from VoiceOver's label and read as the row's value ("1st"), so a seat's label doesn't change when it moves, and the host gets Move Earlier and Move Later actions: the same change as a drag, without the gesture.

## 2026-12-02: Bots weigh picks, repayments, charges and Just Say No by what is at stake
Many bot choices scored the same for every option, so the first listed one won. In Eric's report e2q2 a bot repaid a debt with a Deal Breaker, played rent for Light Blue that nobody could pay, and Sly Deal took a Brown instead of the card that finished a set. Web and iOS now score these the same way:
- Sly Deal, Forced Deal and Market Crash prefer the card that best joins the bot's piles (the same placement score as property plays), plus what taking it sets the owner back. Forced Deal subtracts what giving a card costs its own pile, so a loose card goes before one from a nearly complete set. Deal Breaker takes the set with the most value. The targets of these cards are scored by the best pick each opponent offers.
- A debt is repaid with money first, cheapest first, then other actions, then properties, and a Deal Breaker, Just Say No, Sly Deal, Forced Deal, Super Sly Deal or any-color Wild last. Actions go after money because the creditor can play a received action card.
- Rent, Debt Collector, Birthday, Yoink and No Mercy Double Rent score by the dollars the payers can actually hand over: 410 plus 10 per dollar, or 150 (below banking) when nobody can pay. Classic Double Rent scores what the doubled rent would collect, but only when doubling collects more; the rent that follows gets a bonus so the doubling isn't wasted.
- Just Say No is spent only when the stake reaches $4 (a payment's suggested cards, with properties counting $3 extra), or $2 with a spare Just Say No. Deal Breaker, Repossession, Tax Collector, Tough Luck and Super Sly Deal are always blocked.
- Moving a Wild scores above Pass only when it strictly raises a board total (100 per complete set, 10 times the square of the fullest open pile, plus rent, per color), which can't cycle. Squaring the pile size makes gathering cards beat spreading them, so a lone two-color Wild joins a pile of its other color. The two-moves-a-turn cap now applies to both bots.
- The hard bot simulates only the best-scored Sly Deal, Forced Deal and Deal Breaker picks and debt repayments, since simulations can't tell those apart. On the web it now thinks for at most 2.5 s, like iOS, and the coach's hard hint for at most 2 s.
Scores never look at other players' hands.

## 2026-12-02: Turn-by-turn rooms skip requests that change nothing, and a lost room says it ended
- **Decision:** a turn-room change can report that it changed nothing, and then the server answers ok without saving, running bots or notifying anyone. Leaving mid-match without giving up the seat (Exit, Home) is the first such change. The web no longer sends that leave for an active turn room (iOS already didn't), and neither client sends typing to a turn room, which ignores it. On iOS the connection reconnects only after the app was actually in the background, not on every return to active (Control Center, a notification). When a room a seat was in turns out to be gone (`room_not_found`, `room_closed`), iOS says "This room is no longer available. Create or join a new room to continue.", the web's wording, instead of "No room has that code". Joining by code still says that. Opening the iOS Online screen pings the room server once to start waking it. The web gives up on a request after 75 seconds, clears the "unreachable" warning once a room loads, and shows iOS's "a sleeping server can take about 20 seconds to wake" hint while connecting.
- **Why:** Blob allows 2,000 writes and 10,000 uncached reads a month across every turn room. The no-op leave cost two reads and a write each time (the server-side skip also covers older clients that still send it). A typing request started 15 seconds of uncached reads on the web, and on iOS ran a fresh read at once. Each needless iOS reconnect restarted the stream and made an uncached read. After a Render restart the room really is gone, so telling a seated player the code was wrong was misleading. The health ping is one request to Render and touches no storage; Render can take about 50 seconds to wake, so the timeout sits well past that (the "20 seconds" hint text is iOS's existing wording, kept the same on both).

## 2026-12-02: The game log hides counter windows nobody used and says what $0 payments and debt cards mean
*Partly superseded on 2026-12-28: after a Just Say No, the log now says how the exchange ended instead of showing "Action resolved after counter chain."*
- **Decision:** the Game Log (web `gameLog.ts`, iOS `GameLogModel.swift`, same cases from `Fixtures/game-log-cases.json`) hides "Action resolved after counter chain." unless a Just Say No was played in that chain; then it stays, with the Just Say No icon, as do the "canceled" lines. "X paid Y $0 (reason)." reads "X had nothing to pay Y (reason).", without mentioning debt, because the event doesn't record whether a debt chip was issued. "X resolved a received debt card." reads "X kept the <card>." when the line just before is the matching repayment ("Z repaid X with <card>."); it doesn't say banked or placed, because the event doesn't record which. Otherwise lines are unchanged.
- **Why:** the engine opens a counter window for every target, so report e2q2 (a 4-player No Mercy game) had 9 resolution lines in 46 with no Just Say No played, drawn with its icon, and 3 "paid $0" lines. Only the log's wording changes: engine messages stay, because recorded traces, replays and rooms carry them.
- **Limit:** some No Mercy actions (e2q2's Yoink!) log no "played" line of their own, so the hidden resolution line was the only sign one was played; the pay line that follows still names it. The real fix is an engine event per action, which is a rule-thread change. The table's latest-event line (web `GameTableScreen.tsx`, iOS `TableView.swift`) still shows the engine's raw last message.
## 2026-12-03: An unreadable save slot leaves the other saves available
Web and iOS skip individual slots they cannot read so players can still open their healthy saves. Reading the list leaves the stored collection untouched. The next explicit save, rename or delete writes the readable slots back.

## 2026-12-03: The iOS Bank is a button with a Done control
The full funded pile opens from one accessible button. Done returns to the current turn, including when the sheet takes up the whole landscape screen.

## 2026-12-03: Payment, play choices and opponent seats show more at a glance
- **Payment:** the panel says how much is still owed, how much a pick overpays (no change is given) or that it is exact. Bank cards and property cards sit in separate groups, a property that would break a complete set is marked, and Clear empties the pick. Web and iOS.
- **Play choices:** a risky choice is tagged inside the chooser ("Big play" or "High impact"), and picking it plays it straight away, so there is no second confirmation after the chooser. Players who turned off risky-play confirmations see no tags. On the web, keys 1 to 9 pick a choice and L opens or closes the game log.
- **Checkpoints (web rooms):** the host saves, loads and deletes checkpoints in an in-app sheet instead of browser prompts, which phones handle badly.
- **Opponent seats:** each seat shows its bank total (red when empty) and a gold ring when the player is one set from winning. The last thing that happened stays visible while a bot is thinking, not only on your own turn. Web and iOS.

## 2026-12-03: Use the supplied artwork for the app icon
The iOS and web icons share the cards, houses, and cash artwork so the app is recognizable on both platforms. The web maskable icon adds room around the artwork to keep it inside launcher masks.

## 2026-12-03: The host can rename bots in a room lobby
Eric could name bots when setting up a local game but not in an online room, which felt inconsistent. The host now taps a bot's name in the room lobby's Bots list and types a new one, on iOS and the web. It works before a match and between matches, like adding and removing bots, but not mid-match, because the running game keeps the names it started with. The name is sent once, on Return or when the field loses focus, and only if it changed: each request to a turn-by-turn room is a Vercel Blob write, so sending per keystroke would eat the free monthly limit. Names stay distinct at the table, using the same " (2)" suffix as joining, and a bot can keep its own name with different capitals.
## 2026-12-03: Home puts your table up top
Eric disliked the home screen without being able to say why. The review (`docs/ux/home-redesign/research.md`) found a second app inside the app: its own plum palette, many colors and focal points, and artwork that only said the game's name. He picked this from three rounds of mockups. The spec is `docs/specs/2026-12-03-home-redesign.md`.

- **Home follows the table style,** like every other screen, with one gold button: Resume while a game is in progress, otherwise New Game.
- **The top is a felt panel:** the game in progress (public information only, because the phone is shared); else the last game once any game has finished today; else today's real daily opening hand. Daily attempts don't count towards "tried": the web counts every local game as an attempt and iOS only daily games, and a finished daily leaves a history record anyway. With the web's Daily Challenge setting off, the hand is never shown.
- **Practice always asks** which of the four games, on both platforms. The "Change" chip and the web's one-tap easy game were dropped as awkward.
- **See All folded into Saved,** which still lists the game in progress.
- **Match history saves the variant and the winner's complete set colors,** as optional fields. Older records show the recap without them.
- **Secondary text on home is full white** (row details, the panel's date and footer; seat and recap details at 92%), and the small labels use the caption style, so the iOS accessibility audit passes without exceptions. The dealt hand reads as one labeled image, because the card art's own small text failed the Dynamic Type check. The web matches.
- **Tests changed for the approved behavior:** two web practice tests tap "Classic, Easy" after Practice; one web and two iOS saved-games tests open Saved where they opened See All (`testSeeAllListsTheGameInProgress` is now `testSavedGamesListsTheGameInProgress`). Their other assertions are unchanged.


## 2026-12-05: Only the daily game counts toward the daily challenge, and history keeps who won
- **The web counted every finished local game toward the daily challenge** (attempts, best turns, completed). iOS counts only games started as the daily. The web now matches iOS. This also changes the earlier home note that "the web counts every local game as an attempt": no longer true.
- **The web's match history dropped `viewerWon` on reload,** so an old game a bot won read as your win (the fallback is "someone won"). History now keeps it. Records saved before it was tracked still use the fallback.
- **`testLocalGameScreens` answers any open prompt before tapping Bank** (approved by Eric). Its 70th automatic move could leave a "play as" sheet open on iPad, so the Bank sheet couldn't open. This is the same fix `caae813` made for the game menu. It adds a setup step and removes no check.

## 2026-12-05: Tests pin the Swift engine's clock to compare two runs
The engine stamps the game and every event with the wall clock to the millisecond, so a test that runs the same action twice and compares the states failed whenever the millisecond ticked between them (`DrawPickTests`, 4 of 20 runs). `Engine.pinnedNow` is a task-local time the engine uses when set; tests set it with `Engine.$pinnedNow.withValue`, and being task-local it can't leak into tests running in parallel. The app never sets it, so play still uses the wall clock.

## 2026-12-06: Checks matched to the kind of change (approved by Eric)

Partially superseded by the December 12 whole-diff policy for web quality, UI selection and required cases.

Spec: `docs/specs/2026-12-06-tiered-verify.md`. Measurements: `docs/verification.md`. This refines the 2026-11-29 tiers; where they differ, this entry wins.
- **A failed UI test is retried inside the same run** (`-retry-tests-on-failure -test-iterations 2`), not in a second xcodebuild run. A retry no longer pays 2 to 4 min of simulator setup. A pass that needed the retry still counts, but it is printed, kept in the run's record and added to `flaky.json` in the verify state folder, so a flaky test shows up early instead of costing a whole gate.
- **The verification tooling is checked by what it does.** A selector change runs `quality` and the plan diff: what the base rules and the new ones choose for master's last 50 commits, failing if the new rules throw or give a change no checks. A runner change also runs DealKit, one fast test and two planted failures (`RunnerSelfTests`) on each device. The planted failure must fail after a retry, and the planted flake must come back flaky. It is not the whole suite, because the background run on master can't catch a runner bug: it runs on the same runner code. Before this, 18 of 98 commits ran everything for 57 to 75 min.
- **iPad runs the smoke set on app and multiplayer changes,** plus any UI test changed in the diff and any iPad-only test the change reaches. In a week, iPad found one difference iPhone didn't, from sheet presentation, which no rule about files predicts (14 of 28 app files present sheets). The smoke set covers launch, menus, a turn, saves, a room and the hand. Everything else on iPad moves to the background run, so an iPad-only bug can reach master and be found up to one pass later (about 10 h overnight).
- **Rule changes get their own tier:** DealKit, plus smoke and the three games played to a winner on iPhone, plus any screen the change touches. Smoke runs on iPad. The other UI tests don't play the rules, which the TypeScript tests, the fuzzer and the 1,000-game Swift replay check.
- **Code the selector can't trace still runs every UI test on iPhone.** On iPad it runs smoke and the iPad-only tests. Build settings and unknown paths still run everything on both devices.
- **`testAMatchInTheHistoryOpensItsLogAndReplay` is folded into `testSpeedGameRunsItsClockThenABotMovesAndTheGameCanBeWatchedBack`** (Eric approved deleting the separate test, an exception to the 2026-11-29 rule of no deleted tests). Both played the same seeded bot game to a winner. The speed game now goes on to the history, the match detail, its replay with the second hand, and its log, with every assertion kept. Speed turns are 2 s, where the history test used 1, so the clock test is unchanged. Saves about 1.7 min a device.
- **`testLocalGameScreens` keeps playing its 70 moves** through the screen (Eric). Seeding a saved game would have stopped testing gameplay through the UI.

## 2026-12-07: Show the deciding local play before results
- Practice and pass-and-play keep the table visible through a short reveal. The public before/after board identifies the new complete set and the cards that arrived; when no set completed, the reveal names the winner without inventing a decisive set.
- The reveal lasts 1.85 seconds and can be skipped. After the decisive card lands, the full board shows all the winner’s completed physical stacks while the counter follows the rules’ distinct-color count. Reduce Motion shows the static final board immediately. It does not change scoring, saving or the results screen, and does not run when restoring a finished match. Online, Nearby and Retry Practice retain their existing flow.
- The browser card chooser sits above the selected hand card and scrolls its options in short viewports, without moving the table when focus enters or leaves the chooser.

## 2026-12-08: Keep the four UX previews independent
The web and iOS Settings screens offer four independent switches under Experience Preview: Table Scoreboard, Rent on the Table, Card Feedback, and Simpler Home. The switches default on, persist locally, and each restores only its own previous presentation when off. These are UI changes: no game rules, multiplayer protocol, save structure, or replay scoring changes. Reduce Effects and Reduce Motion still apply to motion.

### One entry for multiplayer (2026-12-08)
Play with friends is the common entry for games on separate devices. Resumable rooms go first. A single invite code field routes to the existing live or turn room using the established code format. The host chooses Play now or Take turns later. The native Nearby destination remains the only place that starts discovering local devices; the web does not advertise native Nearby play. Pass & Play stays in New Game. The independent Experience Preview preference can restore the original entry points, with no room protocol or saved-seat changes.

## 2026-12-08: Readable hands and labels on small tables
- The web and iPhone landscape tables reserve room for the whole fan's lower edges rather than letting the card names and rules text run beneath the screen. The arc and tilt stay bounded as the hand grows; existing tap, hold/inspect and drag behavior is unchanged. Draw and End Turn stay on the right.
- The narrow portrait header can use a short win condition instead of an ellipsis. The centered web player badge sizes to its contents within the table so “You” doesn't collapse to “Y…”. No game rules or saved formats changed.

## 2026-12-09: Share a winning Deal Breaker

- Web and iOS derive the highlight from the final public game-log exchange. A canceled steal, a steal that doesn't win the game, and wins by other means keep the regular results.
- The versioned URL fragment contains player names, public card faces, the counter count and the optional match timestamp. The hosting service receives the page path during navigation. Replays need no Blob writes, and the link carries neither an invite code nor seat credentials.
- Online rematch uses the existing authenticated room and ready checks. A link opens the finished match's lobby for an original seat. The device uses its saved seat to find the room by the match timestamp.

## 2026-12-28: Verification leaves readable evidence

- The verifier saves failure messages and pictures as plain files, because result bundles need Xcode to read and only the last few are kept. Eric's queue page reads them from his phone.
- Each run lists the UI tests it will do in `verification-plans/<pid>.json` until it ends, so progress has a fixed total across both devices. `activity.json` can't hold it: a run that is still waiting overwrites it. Runs with uncommitted changes now leave a result record too. Nobody can join or reuse one: it has no key.
