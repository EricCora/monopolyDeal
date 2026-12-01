import DealEngine
import XCTest
@testable import DealAI

/// Mirrors `src/test/ai-wild-placement.test.ts`. Eric's report 20261201-075959-e2q2: a hard
/// bot put an any-color Wild on an empty Brown when Orange already held a Wild Pink/Orange.
final class WildPlacementTests: XCTestCase {
    private func milosTurn() -> GameState {
        var state = Engine.createGame(GameConfig(
            players: [PlayerConfig(id: "p2", name: "Milo"), PlayerConfig(id: "p3", name: "Big Mama"), PlayerConfig(id: "p1", name: "Eric")],
            seed: 4242,
            variant: .no_mercy
        ))
        state.currentPlayerIndex = 0
        state.turn.phase = .action
        state.turn.playsUsed = 1
        state.pending = nil
        state.players[0].hand = ["wild_all#2", "wild_blue_green#1"]
        state.players[0].bank = []
        state.players[0].properties[.orange] = [PropertyCardPlacement(cardId: "wild_pink_orange#2", assignedColor: .orange, setId: "orange:auto-1")]
        return state
    }

    private func wildAllMoves(_ state: GameState) -> [LegalAction] {
        Engine.getLegalActions(state, "p2").filter { $0.action.type == .play_property && $0.action.cardId == "wild_all#2" }
    }

    func testTheEasyBotDoesNotStartANewColorWithIt() throws {
        let state = milosTurn()
        let action = try XCTUnwrap(Heuristic.choose(state, actorId: "p2", legalActions: Engine.getLegalActions(state, "p2"))).action
        XCTAssertEqual(action.type, .play_property)
        if action.cardId == "wild_all#2" {
            XCTAssertEqual(action.color, .orange)
        } else {
            XCTAssertEqual(action.cardId, "wild_blue_green#1")
        }
    }

    func testTheHardBotDoesNotStartANewColorWithIt() throws {
        let state = milosTurn()
        let choice = try XCTUnwrap(MonteCarlo.choose(state, actorId: "p2", legalActions: wildAllMoves(state), simulations: 18, depth: 11))
        XCTAssertEqual(choice.action.color, .orange)
    }

    func testTheHardBotDoesNotStartANewColorWithItWhenItsTimeRunsOut() throws {
        let state = milosTurn()
        let choice = try XCTUnwrap(MonteCarlo.choose(state, actorId: "p2", legalActions: wildAllMoves(state), simulations: 18, depth: 11, timeBudget: .zero))
        XCTAssertEqual(choice.action.color, .orange)
    }

    func testAWildThatCompletesASetGoesThere() throws {
        var state = milosTurn()
        state.players[0].hand = ["wild_all#2"]
        state.players[0].properties[.green] = [
            PropertyCardPlacement(cardId: "green_1#1", assignedColor: .green, setId: "green:auto-1"),
            PropertyCardPlacement(cardId: "green_1#2", assignedColor: .green, setId: "green:auto-1"),
        ]
        let action = try XCTUnwrap(Heuristic.choose(state, actorId: "p2", legalActions: Engine.getLegalActions(state, "p2"))).action
        XCTAssertEqual(action.cardId, "wild_all#2")
        XCTAssertEqual(action.color, .green)
    }
}
