import DealEngine
import Foundation

/// One-goal practice boards, shared with the web through lessons.json.
public struct SchoolLesson: Identifiable, Decodable, Sendable {
    public let id: String
    public let title: String
    public let instruction: String
    private let variant: GameVariant?
    private let debt: Bool?
    private let hand: [String]
    private let table: [String: [String]]
    private let rivalTable: [String: [String]]?
    private let rivalBank: [String]?
    private let sets: Int?
    private let bank: Int?
    private let success: String
    private let missed: String

    public static let all: [SchoolLesson] = {
        guard let url = Bundle.module.url(forResource: "lessons", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let lessons = try? JSONDecoder().decode([SchoolLesson].self, from: data) else {
            preconditionFailure("Could not load the bundled Table School lessons")
        }
        return lessons
    }()

    public enum Outcome {
        /// The play still has a choice to make.
        case playing(GameState)
        case finished(GameState, succeeded: Bool, why: String)
        case rejected(String)
    }

    public func opening() -> GameState {
        var board = Engine.createGame(GameConfig(players: [
            PlayerConfig(id: "rival", name: "Rival"),
            PlayerConfig(id: SchoolPuzzle.viewerId, name: "You"),
        ], seed: 1, variant: variant ?? .classic))
        let allCards = board.drawPile + board.players.flatMap(\.hand)
        var used = Set(hand + (rivalBank ?? []))
        board.players[0].hand = []
        board.players[0].bank = rivalBank ?? []
        board.players[1].hand = hand
        board.players[1].bank = []
        for (index, lanes) in [(0, rivalTable ?? [:]), (1, table)] {
            for (name, cards) in lanes {
                guard let color = PropertyColor(rawValue: name) else { preconditionFailure("Unknown lesson color \(name)") }
                board.players[index].properties[color] = cards.map { PropertyCardPlacement(cardId: $0, assignedColor: color) }
                used.formUnion(cards)
            }
        }
        board.drawPile = allCards.filter { !used.contains($0) }.sorted()
        board.currentPlayerIndex = 1
        board.turn = .actionWindow
        board.createdAt = 0
        board.updatedAt = 0
        return board
    }

    public func choose(_ action: Action, in game: GameState) -> Outcome? {
        guard action.playerId == SchoolPuzzle.viewerId else { return nil }
        let result = Engine.applyAction(game, action)
        if let error = result.error { return .rejected(error.message) }
        var next = result.state
        // The rival takes every play without a counter.
        for _ in 0..<8 where !Engine.isGameOver(next).done && next.pending != nil {
            let player = Engine.nextPrompt(next).playerId
            if player == SchoolPuzzle.viewerId { return .playing(next) }
            let moves = Engine.getLegalActions(next, player).map(\.action)
            guard let move = moves.first(where: { $0.type == .counter_response && $0.useJustSayNo != true }) ?? moves.first else { break }
            let reply = Engine.applyAction(next, move)
            if let error = reply.error { return .rejected(error.message) }
            next = reply.state
        }
        let you = next.players[1]
        let collected = you.bank.reduce(0) { $0 + Catalog.card($1, next.resolvedVariant).value }
        let succeeded = (debt != true || next.players[0].debts?.isEmpty == false) && Engine.countCompleteSets(you, next.resolvedVariant) >= (sets ?? 0) && collected >= (bank ?? 0)
        return .finished(next, succeeded: succeeded, why: succeeded ? success : missed)
    }
}
