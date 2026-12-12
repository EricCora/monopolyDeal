#if DEBUG && targetEnvironment(simulator)
import DealEngine
import DealStats
import Foundation

/// Only available in a simulator using an isolated test save directory.
enum ClubFixture {
    static let enabled = ProcessInfo.processInfo.arguments.contains("-clubTablePreview")
        && UserDefaults.standard.integer(forKey: "seed") == 11
        && (UserDefaults.standard.string(forKey: "storeDirectory")?.hasPrefix("uitest-") == true)

    static func replay() -> (GameState, GameLog) {
        // Five-seat Classic. Replay legal picks from the web seed-11 trace, not a manufactured board.
        let names = ["You", "Riley", "Morgan", "Avery", "Jordan"]
        let seats = names.enumerated().map { index, name in
            PlayerConfig(id: "p\(index + 1)", name: name, controller: index == 0 ? .human : .bot)
        }
        var table = Engine.createGame(GameConfig(players: seats, seed: 11))
        var replay = GameLog(initial: table)
        let picks = [0, 1, 1, 7, 0, 0, 4, 6, 0, 0, 3, 9, 0, 6, 2, 8, 0, 2, 2, 6, 0, 7, 0, 11, 0, 5, 5, 7, 0, 3, 2, 19, 0, 9, 3, 10, 0, 3, 3, 6, 0, 14, 11, 13, 0, 19, 1, 22, 0, 18, 18, 19, 0, 10, 9, 10, 0, 8, 0, 8, 0, 11, 11, 13, 0, 2, 1, 26, 0, 19, 18, 28, 0, 11, 9, 11, 0, 6, 2, 12, 0, 12, 0, 13, 0, 18, 0, 27, 0, 18, 7, 29, 0, 2, 8, 11, 0, 12, 10, 13, 0, 11, 4, 17, 0, 8, 0, 24, 0, 19, 19, 29, 0, 9, 9, 11, 0, 1, 1, 21, 0, 17, 4, 13, 0, 14, 12, 23, 0, 2, 2, 24, 0, 9, 9, 11, 0, 18, 13, 24, 0]
        for (step, pick) in picks.enumerated() {
            let player = table.players[table.currentPlayerIndex].id
            let legal = Engine.getLegalActions(table, player)
            precondition(legal.indices.contains(pick), "Club fixture: illegal pick at \(step)")
            let action = legal[pick].action
            let next = Engine.applyPresentedAction(table, action)
            precondition(next.error == nil, "Club fixture: rejected move at \(step)")
            replay.actions.append(action)
            table = next.state
        }
        precondition(table.turnCount == 36 && table.currentPlayerIndex == 0 && table.pending == nil)
        precondition(table.drawPile.count == 9 && table.players.allSatisfy { Engine.countCompleteSets($0, .classic) == 1 })
        precondition(table.players[0].hand == ["its_my_birthday#1", "pass_go#6", "house#2", "rent_color#1", "double_rent#1", "yellow_1#3", "rent_red_yellow#1"])
        return (table, replay)
    }
}
#endif
