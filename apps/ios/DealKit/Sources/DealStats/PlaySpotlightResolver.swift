import CoreGraphics
import DealEngine

public struct PlaySpotlightCue: Equatable, Sendable {
    public var cardId: String
    public var playerId: PlayerId
    public var playerName: String
    public var isJustSayNo: Bool

    public init(cardId: String, playerId: PlayerId, playerName: String, isJustSayNo: Bool) {
        self.cardId = cardId
        self.playerId = playerId
        self.playerName = playerName
        self.isJustSayNo = isJustSayNo
    }
}

/// Decides whether a state transition should announce a played action card and who played it.
/// Mirrors `src/ui/table/spotlight.ts`.
public enum PlaySpotlightResolver {
    public static func resolve(
        before: GameState?,
        after: GameState,
        viewerId: PlayerId?,
        schoolCounterActor: PlayerId? = nil
    ) -> PlaySpotlightCue? {
        guard let before,
              before.createdAt == after.createdAt,
              !Engine.isGameOver(after).done,
              after.history.count > before.history.count else {
            return nil
        }

        let newEvents = Array(after.history.dropFirst(before.history.count))
        let variant = after.resolvedVariant

        // Check for a Just Say No play in the new events first (can come from a non-current player).
        if let counterEvent = newEvents.last(where: { $0.type == "counter" && $0.message.contains("played Just Say No") }) {
            let actorId = schoolCounterActor
                ?? counterChainActor(in: after)
                ?? actor(from: counterEvent, in: after.players)
            guard let actorId else { return nil }
            let jsnCard = after.discardPile.reversed().first {
                Catalog.lookup($0, variant)?.actionKind == .just_say_no
            } ?? "just_say_no"
            let name = after.players.first { $0.id == actorId }?.name ?? actorId
            return PlaySpotlightCue(cardId: jsnCard, playerId: actorId, playerName: name, isJustSayNo: true)
        }

        // Only real "action" events announce a play. Discards never announce.
        guard let actionEvent = newEvents.last(where: { $0.type == "action" }),
              let actorId = actor(from: actionEvent, in: after.players) else {
            return nil
        }

        // Do not spotlight the viewer's own non-counter action play.
        guard actorId != viewerId else { return nil }

        // A card awaiting the viewer's own counter response already appears large in front of them.
        if case .counter(let request) = after.pending, request.awaitingPlayerId == viewerId {
            return nil
        }

        guard let cardId = newActionCard(before: before, after: after, variant: variant) else {
            return nil
        }

        let name = after.players.first { $0.id == actorId }?.name ?? actorId
        return PlaySpotlightCue(cardId: cardId, playerId: actorId, playerName: name, isJustSayNo: false)
    }

    /// Card width that fits cleanly inside the open table band between header and hand.
    public static func cardWidth(wide: Bool, landscape: Bool, height: CGFloat) -> CGFloat {
        if landscape {
            // Open vertical band between header (~51 pt) and hand (~151 pt) is height - 202.
            // Reserve ~42 pt for the label pill + spacing so the card never touches either.
            let maxCardHeight = max(98, height - 244)
            return min(92, max(70, maxCardHeight / 1.4))
        }
        if wide {
            return 220
        }
        return min(190, max(110, height * 0.22))
    }

    private static func counterChainActor(in game: GameState) -> PlayerId? {
        if case .counter(let request) = game.pending, let last = request.chain.last {
            return last.playerId
        }
        return nil
    }

    private static func actor(from event: GameEvent, in players: [PlayerState]) -> PlayerId? {
        if let id = event.details?.playerId, players.contains(where: { $0.id == id }) {
            return id
        }
        if let id = event.details?.sourcePlayerId, players.contains(where: { $0.id == id }) {
            return id
        }
        // Match longest player name prefix followed by " played " to avoid substring collisions.
        let sorted = players.sorted { $0.name.count > $1.name.count }
        for player in sorted where event.message.hasPrefix("\(player.name) played") {
            return player.id
        }
        return nil
    }

    private static func newActionCard(before: GameState, after: GameState, variant: GameVariant) -> String? {
        let added = after.discardPile.dropFirst(min(before.discardPile.count, after.discardPile.count))
        if let match = added.reversed().first(where: { cardId in
            let def = Catalog.lookup(cardId, variant)
            return def?.kind == .action && def?.actionKind != .just_say_no
        }) {
            return match
        }
        // Fallback when discard pile count didn't grow (e.g., reshuffle), checking top card only
        // when we already know an action event occurred.
        if let top = after.discardPile.last, top != before.discardPile.last,
           let def = Catalog.lookup(top, variant), def.kind == .action, def.actionKind != .just_say_no {
            return top
        }
        return nil
    }
}
