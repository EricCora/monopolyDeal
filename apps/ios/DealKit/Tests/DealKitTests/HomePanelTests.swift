import DealEngine
import XCTest
@testable import DealStats

/// The same cases as `src/test/home-panel.test.ts`, so both apps show the same panel.
final class HomePanelTests: XCTestCase {
    private let calendar = Calendar.current
    private func noon(_ month: Int, _ day: Int) -> Date {
        calendar.date(from: DateComponents(year: 2026, month: month, day: day, hour: 12))!
    }
    private var now: Date { noon(12, 3) }
    private let daily = DailyChallenge(day: "2026-12-03")

    private func game() -> GameState {
        Engine.createGame(GameConfig(players: [
            PlayerConfig(id: "p1", name: "You", controller: .human),
            PlayerConfig(id: "p2", name: "House Bot", controller: .bot, botDifficulty: .easy),
        ], seed: 1))
    }

    private func finished() -> GameState {
        var state = game()
        state.players[0].properties[.brown] = [
            PropertyCardPlacement(cardId: "brown_1#1", assignedColor: .brown),
            PropertyCardPlacement(cardId: "brown_1#2", assignedColor: .brown),
        ]
        state.winnerId = "p1"
        state.turnCount = 11
        return state
    }

    private func record(_ ended: Date) -> MatchRecord {
        var record = StatsBuilder.matchRecord(finished(), mode: .practice, surface: .local)
        record.endedAt = ended.timeIntervalSince1970 * 1000
        return record
    }

    private func pick(activeGame: GameState? = nil, history: [MatchRecord] = [], daily override: DailyChallenge? = nil) -> HomePanel {
        HomePanel.select(activeGame: activeGame, history: history, daily: override ?? daily, now: now)
    }

    func testAGameInProgressAlwaysShowsTheTable() {
        guard case .table = pick(activeGame: game(), history: [record(now)]) else { return XCTFail("Expected the table") }
    }

    func testTodaysHandIsDealtUntilAGameFinishesToday() {
        var tried = daily
        tried.attempts = 1
        for history in [[], [record(noon(12, 2))]] {
            guard case .deal = pick(history: history, daily: tried) else { return XCTFail("Expected today's deal") }
        }
        guard case .recap = pick(history: [record(now), record(noon(12, 2))]) else { return XCTFail("Expected the recap") }
    }

    func testTheDealIsTheFirstSeatsHandFromTheDailySeedTheSameAsTheWeb() {
        guard case let .deal(day, hand, targetTurns) = pick() else { return XCTFail("Expected today's deal") }
        XCTAssertEqual(day, "2026-12-03")
        XCTAssertEqual(targetTurns, 12)
        XCTAssertEqual(hand, ["railroad_1#4", "debt_collector#1", "wild_light_blue_railroad#1", "money_1#5", "sly_deal#1"])
    }

    func testTheTableShowsOnlyPublicInformation() {
        var state = finished()
        state.winnerId = nil
        state.players[1].bank = ["money_5#1"]
        let table = HomeTable(state)
        XCTAssertEqual(table.headline, "Your turn")
        XCTAssertEqual(table.setsToWin, 3)
        XCTAssertEqual(table.seats.map(\.name), ["You", "House Bot"])
        XCTAssertEqual(table.seats[0].handCount, 5)
        XCTAssertEqual(table.seats[0].colors, [.brown])
        XCTAssertEqual(table.seats[0].completeSets, 1)
        XCTAssertTrue(table.seats[0].isTurn)
        XCTAssertEqual(table.seats[1].bank, 5)
        XCTAssertEqual(table.seats[1].colors, [])
        XCTAssertFalse(table.seats[1].isTurn)
    }

    func testTheRecapWording() {
        XCTAssertEqual(HomeRecap(record(now), now: now), HomeRecap(headline: "You win!", beat: "Beat House Bot", meta: "Classic · 11 turns", when: "Today", sets: [.brown]))
        var lost = record(noon(12, 2))
        lost.winnerName = "Ava"
        lost.players = ["You", "Ava", "Sam"]
        lost.turnCount = 1
        let recap = HomeRecap(lost, now: now)
        XCTAssertEqual(recap.headline, "Ava wins!")
        XCTAssertEqual(recap.beat, "Beat you and Sam")
        XCTAssertEqual(recap.meta, "Classic · 1 turn")
        XCTAssertEqual(recap.when, "Yesterday")
    }

    func testARecordFromBeforeVariantAndSetsStillReadsAndRecaps() throws {
        let old = """
        {"id":"1-2","startedAt":1,"endedAt":\(noon(11, 20).timeIntervalSince1970 * 1000),"players":["Ann","Bo"],"winnerName":"Ann","turnCount":9,"durationSec":60,"actionsByType":{},"mode":"practice","surface":"local"}
        """
        let decoded = try JSONDecoder().decode(MatchRecord.self, from: Data(old.utf8))
        XCTAssertNil(decoded.variant)
        XCTAssertNil(decoded.winningSets)
        let recap = HomeRecap(decoded, now: now)
        XCTAssertEqual(recap.meta, "9 turns")
        XCTAssertEqual(recap.when, "Nov 20")
        XCTAssertEqual(recap.sets, [])
    }

    func testTheRecordKeepsTheVariantAndWinningSets() throws {
        let saved = record(now)
        XCTAssertEqual(saved.variant, .classic)
        XCTAssertEqual(saved.winningSets, ["brown"])
        let reread = try JSONDecoder().decode(MatchRecord.self, from: JSONEncoder().encode(saved))
        XCTAssertEqual(reread, saved)
    }
}
