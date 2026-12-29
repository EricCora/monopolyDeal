import DealEngine

/// The guided first game: short tips over an ordinary Easy practice game. Mirrors firstGame.ts.
public enum FirstGameTip: String, CaseIterable, Sendable {
    case draw, play, sets, wild, rent, end, charged

    public var text: String {
        switch self {
        case .draw: "Start every turn by drawing 2 cards. Three full sets of different colors win."
        case .play: "You have 3 plays. Tap money to bank it or a property to lay it down right away. Wilds and action cards show choices first."
        case .sets: "Each color needs its own number of properties to make a full set. A full set charges more rent and counts toward winning."
        case .wild: "A Wild counts as one of its colors. You pick the color when you play it, and can move it later on your turn."
        case .rent: "A Rent card charges for one of your colors. The more properties you have in that color, the more it asks."
        case .end: "End your turn when you are done. Unused plays are lost, and you keep at most 7 cards."
        case .charged: "A rival played on you. The table log says what changed. With Just Say No in hand you can stop such a card, and if you owe money you choose what to pay with."
        }
    }

    /// Which tip fits this moment for the player, skipping ones already read.
    public static func at(_ game: GameState, viewerId: PlayerId, seen: Set<FirstGameTip> = []) -> FirstGameTip? {
        let prompt = Engine.nextPrompt(game)
        guard !Engine.isGameOver(game).done, prompt.playerId == viewerId else { return nil }
        func fresh(_ tips: [FirstGameTip]) -> FirstGameTip? { tips.first { !seen.contains($0) } }
        switch prompt.kind {
        case .response, .payment:
            switch game.pending {
            case .counter(let request): return request.sourcePlayerId == viewerId ? nil : fresh([.charged])
            case .payment(let request): return request.sourcePlayerId == viewerId ? nil : fresh([.charged])
            default: return nil
            }
        case .draw, .main: break
        default: return nil
        }
        // An attack answered for the player is explained once they can read it.
        let robbed = game.history.contains { $0.details?.kind == "property_steal" && $0.details?.targetPlayerId == viewerId }
        var tips: [FirstGameTip] = robbed ? [.charged] : []
        if prompt.kind == .draw { return fresh(tips + [.draw]) }
        if game.turn.playsUsed == 0 { tips.append(.play) }
        let viewer = game.players.first { $0.id == viewerId }
        let cards = (viewer?.hand ?? []).map { Catalog.card($0, game.variant ?? .classic) }
        let hasProperty = PropertyColor.allCases.contains { !(viewer?.properties[$0].isEmpty ?? true) }
        if cards.contains(where: { $0.kind == .wild }) { tips.append(.wild) }
        if hasProperty && cards.contains(where: { !$0.rentColors.isEmpty }) { tips.append(.rent) }
        if hasProperty { tips.append(.sets) }
        if game.turn.playsUsed > 0 { tips.append(.end) }
        return fresh(tips)
    }

    /// Offered once, and never to someone with a game saved, in progress or finished, or an online room.
    public static func shouldOffer(offered: Bool, activeGame: Bool, savedGames: Int, finishedGames: Int, hasRoom: Bool = false) -> Bool {
        !offered && !activeGame && savedGames == 0 && finishedGames == 0 && !hasRoom
    }
}
