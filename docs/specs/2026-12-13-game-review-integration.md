# Finished replay review runtime

**Status** Implementation requested. Engine and presentation contracts pending.

## Problem and outcome

An optional Review Match needs the same numbers on both platforms. A scrub
can arrive during a calculation. Showing the previous result on the next card
would mislead the player, especially on another player's turn.

## Constraints

- Confirmed. Only accept finished recordings and their matching results.
  Keep computation local, off the UI thread, opt-in and separate from gameplay,
  persistence, network clients, Settings and practice results.
- Confirmed. Carry known-before and revealed-after estimates, sample counts,
  intervals, method and paired comparison separately. Never invent a number.
- Assumed pending the engine contract. Start with the recorded single-human
  games supported by Play It Again. A position indexes the action about to be
  taken. A payment can belong to the player during a bot's turn.

## Approach

Run a single versioned TypeScript evaluator in a dedicated web worker and
an isolated JavaScriptCore context on a native serial queue. Pass bounded
JSON as data. Reuse results only inside one review. Prioritize the current
decision, ignore stale completions and release resources on close. The
existing native engine still runs the game and practice.

## Verification

Compare the same completed deals through the worker and bundled runtime,
including a real payment and consecutive plays. Reject incomplete, mismatched,
oversized and malformed inputs. Check cancellation, rapid scrubbing, replay
immutability and bundle freshness. Measure first and repeat lookups. Root
coordinates the full verifier, on-device landscape measurements, numerical
acceptance and the video through practice. These are separate release gates.

## Open questions

Engine owns the final report schema and sample budgets. Product owns the
presentation and entry points. This lane owns adapters, packaging and tests.
