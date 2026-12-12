# Multiplayer Protocol Compatibility Notes

Scope: contracts in `packages/shared/multiplayer.ts` and client mirror types in `src/network/multiplayerTypes.ts`.

## Compatibility policy

1. Additive fields are preferred.
2. Never remove or rename wire fields without a documented migration path.
3. Keep server responses backward-compatible for older clients where practical.
4. Error codes are API contracts; avoid semantic drift in existing codes.

## Change checklist

- Update shared contract types in `packages/shared/multiplayer.ts` first.
- Mirror changes in `src/network/multiplayerTypes.ts`.
- Update server serializer/endpoint responses in `apps/server/src/index.ts` + `apps/server/src/gameService.ts`.
- Add or update client parsing tests in `src/test/multiplayer-client.test.ts`.
- Add or update room-service behavior tests in `src/test/multiplayer-room-service.test.ts`.

## Revisioning rules

- `revision` increments on every mutating room operation.
- Client mutations should include `expectedRevision`.
- `revision_conflict` must not mutate room state.

## Recovery rules

- Clients should refresh room state on `revision_conflict`.
- Stale/expired sessions should be explicitly cleared with user-facing recovery notice.

## Room options, spectators, series and turn-by-turn rooms (2026-11-01)

Additive only. `MultiplayerRoomView` gains the optional `role`, `options`, `turnClock`, `series`, `botSeatIds`, `spectatorCount`, `turnBased` and `replayAvailable`. New routes are `options`, `watch` and `replay`, plus the socket command `mp:cmd:options`. A room behaves as before unless its options are set. Six-letter room codes are turn-by-turn rooms, served under `/api/turn` on the website, with `push` and `turn-config` added there. Spectator ids start with `s`; spectators and turn rooms use plain requests only.

## Bot seats and the room between matches (2026-11-02)

Additive. Player summaries gain optional `isBot` and `botDifficulty`, and room options gain `botDifficulty`. A new `bots` route takes `op` (`add`, `remove` or `difficulty`), `difficulty` and `targetSeatId`. The target can't be called `seatId`, because the server reads that as the caller's identity. `join`, `variant` and options now also work while a room is `finished`. Game state's players carry `controller: 'bot'` for bot seats, which older clients already understand.


## Chosen draws (2026-11-18)

Additive. `draw_cards`, and `play_action` with a Pass Go, take an optional `pick`: card ids the draw takes from the pile first. The engine checks them, so legality matching ignores `pick`. The `state` route takes an optional `revealDeck=1`, which shows the draw pile only to the seat whose turn it is. Nearby play adds the guest message `peekDeck` and the host reply `deck`. Older clients never send either.

## Turn order (2026-11-18)

Additive. The `bots` route takes `op: 'order'` with `seatOrder`, every seat id in the new turn order. Host only, refused while a match is in progress, and refused with `seat_order_mismatch` unless it names each seat exactly once. Older clients never send it, and the player list they already read simply arrives in the new order.

## Renaming a bot (2026-12-03)

Additive. The `bots` route takes `op: 'rename'` with `targetSeatId` and `name`. Host only, bot seats only, and refused while a match is in progress. The server trims the name to 28 characters, refuses a blank one with `invalid_payload`, and adds " (2)" and so on if another seat already has it. Older clients never send it and see the new name in the player list they already read.

## Renaming your seat (2026-12-12)

Additive. POST `name` on live and turn rooms with the caller's existing identity, `name`, and `expectedRevision`. No target seat. Identical names are no-ops. The server trims to 28 UTF-16 units, rejects blank names and disambiguates collisions as on join. The next room view supplies the authoritative name. Allowed only in the lobby or between games; previously dealt names remain in the completed game state. Older clients need no new fields.
