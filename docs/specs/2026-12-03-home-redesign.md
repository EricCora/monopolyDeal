# Home screen redesign: your table up top

**Status:** Accepted (Eric, 2026-12-03: "go with your recommendations", work autonomously)

## Problem
Home looks like a different app: its own plum dusk palette, eight colors, several focal points and mismatched shapes. Its top is artwork that says only the game's name. Mockups and research: `docs/ux/home-redesign/research.md`.

## Outcome
On web and iOS:
- Home uses the player's table style and has one gold button: **Resume game** when a game is in progress, otherwise **New Game**.
- Under a small wordmark, a felt panel shows the first that applies:
  1. **Your table** (a game is in progress): each seat's name, hand count, bank total, property colors and complete sets, with the active player marked. Two to five players fit.
  2. **Today's deal**: today's real daily-challenge opening hand for the first seat, with the turn target and "Play this hand". Shown until a game (the daily or any other) has finished today.
  3. **Last game**: winner, who they beat, turns, variant, the winner's complete set colors, date and "See stats".
- Then one list (Practice, Online, Nearby on iOS, Daily Challenge) that is the same in every state, and a row of Saved, Stats, Rules and Settings.
- Practice always opens the four choices (Classic or No Mercy, Easy or Hard).
- Saved opens Saved Games, which lists the game in progress. "See All" is gone.

## Constraints
- Confirmed: the panel shows public information only. Never a hand from the game in progress.
- Confirmed: new history fields (`variant`, `winningSets`) are optional. Older records and older builds keep working; old records show the recap without them.
- Confirmed: no rule, bot, protocol or server change. No new network requests.
- Confirmed: motion (the deal-in) is off with Reduce Motion or Reduced Effects.
- Confirmed: tests change only where the approved behavior changes (Practice asks first, See All is gone). No assertion is dropped without an equivalent.
- Assumed: Daily Challenge off (web experimental setting) hides today's deal; the recap shows if there is history, else no panel.

## Non-goals
Changing other screens, the daily challenge's own rules or players, the web/iOS difference in daily seat names, or adding Nearby to the web.

## Approach
One pure "which panel" function per platform with matching tests (`src/stats/`, `DealStats`). New web component and stylesheet; the old home CSS and artwork go. iOS rewrites `HomeView` and `HomeArt`.

## Verification
- Unit tests for the panel choice, the new record fields (including old records) and, on the web, the home screen in each state.
- `npm run verify` on the committed branch (quality, DealKit, targeted and smoke UI tests on iPhone and iPad).
- Screenshots of the three states on web (phone width) and in the iOS simulator, plus five players and a large text size.
- Not coverable here: how it feels on the phone in hand.

## Open questions
None.
