# Four phases of player experience improvements

**Status** Accepted by request to implement the playtest recommendations.

## Problem
Players can lose trust in hidden information, miss an important action, struggle to learn the table or lose their place between games.

## Outcome
1. Hard evaluates unknown cards fairly, develops its board and avoids pointless discards. Payments report value transferred. Joining and resuming rooms preserves the right identity. Cards and actions communicate what a tap will do.
2. Hands, sets, threats, turns and notifications remain understandable on small screens. Guided play, setup, rules and Daily retries reflect real behavior.
3. Players can practice decisions, see how a match was decided, find recent games and personal progress, and return to rooms with context.
4. Motion, optional sounds and haptics reinforce meaningful events. Personalization and sharing preserve readability, privacy and reduced motion.

## Constraints and non-goals
Confirmed: prioritize native iPhone, maintain web parity, keep v1 saves, hidden hands, local attribution, existing rules and room protocols. No publication. Assumed: build on existing replay, coach, themes and effects, with local progress and no new service. Unknown: physical haptic quality until tested on hardware.

## Plan and verification
Parallel lanes cover bots/payments, teaching/setup, multiplayer, and table usability. Integrate with results, stats, daily and effects. Commit regression tests before fixes. Check focused cases, regenerate traces and turn bundle, inspect screens and run the project verifier once on the integrated commit. Record unavailable device checks separately.

## Open questions
None.
