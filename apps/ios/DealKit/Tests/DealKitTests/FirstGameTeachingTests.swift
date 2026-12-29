import DealEngine
import DealStats
import XCTest

final class FirstGameTeachingTests: XCTestCase {
    func testMoneyAndPropertyAreSaidToPlayOnOneTap() {
        let text = FirstGameTip.play.text.lowercased()
        XCTAssertTrue(text.contains("money") && text.contains("property") && text.contains("right away"))
    }

    func testAnAttackAnsweredForThePlayerIsStillExplained() {
        var game = Engine.createGame(GameConfig(players: [
            PlayerConfig(id: "p1", name: "You"), PlayerConfig(id: "p2", name: "Bot", controller: .bot),
        ], seed: 1))
        game.history.append(GameEvent(timestamp: 0, type: "sly_deal", message: "Bot stole a card.", details: GameEventDetails(
            kind: "property_steal", sourcePlayerId: "p2", targetPlayerId: "p1", cardIds: ["brown_1#1"], mode: "sly_deal")))
        XCTAssertEqual(FirstGameTip.at(game, viewerId: "p1"), .charged)
    }
}
