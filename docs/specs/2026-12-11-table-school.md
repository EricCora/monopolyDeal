# Table School first slice

**Status** Accepted for implementation.

Players can open Table School from Home and practice two fixed Classic decisions on the regular table. The rent puzzle asks them to pay $1 while keeping their complete set. The Just Say No puzzle asks them whether to stop $1 rent or save their counter for a possible Deal Breaker.

Each choice uses the local engine and shows a short explanation of the resulting board. Retry restores the same puzzle position. School attempts live in memory and have no connection to match saves, history, stats, or rooms.

## Implementation plan

1. Wire the rent puzzle from Home to the existing web and iPhone table and its payment controls. Pilot both branches and retry before extending the puzzle list.
2. Add the Just Say No puzzle using the existing counter controls and a scripted Deal Breaker follow-up resolved by the same engine.
3. Check both engines against shared scenario inputs and outcome fixtures. Check the web entry with a lightweight integration test. Hand the iPhone screen check to the coordinated Mac run.
