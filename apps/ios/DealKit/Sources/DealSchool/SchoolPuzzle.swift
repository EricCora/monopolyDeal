import DealEngine
import Foundation

public enum SchoolPuzzle: String, CaseIterable, Identifiable, Decodable, Sendable {
    case rent, justSayNo

    public var id: String { rawValue }
    public var title: String { scenario.title }
    public var tableTitle: String { scenario.tableTitle }
    public var instruction: String { scenario.instruction }
    public static let viewerId = "you"
    private static let rivalId = "rival"
    private static let bankCard = "money_1#1"
    private static let rentCard = "rent_brown_light_blue#1"

    private struct Scenario: Decodable, Sendable {
        let title: String
        let tableTitle: String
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
        let bank = [Self.bankCard]
        board.players[0].hand = scenario.rivalHand
        board.players[0].properties[.light_blue] = [PropertyCardPlacement(cardId: lightBlue, assignedColor: .light_blue)]
        board.players[1].hand = scenario.yourHand
        board.players[1].bank = bank
        board.players[1].properties[.brown] = brown.map { PropertyCardPlacement(cardId: $0, assignedColor: .brown) }
        let used = Set(scenario.rivalHand + scenario.yourHand + bank + brown + [lightBlue])
        board.drawPile = allCards.filter { !used.contains($0) }.sorted()
        board.turn = .actionWindow

        let rent = Self.scriptedMove(in: board) { $0.type == .play_action && $0.cardId == Self.rentCard && $0.color == .light_blue }
        var game = self == .rent ? Self.scriptedMove(in: rent, matching: Self.accept) : rent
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
        guard action.playerId == Self.viewerId else { return nil }
        switch self {
        case .rent:
            guard action.type == .pay_request, case .payment? = game.pending else { return nil }
        case .justSayNo:
            guard action.type == .counter_response, case .counter(let request)? = game.pending,
                  request.actionCardId == Self.rentCard,
                  Engine.getLegalActions(game, Self.viewerId).contains(where: { $0.action == action }) else { return nil }
        }
        let result = Engine.applyAction(game, action)
        if let error = result.error { return .rejected(error.message) }
        let resolved = self == .justSayNo ? Self.finishCounterPuzzle(result.state, spentCounter: action.useJustSayNo == true) : result.state
        let keptSet = Engine.countCompleteSets(resolved.players[1], .classic) > 0
        return .resolved(resolved, why: keptSet ? scenario.keptSet : scenario.lostSet)
    }

    private static func finishCounterPuzzle(_ game: GameState, spentCounter: Bool) -> GameState {
        let afterRent = spentCounter
            ? scriptedMove(in: game, matching: accept)
            : scriptedMove(in: game) { $0.type == .pay_request && $0.cards == [bankCard] }
        let attack = scriptedMove(in: afterRent) {
            $0.type == .play_action && $0.cardId == "deal_breaker#1" && $0.targetPlayerId == viewerId
        }
        if spentCounter {
            let allowed = scriptedMove(in: attack, matching: accept)
            return scriptedMove(in: allowed) { $0.type == .deal_breaker_pick && $0.color == .brown }
        }
        let countered = scriptedMove(in: attack) { $0.type == .counter_response && $0.useJustSayNo == true }
        return scriptedMove(in: countered, matching: accept)
    }

    private static func accept(_ action: Action) -> Bool {
        action.type == .counter_response && action.useJustSayNo != true
    }

    private static func scriptedMove(in game: GameState, matching matches: (Action) -> Bool) -> GameState {
        let player = Engine.nextPrompt(game).playerId
        guard let move = Engine.getLegalActions(game, player).first(where: { matches($0.action) }) else {
            preconditionFailure("Missing Table School scripted move")
        }
        let result = Engine.applyAction(game, move.action)
        precondition(result.error == nil, "Invalid Table School scripted move")
        return result.state
    }
}
