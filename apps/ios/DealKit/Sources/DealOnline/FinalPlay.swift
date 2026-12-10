import DealEngine
import Foundation

/// The share link contains public card faces and the final exchange, without a game snapshot.
public struct FinalPlay: Codable, Hashable, Sendable {
    public var version = 1
    public var variant: GameVariant
    public var winner: String
    public var rival: String
    public var color: PropertyColor
    public var cards: [String]
    public var counters: Int
    public var winningSets: Int
    public var match: Double?

    public init?(game: GameState, online: Bool = false) {
        guard game.turn.phase == .finished,
              let transfer = game.history.last?.details,
              transfer.kind == "property_steal", transfer.mode == "deal_breaker",
              transfer.sourcePlayerId == game.winnerId,
              let winner = game.players.first(where: { $0.id == transfer.sourcePlayerId }),
              let rival = game.players.first(where: { $0.id == transfer.targetPlayerId }),
              let cardIds = transfer.cardIds, !cardIds.isEmpty else { return nil }
        let variant = game.resolvedVariant
        let winningSets = Engine.countCompleteSets(winner, variant)
        guard winningSets >= Engine.ruleset(game).winCompleteSets,
              let color = PropertyColor.allCases.first(where: { color in
                  Engine.propertySets(winner, color, variant).contains { set in
                      Set(cardIds).isSubset(of: Set(set.entries.map(\.cardId)))
                  }
              }) else { return nil }

        var tail = game.history.dropLast()
        let resolved = tail.last?.type == "counter" && tail.last?.message == "Action resolved after counter chain."
        if resolved { tail = tail.dropLast() }
        var counters = 0
        while let event = tail.last, event.type == "counter" {
            let responder = counters.isMultiple(of: 2) ? winner : rival
            guard event.message == "\(responder.name) played Just Say No." else { return nil }
            counters += 1
            tail = tail.dropLast()
        }
        guard counters.isMultiple(of: 2), counters == 0 || resolved,
              tail.last?.type == "action",
              tail.last?.message == "\(winner.name) played Deal Breaker on \(rival.name)." else { return nil }

        self.variant = variant
        self.winner = winner.name
        self.rival = rival.name
        self.color = color
        self.cards = cardIds.map { String($0.prefix(while: { $0 != "#" })) }
        self.counters = counters
        self.winningSets = winningSets
        self.match = online ? game.createdAt : nil
    }

    public var shareURL: URL? {
        guard let data = try? JSONEncoder().encode(self),
              var url = URLComponents(url: RoomInvite.webURL.appendingPathComponent("final-play"), resolvingAgainstBaseURL: false) else { return nil }
        url.fragment = String(decoding: data, as: UTF8.self)
        return url.url
    }
}
