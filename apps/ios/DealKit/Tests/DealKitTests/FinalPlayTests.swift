import DealEngine
import DealOnline
import XCTest

final class FinalPlayTests: XCTestCase {
    func testWinningStealSharesOnlyThePublicExchange() throws {
        var game = Engine.createGame(GameConfig(players: [
            PlayerConfig(id: "p1", name: "Alex & Jo"),
            PlayerConfig(id: "p2", name: "Sam 100% 🐈"),
        ], seed: 41))
        game.turn.phase = .action
        game.players[0].properties[.brown] = lane(.brown)
        game.players[0].properties[.dark_blue] = lane(.dark_blue)
        game.players[1].properties[.utility] = lane(.utility)
        game.players[0].hand = ["deal_breaker#1", "just_say_no#1", "money_1#secret"]
        game.players[1].hand = ["just_say_no#2"]

        func play(_ type: ActionType, _ player: PlayerId, configure: (inout Action) -> Void) {
            var action = Action(type, playerId: player)
            configure(&action)
            let result = Engine.applyAction(game, action)
            XCTAssertNil(result.error)
            game = result.state
        }

        play(.play_action, "p1") { $0.cardId = "deal_breaker#1"; $0.targetPlayerId = "p2" }
        XCTAssertNil(FinalPlay(game: game))
        play(.counter_response, "p2") { $0.useJustSayNo = true; $0.cardId = "just_say_no#2" }
        play(.counter_response, "p1") { $0.useJustSayNo = true; $0.cardId = "just_say_no#1" }
        play(.counter_response, "p2") { $0.useJustSayNo = false }
        play(.deal_breaker_pick, "p1") { $0.color = .utility }

        let replay = try XCTUnwrap(FinalPlay(game: game, online: true))
        XCTAssertEqual(replay.cards, ["utility_1", "utility_1"])
        XCTAssertEqual(replay.counters, 2)
        XCTAssertEqual(replay.winningSets, 3)
        XCTAssertEqual(replay.match, game.createdAt)
        let url = try XCTUnwrap(replay.shareURL)
        XCTAssertEqual(url.path, "/final-play")
        let fragment = try XCTUnwrap(URLComponents(url: url, resolvingAgainstBaseURL: false)?.fragment)
        XCTAssertFalse(fragment.contains("secret"))
        XCTAssertFalse(fragment.contains("drawPile"))
        XCTAssertEqual(try JSONDecoder().decode(FinalPlay.self, from: Data(fragment.utf8)), replay)
    }

    private func lane(_ color: PropertyColor) -> [PropertyCardPlacement] {
        (1...2).map { PropertyCardPlacement(cardId: "\(color.rawValue)_1#\($0)", assignedColor: color, setId: "set") }
    }
}
