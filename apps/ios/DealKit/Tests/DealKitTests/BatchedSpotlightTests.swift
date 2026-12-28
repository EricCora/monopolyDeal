import DealEngine
import DealStats
import XCTest

final class BatchedSpotlightTests: XCTestCase {
    func testNeverBorrowActorAcrossTurns() {
        let seats = ["A", "B", "C"].map { PlayerConfig(id: $0, name: $0, controller: .bot) }
        var before = Engine.createGame(GameConfig(players: seats, seed: 42, variant: .no_mercy))
        before.turn = .actionWindow
        before.currentPlayerIndex = 0
        before.players[0].hand = ["pass_go_go_go#1"]
        before.players[0].bank = ["money_5#1"]
        before.players[1].hand = ["heist#1"]
        var play = Action(.play_action, playerId: "A")
        play.cardId = "pass_go_go_go#1"
        var heist = Action(.play_action, playerId: "B")
        heist.cardId = "heist#1"
        var after = before
        for action in [play, Action(.pass_turn, playerId: "A"), Action(.draw_cards, playerId: "B"), heist] {
            let result = Engine.applyAction(after, action)
            XCTAssertNil(result.error)
            after = result.state
        }
        XCTAssertEqual(PlaySpotlightResolver.resolve(before: before, after: after, viewerId: "C")?.playerId, "B")
        after.pending = nil
        XCTAssertNil(PlaySpotlightResolver.resolve(before: before, after: after, viewerId: "C"))
    }
}
