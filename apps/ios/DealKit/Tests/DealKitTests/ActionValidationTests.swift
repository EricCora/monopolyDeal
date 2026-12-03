import XCTest
@testable import DealEngine

final class ActionValidationTests: XCTestCase {
    func testUnknownCardPlaysLeaveTheGameIntact() {
        let players = [PlayerConfig(id: "p1", name: "Ann"), PlayerConfig(id: "p2", name: "Bo")]
        var state = Engine.createGame(GameConfig(players: players, seed: 42))
        state.turn.phase = .action

        for type in [ActionType.play_to_bank, .play_property, .play_action] {
            let action = Action(type, playerId: "p1").with {
                $0.cardId = "unknown_card#1"
                if type == .play_property { $0.color = .brown }
            }
            let result = Engine.applyAction(state, action)
            XCTAssertEqual(result.error?.code, .invalid_action, "\(type)")
            XCTAssertEqual(result.state, state, "\(type)")
            XCTAssertTrue(result.events.isEmpty, "\(type)")
        }
    }
}
