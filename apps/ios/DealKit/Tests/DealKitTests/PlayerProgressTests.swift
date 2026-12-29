import DealEngine
import DealStats
import XCTest

final class PlayerProgressTests: XCTestCase {
    func testProgressUsesKnownResultsAndCountsEachDayOnce() {
        let game = Engine.createGame(GameConfig(players: [
            PlayerConfig(id: "a", name: "You"), PlayerConfig(id: "b", name: "Bot", controller: .bot, botDifficulty: .hard)
        ], seed: 13))
        var match = StatsBuilder.matchRecord(game, mode: .practice, surface: .local)
        match.viewerWon = true
        XCTAssertTrue(AchievementState().applying(match).isUnlocked(.hard_win))
        var unknown = match
        unknown.viewerWon = nil
        XCTAssertFalse(AchievementState().applying(unknown).isUnlocked(.hard_win))
        match.mode = .daily_challenge
        match.practiceDifficulty = nil
        match.turnCount = 9
        let result = PlayerProgress([match, match, unknown], now: Date(timeIntervalSince1970: match.startedAt / 1000))
        XCTAssertEqual(result.dailyStreak, 1)
        XCTAssertEqual(result.wins, 2)
        XCTAssertEqual(result.week.count, 7)
        XCTAssertTrue(AchievementState().applying(match).isUnlocked(.daily_sprint))
    }
}
