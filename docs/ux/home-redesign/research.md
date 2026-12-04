# Home screen research, 2026-12-03

The mockups (HTML and images) were kept outside the repository. Round 3 was built: see `docs/specs/2026-12-03-home-redesign.md`.

Round 2: Eric leans to layout A (clean list) but found a top area with only the name boring. The felt-table layout (B) was removed.

## What is wrong today

- It is a different app. Home has its own plum dusk palette; New Game and the table use the navy table, glass panels and one gold accent.
- Too many colors: plum, maroon, red, brown, gold, blue, violet, teal (and rust for Nearby on iOS).
- Too many focal points: logo cards, two tilted plates, a card fan that overlaps the logo, sparks, skyline, tagline pill.
- Shapes disagree: a pill New Game button against the rounded rectangle "Deal the Cards"; badges hung on tile corners; a button inside the Practice tile.
- Uneven text: "Daily Challenge" shrinks below "Practice", and details wrap.
- On the web at 375 x 812, the lower part of the screen is empty while the controls sit mid-screen.

## How other apps use the top of home

| Source | Seen how | What is up there |
| --- | --- | --- |
| [Balatro mobile main menu](https://balatrowiki.org/w/Main_menu) | Screenshot viewed | A large wordmark with a playing card built into it, which the page says can be interacted with. |
| [Chess.com v4 announcement](https://www.chess.com/news/view/chesscom-v4-ios-android) | Small promo image viewed; 2022, so dated | A slim logo bar, then rows with board previews. The search summary says ratings and puzzle stats are visible at a glance. |
| [Marvel Snap case study](https://medium.com/design-bootcamp/marvels-snap-ui-ux-case-study-9f727d8f3875) | Search summary; 2022 | Season progress at the top, a swipeable image in the center. |
| [NYT Games redesign](https://techcrunch.com/2024/03/07/nyt-games-redesigned-app-boost-discovery-simplify-navigation/) | Search summary only (page blocked); 2024 | A hub of daily puzzles, with streaks and solve times tracked. Exact placement unverified. |

## Three ideas mocked on layout A (round 2)

1. Today's Deal: the daily challenge as the headline. Data exists (target, completed, attempts, best).
2. Your table: a live summary of the game in progress, public information only. A card-and-name lockup when there is none.
3. Your record: wins, games, quick wins and four achievements, from the per-device counters both platforms keep. The web hides achievements when that experimental setting is off.

## Round 3: Eric picked "Your table"

He likes the live table (2b) and found the card-and-name screen shown without a game boring. The top now falls back in this order: live table; today's real daily-challenge opening hand (daily not beaten, including a new install); last game recap (daily beaten). The recap's winning set colors are not in `MatchRecord` today. Ideas 1 and 3 from round 2 were dropped from the mockups.

Existing platform difference, not changed here: the web's daily challenge takes players and controllers from the setup screen, while iOS uses You against a Daily Rival bot. The dealt hand matches.

## Round 1 sources still relevant

| Source | Seen how | Takeaway |
| --- | --- | --- |
| [Marvel Snap UI portfolio](https://www.tiffanysmart.com/work/marvel-snap) | Text read | Cards lead the visual hierarchy. |
| [UNO! App Store listing](https://apps.apple.com/us/app/uno/id1344700142) | Search summary; menu not viewed | One Quick Play entry beside room play. |
| [Game menu guide](https://www.abratabia.com/game-ui-design/game-menus.php) | Search summary only | One obvious primary option, everything else quiet. |

Not found or not viewed: top areas in Clash Royale, Hearthstone, UNO and Monopoly GO; the rival Monopoly Deal app (Google Play returned 404). None of this is user testing.

## Principles behind layout A

1. Home uses the player's table style, like every other screen.
2. One gold button per screen: Resume when a game is in progress, otherwise New Game.
3. The game's real cards are the only artwork.
4. Frequent actions sit in the lower half.

## Not covered by the mockups

Large text sizes, iPad, landscape, motion, contrast, Practice's options sheet and error text. Nearby is iOS only. Mockups are HTML, not SwiftUI.
