# Play It Again · decision practice

Goal: let the solo player answer "what if I'd paid differently?" without undoing a finished game. Both clients use the normal local table. No engine, network or online protocol changes.

| Contract | Checks |
| --- | --- |
| A completed local history record and a compatible, replayable deal with exactly one human | Reject Daily, room, shared, mismatched, partial, redacted and invalid deals. Existing viewing remains available wherever safe. |
| Take over at a real choice, including an opponent's Double Rent | Select a human prompt before its action; use that exact hand, remaining ordered deck, pending chain and rules. No recorded future actions or deck picker in practice. |
| Never touch official results | Isolated, untimed bot match; no save, competitive stats, daily, series, growth or achievements. Preserve any active save and the original replay. Keep only the latest completed alternate result under its source in History. |
| Playable on a phone | One replay entry opens a scrollable decision timeline, focused on a meaningful move. Make the practice status, exit, retry and original result clear, including in landscape. |

Plan: add mirrored decision indexing and a compact, bounded practice-result sidecar; integrate into both replay / table / History flows; exercise a real deterministic bot game with opposite outcomes, isolation checks and phone recording, then use the committed verification gate. Existing “Retry This Turn” remains a quick draw-step shortcut. No production fixture or deployment.
