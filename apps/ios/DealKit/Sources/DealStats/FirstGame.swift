import DealEngine

/// The guided first game: short tips over an ordinary Easy practice game. Mirrors firstGame.ts.
public enum FirstGameTip: String, CaseIterable, Sendable {
    case draw, play, end, charged

    public var text: String {
        switch self {
        case .draw: "Start every turn by drawing 2 cards. Three full sets of different colors win."
        case .play: "You have 3 plays. Tap a card to see its choices: bank it as money, lay it as property, or use it."
        case .end: "End your turn when you are done. Unused plays are lost, and you keep at most 7 cards."
        case .charged: "A rival played on you. Read what is at stake. Just Say No stops it. If you owe money, you choose what to pay with."
        }
    }

    /// Which tip fits this moment for the player, if any.
    public static func at(_ game: GameState, viewerId: PlayerId) -> FirstGameTip? {
        let prompt = Engine.nextPrompt(game)
        guard !Engine.isGameOver(game).done, prompt.playerId == viewerId else { return nil }
        switch prompt.kind {
        case .draw: return .draw
        case .main: return game.turn.playsUsed == 0 ? .play : .end
        case .response, .payment:
            switch game.pending {
            case .counter(let request): return request.sourcePlayerId == viewerId ? nil : .charged
            case .payment(let request): return request.sourcePlayerId == viewerId ? nil : .charged
            default: return nil
            }
        default: return nil
        }
    }

    /// Offered once, and never to someone with a game saved, in progress or finished, or an online room.
    public static func shouldOffer(offered: Bool, activeGame: Bool, savedGames: Int, finishedGames: Int, hasRoom: Bool = false) -> Bool {
        !offered && !activeGame && savedGames == 0 && finishedGames == 0 && !hasRoom
    }
}
