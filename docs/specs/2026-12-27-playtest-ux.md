# Playtest improvements, December 27

Three agents played nine iPhone games. Eric approved every change below. All ship on **web and iOS** where the problem exists on that platform. If web does not have the problem, say so in the handoff instead of inventing work.

Evidence (local, not in the repo): `/Users/ericcora/Developer/reports/monopoly-playtest-2026-12-27/` with `agent1..3/REPORT.md` and `key/`.

## Limits
- No rule changes, new modes, room protocol changes or full redesign. Keep hidden information hidden: a rival's hand never appears or leaks through text, timing or a skipped prompt in games with another human.
- Keep what works: resume after a force quit, the opening deal, the human win reveal, hold-and-slide in the hand, blocked-card explanations, one-tap Rematch, the payment running total, Undo on saves.
- Touch targets at least 44 by 44 pt. Motion respects both the system Reduce Motion setting and the app's Reduce Effects. VoiceOver labels stay correct.
- Bugs: commit a failing test first, then the fix, without editing that test. Never weaken, skip or delete a test. If an existing test contradicts this spec, stop on that item and report it.

## Changes, in build order

### Lane 1: game flow
Owns `TableSession.swift`, `AppModel.swift`, `WinningPlayView.swift`, `FinalPlayView.swift`, `GameContainer.swift`, `TableMoments.swift`, sound and haptic files; `src/App.tsx`, `src/ui/table/winningPlay.ts`, web sound code.
- **B. Undo.** Take undo points only for the human's own moves, never automated ones. Undo can't reach back across a turn into a bot's moves. Undo, Reset and Coach are unavailable during bot turns. (Hit area is lane 3.)
- **D. Loss reveal.** A bot's winning move uses the existing skippable reveal (about 1.85 s): card lands, set lights, counter reaches 3. Neutral tone, no confetti or win sound. Reduce Motion gets the static final board.
- **A. Game in progress.** Starting Practice, New Game, Daily Challenge, Rematch or loading a save must not silently destroy an unfinished game. Move it to a free save slot and show an Undo bar. Ask first only when all slots are full. A finished game needs no saving.
- **21.** The turn clock stops while the game is paused.
- **20.** Show felt and card backs while the table opens. The turn clock starts after the deal.
- **19.** Distinct, restrained cues for your turn, undo and a loss. Routine bot moves are quieter. Existing sound and haptic settings still control them.

### Lane 2: prompts and choosers
Owns both `PromptPanel` files, `ChooserSheet`, `DebtBadge`, `TableRentFlow.swift`, `PlayChooser.tsx`, `src/ui/paymentSelection.ts` (read only), log wording in `GameLogModel.swift` and its web counterpart, results wording in the Stats modules.
- **C. Truthful responses.** When a rival blocks your action, say so ("House Bot blocked your Sly Deal"), for every counterable action and any depth of Just Say No chain. When you are the target, name exactly what you lose ("Takes your Red property", "Swaps your Pink for their Utility", "Takes your complete Green set").
- **F. See what the rival has.**
  - Payment: the rival's sets stay visible in a compact strip at the top of the sheet. Mark any selectable card that would complete one of their sets, with a plain warning when it is selected ("This completes their Railroad set"). Auto-Select keeps its current choices. The sheet must still fit landscape iPhone.
  - Forced Deal: show "You take" and "You give" together from the start and accept picks in either order. Both rows and their labels fit landscape iPhone without covering the only way to confirm.
  - Sly Deal and Forced Deal: under each card you could take, show your own progress in that color ("You have 2 of 3").
- **18.** Skip the Accept step when you hold no Just Say No, only if every other player is a bot. Say what happened so the loss isn't invisible.
- **22, pickers.** Shorter headlines that never truncate. Offer Cancel only where the engine can still legally take the play back; otherwise don't show one, and record why.
- **12, payment.** Clear and Auto-Select are at least 44 pt tall.
- **10. Wording.** No "Action resolved after counter chain", "1 cards", "paid You". Name property cards used to pay. Drop routine bank moves from "Momentum shift". Use "You" consistently.

### Lane 3: the table
Owns `CircuitTable.swift`, `TableView.swift`, `TableUI.swift`, `CardFeedback.swift`, the rest of `TablePieces.swift`, `LandscapeTable.swift`, `PokerTable.swift`; `GameTableScreen.tsx`, `CardFlights.tsx`, `Effects.tsx`, `tablePieces.tsx`, `HandFan.tsx`.
- **6. Announcement card.** Credit the player who really played the card. Discards are never announced as plays. The card fits inside the table and doesn't cover the hand. Reduced effects get a small static chip.
- **E. Own sets.** With six or more colors, the rent number is never shortened to dots and every set is reachable. Narrower tiles or two rows, plus a faded edge when more is hidden.
- **B, hit area.** Undo, Reset and Coach respond across a full 44 by 44 pt with visible separation from End Turn.
- **9.** With no plays left, say "No plays left" and highlight End Turn, with one gentle pulse (none under reduced motion). While discarding, say how many remain. Check whether the turn already ends itself after the last forced discard in Classic and No Mercy, and make both consistent with the engine.
- **15.** A rejected card shakes, with the message near the hand.
- **16.** Status text never overlaps itself while changing.
- **17.** Completing a set makes that set's tile glow.
- **7. Card travel.** On the default Circuit table, played cards travel from hand to destination (about 0.30 s, payments staggered 80 ms, Undo reversed). Reduced motion gets a 0.15 s cross-fade. Never delay input or bot timing noticeably.
- **12, table.** Remaining small table controls reach 44 pt.

### Lane 4: menus (second wave)
Owns `HomeView.swift`, `StatsView.swift`, `TurnOrderCard`, `ReplayView.swift`, `TableSchoolView.swift`, `EventLogSheet`; the web home, setup, rules, replay and saved games screens.
- **8.** Rules gain an "Action cards" section covering every action card in each variant. An optional first-game walkthrough is offered once, is skippable and can be reopened. Finished Table School lessons show a tick.
- **11.** "Human" never wraps to "Hu-man" at any text size supported there.
- **13.** After the daily goal's turn, say it was missed. Home shows "Tried today".
- **12, menus.** Replay, turn order and hand-picker controls reach 44 pt.
- **22, log.** The landscape game log has a Done button.

## Verification
Agents take turns on this one branch, in the order B, D, C, 6, F, A, E, then the rest by lane. Each does focused tests. A different model reviews each step. The orchestrator inspects the real screens, then runs one `npm run verify` on the final commit.
