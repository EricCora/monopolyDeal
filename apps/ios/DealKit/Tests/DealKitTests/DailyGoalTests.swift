import DealStats
import XCTest

final class DailyGoalTests: XCTestCase {
    private let day = "2026-12-27"
    private var noon: Date {
        Calendar.current.date(from: DateComponents(year: 2026, month: 12, day: 27, hour: 12))!
    }

    func testTheLineSaysMissedOnlyAfterTheTargetTurn() {
        let challenge = DailyChallenge(day: day)
        XCTAssertEqual(challenge.goalLine(turn: challenge.targetTurns), "Win by turn \(challenge.targetTurns)")
        XCTAssertEqual(challenge.goalLine(turn: challenge.targetTurns + 1), "Daily goal missed")
    }

    func testTriedTodayFollowsTheDayAndTheResult() {
        var challenge = DailyChallenge(day: day)
        XCTAssertFalse(challenge.triedToday(now: noon))
        challenge.attempts = 2
        XCTAssertTrue(challenge.triedToday(now: noon))
        // Past midnight the same saved data belongs to yesterday.
        XCTAssertFalse(challenge.triedToday(now: noon.addingTimeInterval(13 * 3600)))
        challenge.completed = true
        XCTAssertFalse(challenge.triedToday(now: noon))
    }

    func testOlderSavedDataWithoutAVerifiedWinStillCounts() throws {
        let old = #"{"version":1,"day":"2026-12-27","seed":1,"targetTurns":12,"completed":false,"attempts":1,"bestTurnCount":20}"#
        let challenge = try JSONDecoder().decode(DailyChallenge.self, from: Data(old.utf8))
        XCTAssertTrue(challenge.triedToday(now: noon))
    }
}
