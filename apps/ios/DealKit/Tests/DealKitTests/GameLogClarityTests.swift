import DealEngine
import DealStats
import XCTest

/// Reads the same cases as `src/test/game-log-clarity.test.ts`, so both platforms show the same lines.
final class GameLogClarityTests: XCTestCase {
    private struct Fixture: Decodable {
        struct Case: Decodable {
            var name: String
            var playerNames: [String]
            var events: [[String]]
            var visible: [[String]]
        }
        var cases: [Case]
    }

    private func fixture() throws -> Fixture {
        let url = try XCTUnwrap(Bundle.module.url(forResource: "game-log-cases", withExtension: "json", subdirectory: "Fixtures"))
        return try JSONDecoder().decode(Fixture.self, from: Data(contentsOf: url))
    }

    private func events(_ pairs: [[String]]) -> [GameEvent] {
        pairs.enumerated().map { index, pair in
            try! JSONDecoder().decode(GameEvent.self, from: JSONSerialization.data(withJSONObject: ["timestamp": index + 1, "type": pair[0], "message": pair[1]]))
        }
    }

    func testSharedCases() throws {
        for testCase in try fixture().cases {
            let turns = GameLogModel.turns(events(testCase.events), playerNames: testCase.playerNames)
            let shown = turns.reversed().flatMap { $0.entries.reversed() }
            XCTAssertEqual(shown.map { [$0.type, $0.message] }, testCase.visible, testCase.name)
        }
    }

    func testJustSayNoChainKeepsItsIconAndEntriesKeepTheirIndex() throws {
        let cases = try fixture().cases
        let rent = GameLogModel.turns(events(cases[0].events), playerNames: cases[0].playerNames)[0].entries
        XCTAssertEqual(rent.first { $0.message.hasPrefix("Ann placed") }?.id, 2)
        let chain = GameLogModel.turns(events(cases[1].events), playerNames: cases[1].playerNames)[0].entries
        XCTAssertEqual(chain.first { $0.message == "Just Say No was overruled. The action went through." }?.symbol, "hand.raised.fill")
    }

    func testOpensNoTurnForLinesItHides() {
        let turns = GameLogModel.turns(events([
            ["turn_passed", "Ann ended the turn."],
            ["counter", "Action resolved after counter chain."],
        ]), playerNames: ["Ann"])
        XCTAssertEqual(turns.map(\.number), [1])
    }
}
