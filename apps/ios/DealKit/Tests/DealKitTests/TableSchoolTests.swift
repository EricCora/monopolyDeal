import DealEngine
import DealSchool
import Foundation
import XCTest

final class TableSchoolTests: XCTestCase {
    private struct Fixture: Decodable {
        let puzzle: SchoolPuzzle
        let prompt: String
        let amount: Int
        let choices: [Choice]

        struct Choice: Decodable {
            let action: Action
            let bank: [String]
            let brownCards: [String]
            let sets: Int
            let discard: [String]
            let rivalBank: [String]
            let rivalBrownCards: [String]
            let why: String
        }
    }

    func testSharedChoicesAndRetry() throws {
        let url = try XCTUnwrap(Bundle.module.url(forResource: "outcomes", withExtension: "json", subdirectory: "Fixtures/TableSchool"))
        let fixtures = try JSONDecoder().decode([Fixture].self, from: Data(contentsOf: url))
        XCTAssertEqual(fixtures.map(\.puzzle), SchoolPuzzle.allCases)
        for fixture in fixtures {
            let initial = fixture.puzzle.opening()
            XCTAssertEqual(Engine.nextPrompt(initial).kind.rawValue, fixture.prompt)
            XCTAssertEqual(Engine.nextPrompt(initial).playerId, SchoolPuzzle.viewerId)
            let rent: PaymentRequest?
            switch initial.pending {
            case .payment(let request): rent = request
            case .counter(let counter):
                if case .payment(let request) = counter.effect { rent = request }
                else { rent = nil }
            default: rent = nil
            }
            XCTAssertEqual(rent?.amount, fixture.amount)
            XCTAssertEqual(rent?.targetPlayerId, SchoolPuzzle.viewerId)
            for choice in fixture.choices {
                let action = choice.action
                XCTAssertTrue(Engine.getLegalActions(initial, SchoolPuzzle.viewerId).contains { $0.action == action })
                guard case let .resolved(game, why)? = fixture.puzzle.choose(action, in: initial) else {
                    XCTFail("Expected a resolved choice for \(fixture.puzzle)")
                    continue
                }
                let rival = game.players[0]
                let you = game.players[1]
                XCTAssertEqual(you.bank, choice.bank)
                XCTAssertEqual(you.properties[.brown].map(\.cardId), choice.brownCards)
                XCTAssertEqual(rival.bank, choice.rivalBank)
                XCTAssertEqual(rival.properties[.brown].map(\.cardId), choice.rivalBrownCards)
                XCTAssertEqual(Engine.countCompleteSets(you, .classic), choice.sets)
                XCTAssertEqual(game.discardPile, choice.discard)
                XCTAssertNil(game.pending)
                XCTAssertTrue(why.contains(choice.why))
                XCTAssertEqual(fixture.puzzle.opening(), initial)
            }
        }
    }
}
