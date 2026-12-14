# Finished replay review runtime

**Status** Implemented. [Runtime and test guide](../game-review/integration.md)
and [engine contract](../game-review/contract.md).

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
- Supported sources. Use the recorded single-human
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
immutability and bundle freshness. Measure first and repeat lookups. Check
the landscape fixture in the verifier and inspect the whole rendered frame,
including the rightmost controls. Numerical acceptance is separate: the
[qualification report](../game-review/validation.md) must support the
specific mode before displaying a model probability or score.

## Deliberate scope

Review does not operate on active games or infer other players’ private
decisions. It never precomputes results during ordinary play, changes
stats or persists simulated alternatives. Index zero is the opening
position, a payment at index 27 precedes action 28, and a terminal position
is a known fact rather than another forecast.
