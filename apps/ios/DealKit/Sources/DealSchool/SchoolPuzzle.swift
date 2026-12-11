import DealEngine
import Foundation

public enum SchoolPuzzle: String, CaseIterable, Identifiable, Decodable, Sendable {
    case rent

    public var id: String { rawValue }
    public var title: String { scenario.title }
    public var instruction: String { scenario.instruction }
    public static let viewerId = "you"
    private static let rivalId = "rival"

    private struct Scenario: Decodable, Sendable {
        let title: String
        let instruction: String
        let rivalHand: [String]
        let yourHand: [String]
        let keptSet: String
        let lostSet: String
    }

    private static let scenarios: [String: Scenario] = {
        guard let url = Bundle.module.url(forResource: "scenarios", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let scenarios = try? JSONDecoder().decode([String: Scenario].self, from: data) else {
            preconditionFailure("Could not load the bundled Table School scenarios")
        }
        return scenarios
    }()

    private var scenario: Scenario {
        guard let scenario = Self.scenarios[rawValue] else { preconditionFailure("Missing Table School scenario \(rawValue)") }
        return scenario
    }

    public func opening() -> GameState {
        var board = Engine.createGame(GameConfig(players: [
            PlayerConfig(id: Self.rivalId, name: "Rival"),
            PlayerConfig(id: Self.viewerId, name: "You"),
        ], seed: 1))
        let allCards = board.drawPile + board.players.flatMap(\.hand)
        let brown = ["brown_1#1", "brown_1#2"]
        let lightBlue = "light_blue_1#1"
        let bank = ["money_1#1"]
        board.players[0].hand = scenario.rivalHand
        board.players[0].properties[.light_blue] = [PropertyCardPlacement(cardId: lightBlue, assignedColor: .light_blue)]
        board.players[1].hand = scenario.yourHand
        board.players[1].bank = bank
        board.players[1].properties[.brown] = brown.map { PropertyCardPlacement(cardId: $0, assignedColor: .brown) }
        let used = Set(scenario.rivalHand + scenario.yourHand + bank + brown + [lightBlue])
        board.drawPile = allCards.filter { !used.contains($0) }.sorted()
        board.turn = .actionWindow

        var rent = Action(.play_action, playerId: Self.rivalId)
        rent.cardId = "rent_brown_light_blue#1"
        rent.color = .light_blue
        let requested = Engine.applyAction(board, rent)
        precondition(requested.error == nil, "Invalid Table School rent play")
        var allow = Action(.counter_response, playerId: Self.viewerId)
        allow.useJustSayNo = false
        let opened = Engine.applyAction(requested.state, allow)
        precondition(opened.error == nil, "Invalid Table School opening")
        var game = opened.state
        game.createdAt = 0
        game.updatedAt = 0
        for index in game.history.indices { game.history[index].timestamp = 0 }
        return game
    }

    public enum Choice {
        case resolved(GameState, why: String)
        case rejected(String)
    }

    public func choose(_ action: Action, in game: GameState) -> Choice? {
        guard action.playerId == Self.viewerId, action.type == .pay_request, case .payment? = game.pending else { return nil }
        let result = Engine.applyAction(game, action)
        if let error = result.error { return .rejected(error.message) }
        let keptSet = Engine.countCompleteSets(result.state.players[1], .classic) > 0
        return .resolved(result.state, why: keptSet ? scenario.keptSet : scenario.lostSet)
    }
}
