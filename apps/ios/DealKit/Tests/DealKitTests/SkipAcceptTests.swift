@testable import DealEngine
import DealStats
import XCTest

/// The same cases as `src/test/skip-accept.test.tsx`.
final class SkipAcceptTests: XCTestCase {
    private func attacked(hand: [String] = [], otherIsBot: Bool = true, third: Bool = false) -> GameState {
        var seats = [
            PlayerConfig(id: "p1", name: "You", controller: .human),
            PlayerConfig(id: "p2", name: "House Bot", controller: otherIsBot ? .bot : .human),
        ]
        if third { seats.append(PlayerConfig(id: "p3", name: "Ann", controller: .human)) }
        var game = Engine.createGame(GameConfig(players: seats, seed: 13))
        game.turn = .actionWindow
        game.currentPlayerIndex = 1
        game.players[1].hand = ["sly_deal#1"]
        game.players[0].hand = hand
        game.players[0].properties[.red] = [PropertyCardPlacement(cardId: "red_1#1", assignedColor: .red)]
        var play = Action(.play_action, playerId: "p2")
        play.cardId = "sly_deal#1"
        play.targetPlayerId = "p1"
        return Engine.applyAction(game, play).state
    }

    private func skip(_ game: GameState, _ viewer: PlayerId = "p1") -> Action? {
        SkipAccept.action(game, viewerId: viewer, legal: Engine.getLegalActions(game, viewer))
    }

    func testOnlyWhenEveryOtherPlayerIsABotAndAcceptingIsTheOnlyMove() {
        XCTAssertEqual(skip(attacked())?.type, .counter_response)
        XCTAssertEqual(skip(attacked())?.useJustSayNo, false)
        XCTAssertNil(skip(attacked(hand: ["just_say_no#1"])))
        XCTAssertNil(skip(attacked(otherIsBot: false)))
        XCTAssertNil(skip(attacked(third: true)))
        var school = attacked()
        school.players[1].controller = nil
        XCTAssertNil(skip(school))
        XCTAssertNil(skip(attacked(), "p2"))
    }

    func testSaysWhatHappened() throws {
        let game = attacked()
        guard case .counter(let request) = game.pending else { return XCTFail("no counter") }
        XCTAssertEqual(SkipAccept.notice(request, game: game, viewerId: "p1"), "House Bot played Sly Deal on you.")
    }
}
