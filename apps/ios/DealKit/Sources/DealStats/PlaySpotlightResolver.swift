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
/// Attributes from events, pending action payloads, and the acting seat — never from the discard
/// pile alone. Discards never announce a play in either Classic or No Mercy.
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
              after.history.count >= before.history.count else {
            return nil
        }

        // One room update can contain both a play and a later discard.
        let events = after.history.dropFirst(before.history.count)
        let crossedTurn = events.contains { $0.type == "turn_passed" }
        let newEvents = events.suffix(from: events.lastIndex { $0.type == "discard" || $0.type == "turn_passed" }.map { $0 + 1 } ?? events.startIndex)
        let hasNewDiscardCard = after.discardPile.count > before.discardPile.count
        guard !newEvents.isEmpty || hasNewDiscardCard else {
            return nil
        }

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

        // Discards never announce a play, regardless of card kind or variant.
        let actionEvent = newEvents.last(where: { $0.type == "action" || $0.type == "go_again" })
        // A draw can reshuffle Pass Go itself. Use the public event, never a hidden hand.
        let cardId: String
        if let added = newActionCard(before: before, after: after, variant: variant) {
            cardId = added
        } else if actionEvent?.details?.kind == "draw", actionEvent?.details?.reason == "pass_go" {
            cardId = variant == .no_mercy ? "pass_go_go_go" : "pass_go"
        } else {
            return nil
        }

        let pendingSource = pendingActionSource(in: after.pending, cardId: cardId)
        let isRealPlay = actionEvent != nil
            || pendingSource != nil
            || newEvents.contains(where: { $0.type == "heist" })

        guard isRealPlay else {
            return nil
        }

        let actingSeat = crossedTurn ? nil : beforeActingSeat(before: before, after: after)
        let actorId = pendingSource?.playerId
            ?? actionEvent.flatMap { actor(from: $0, in: after.players) }
            ?? actionEvent.flatMap { namePrefixActor(from: $0, in: after.players, preferredSeat: actingSeat) }
            ?? actingSeat
        guard let actorId else { return nil }

        // Do not spotlight the viewer's own non-counter action play.
        guard actorId != viewerId else { return nil }

        // A card awaiting the viewer's own counter response already appears large in front of them.
        if case .counter(let request) = after.pending, request.awaitingPlayerId == viewerId {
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

    private static func pendingActionSource(in pending: PendingInteraction?, cardId: String) -> (playerId: PlayerId, cardId: String)? {
        guard let pending else { return nil }
        switch pending {
        case .counter(let req) where req.actionCardId == cardId:
            return (req.sourcePlayerId, req.actionCardId)
        case .payment(let req) where req.actionCardId == cardId:
            return (req.sourcePlayerId, req.actionCardId)
        case .rent(let req) where req.actionCardId == cardId:
            return (req.sourcePlayerId, req.actionCardId)
        case .slyDeal(let req) where req.actionCardId == cardId:
            return (req.sourcePlayerId, req.actionCardId)
        case .forcedDeal(let req) where req.actionCardId == cardId:
            return (req.sourcePlayerId, req.actionCardId)
        case .dealBreaker(let req) where req.actionCardId == cardId:
            return (req.sourcePlayerId, req.actionCardId)
        case .noMercy(let req) where req.actionCardId == cardId:
            return (req.sourcePlayerId, req.actionCardId)
        default:
            return nil
        }
    }

    private static func beforeActingSeat(before: GameState, after: GameState) -> PlayerId? {
        guard before.players.indices.contains(before.currentPlayerIndex) else { return nil }
        let id = before.players[before.currentPlayerIndex].id
        return after.players.contains(where: { $0.id == id }) ? id : nil
    }

    private static func actor(from event: GameEvent, in players: [PlayerState]) -> PlayerId? {
        if let id = event.details?.playerId, players.contains(where: { $0.id == id }) {
            return id
        }
        if let id = event.details?.sourcePlayerId, players.contains(where: { $0.id == id }) {
            return id
        }
        return nil
    }

    private static func namePrefixActor(from event: GameEvent, in players: [PlayerState], preferredSeat: PlayerId? = nil) -> PlayerId? {
        let sorted = players.sorted { $0.name.count > $1.name.count }
        guard let matchedName = sorted.first(where: {
            event.message.hasPrefix("\($0.name) played") || event.message.hasPrefix("\($0.name) gets another turn")
        })?.name else { return nil }
        let matches = players.filter { $0.name == matchedName }
        if matches.count > 1, let preferredSeat, matches.contains(where: { $0.id == preferredSeat }) {
            return preferredSeat
        }
        return matches.count == 1 ? matches.first?.id : nil
    }

    private static func newActionCard(before: GameState, after: GameState, variant: GameVariant) -> String? {
        let added = after.discardPile.dropFirst(min(before.discardPile.count, after.discardPile.count))
        if let match = added.reversed().first(where: { cardId in
            let def = Catalog.lookup(cardId, variant)
            return def?.kind == .action && def?.actionKind != .just_say_no
        }) {
            return match
        }
        if let top = after.discardPile.last, top != before.discardPile.last,
           let def = Catalog.lookup(top, variant), def.kind == .action, def.actionKind != .just_say_no {
            return top
        }
        return nil
    }
}
