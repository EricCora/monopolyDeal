# Plan: home screen redesign

Spec: `docs/specs/2026-12-03-home-redesign.md`.

## 1. Data (both platforms, tests first)
- `MatchRecordV1` / `MatchRecord`: optional `variant`, `winningSets: string[]`, filled by `buildMatchRecord` / `StatsBuilder.matchRecord` from the final state (winner's `completeSetColors`). `loadMatchHistory` sanitizer keeps both.
- Panel choice, pure: `src/stats/homePanel.ts` and `DealStats/HomePanel.swift`. Order: active game -> `table`; else a record ended today -> `recap`; else daily on -> `deal`; else a last record -> `recap`; else none. "Today" is the daily challenge's local day string (export `todayDay`). Daily attempts are not used: the web counts every local game as an attempt and iOS only daily games, and a tried daily already leaves a record.
- Same module: table summary (name, hand count, bank total via `totalBankValue`, property colors held, complete sets, active seat), today's hand (`createGame` with the daily seed, seat 1), recap text ("Beat A and B", "You" reads "you" mid-sentence; "Today"/"Yesterday"/short date).

## 2. Web
- `HomeScreen.tsx`: wordmark, `HomePanel`, gold primary (Resume or New Game), quiet New Game under Resume, mode list, utility row. Practice row opens the sheet. Daily off hides the row and the deal. Achievements line and error stay. Screen-reader copy that tests pin stays. Existing aria-labels stay.
- `App.tsx`: pass the full active game state summary and history; "See stats" opens stats.
- New `src/ui/theme/home.css`; delete the home block in `menus.css`. Felt colors from the table style variables.

## 3. iOS
- `HomeView.swift` (HomeView only) and `HomeArt.swift` rewritten; `TableBackground(style:)`. Same identifiers: home.newGame, continue (the Resume button), practice, online, nearby, daily, saved, stats, rules, settings. New: home.panel, home.playDeal, home.recapStats. home.seeAll removed.
- Large text: rows and seats stack; nothing clipped.

## 4. Tests that change, and why
- Web: the two quick-practice tests gain one tap on "Classic, Easy" (approved: Practice asks first). The See All saved-games test opens "Saved Games" instead (See All removed).
- iOS: `testSeeAllListsTheGameInProgress` and `testDeletingSavesNeedsNoDialogAndUndoBringsThemBack` open `home.saved` instead of `home.seeAll`. All their assertions stay.
- New: panel-choice unit tests on both, record compatibility tests, web home states, one iOS UI test for the recap/deal switch if it can be driven cheaply, home accessibility audit unchanged.

## 5. Records and release
- DECISIONS.md: new 2026-12-03 entry; mark 2026-11-02 "The home screen has its own look" and 2026-11-01 "Practice is a button plus a menu on the web" superseded. Release notes. Keep `research.md`; move mockup generator and images out of the repo.
- Commit, `npm run verify`, screenshots, advisor, merge to `master` (rebase first, re-verify if anything came in), push, watch Vercel deploy, request the install on Eric's iPhone through the report watcher, remove the worktree.
- Not installed: Anna's phone (not one of Eric's devices) unless asked. No physical iPad is paired.
