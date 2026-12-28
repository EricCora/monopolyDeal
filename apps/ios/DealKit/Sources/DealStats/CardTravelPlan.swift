import DealEngine

/// Where a card can be seen on the table.
public enum CardPlace: Hashable, Sendable {
    case hand(PlayerId)
    case bank(PlayerId)
    case set(PlayerId, PropertyColor)
    case discard

    public var owner: PlayerId? {
        switch self {
        case .hand(let id), .bank(let id), .set(let id, _): id
        case .discard: nil
        }
    }
}

public struct CardMove: Equatable, Sendable {
    public var cardId: String
    public var from: CardPlace
    public var to: CardPlace
    public var delay: Double

    public init(cardId: String, from: CardPlace, to: CardPlace, delay: Double = 0) {
        self.cardId = cardId
        self.from = from
        self.to = to
        self.delay = delay
    }
}

/// Which cards travelled between two states of one game. Draws and reshuffles are left
/// to the table's own animations; an Undo comes out as the same moves reversed.
public enum CardTravelPlan {
    public static let duration = 0.30
    public static let stagger = 0.08
    public static let crossFade = 0.15
    /// A bigger change than this snaps the rest into place.
    public static let limit = 12

    public static func moves(before: GameState, after: GameState, viewer: PlayerId) -> [CardMove] {
        guard before.createdAt == after.createdAt,
              before.updatedAt != after.updatedAt || before.history.count != after.history.count
        else { return [] }
        let old = places(before)
        let undrawn = Set(before.drawPile)
        var moves: [CardMove] = []
        var payments = 0
        for (cardId, to) in ordered(after) {
            var from = old[cardId]
            if from == nil {
                // A card nobody could see came out of someone's hand, unless it was drawn.
                if case .hand = to { continue }
                guard !undrawn.contains(cardId) else { continue }
                from = .hand(to.owner ?? before.players[before.currentPlayerIndex].id)
            }
            guard let from, from != to else { continue }
            // Only the viewer's hand is face up: a card entering any other one (a draw through
            // a reshuffle, an Undo, a swap) just leaves where it was.
            if case .hand(let owner) = to, owner != viewer { continue }
            var move = CardMove(cardId: cardId, from: from, to: to)
            if let payer = from.owner, let payee = to.owner, payer != payee {
                move.delay = Double(payments) * stagger
                payments += 1
            }
            moves.append(move)
        }
        return Array(moves.prefix(limit))
    }

    /// The name under which the table remembers where a place was laid out. Rivals are
    /// only ever seen as their seat.
    public static func spot(_ place: CardPlace, cardId: String, in game: GameState, viewer: PlayerId) -> String {
        switch place {
        case .discard: "discard"
        case .hand(let id): id == viewer ? "card:\(cardId)" : "seat:\(id)"
        case .bank(let id): id == viewer ? "bank:\(id)" : "seat:\(id)"
        case .set(let id, let color): id == viewer ? "set:\(id):\(lane(of: cardId, id, color, in: game))" : "seat:\(id)"
        }
    }

    /// The lane's own name, as `BoardLane.id` spells it: a color can hold several sets.
    private static func lane(of cardId: String, _ owner: PlayerId, _ color: PropertyColor, in game: GameState) -> String {
        let set = game.players.first { $0.id == owner }.flatMap { player in
            Engine.propertySets(player, color, game.resolvedVariant).first { set in set.entries.contains { $0.cardId == cardId } }
        }
        return "\(color.rawValue)-\(set?.setId ?? "")"
    }

    private static func places(_ game: GameState) -> [String: CardPlace] {
        Dictionary(ordered(game), uniquingKeysWith: { first, _ in first })
    }

    /// Every visible card and its place, in a stable order.
    private static func ordered(_ game: GameState) -> [(String, CardPlace)] {
        var all: [(String, CardPlace)] = []
        for player in game.players {
            all += player.hand.map { ($0, .hand(player.id)) }
            all += player.bank.map { ($0, .bank(player.id)) }
            for color in PropertyColor.allCases {
                all += (player.properties[color] ?? []).map { ($0.cardId, .set(player.id, color)) }
            }
        }
        all += game.discardPile.map { ($0, .discard) }
        return all
    }
}
