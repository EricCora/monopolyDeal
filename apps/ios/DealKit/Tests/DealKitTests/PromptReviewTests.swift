import DealEngine
import DealStats
import XCTest

/// Matches the results and skip cases in `src/test/prompt-review.test.tsx`.
final class PromptReviewTests: XCTestCase {
    func testTheOnlyUnnamedHumanTakesTheSeries() {
        XCTAssertEqual(Wording.seriesHeadline(winner: "You", you: "You"), "You take the series")
        XCTAssertEqual(Wording.seriesHeadline(winner: "Player 1", you: "Player 1"), "You take the series")
        XCTAssertEqual(Wording.seriesHeadline(winner: "House Bot", you: "You"), "House Bot takes the series")
        XCTAssertNil(Wording.seriesHeadline(winner: nil, you: "You"))
    }

    func testASkippedAnswerBelongsToOneGame() {
        var first = Engine.createGame(GameConfig(players: [PlayerConfig(id: "p1", name: "You"), PlayerConfig(id: "p2", name: "Bo")], seed: 13))
        var rematch = first
        first.createdAt = 1
        rematch.createdAt = 2
        XCTAssertNotEqual(SkipAccept.key(first), SkipAccept.key(rematch))
        XCTAssertEqual(SkipAccept.key(first), SkipAccept.key(first))
    }
}
