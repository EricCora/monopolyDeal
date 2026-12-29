@testable import DealAI
@testable import DealEngine
import XCTest

/// Mirrors `src/test/hard-bot-fairness.test.ts`.
final class HardBotFairnessTests: XCTestCase {
    /// A real deal with p1 to act. Named cards are taken from wherever they were dealt, so no card is lost.
    private func table(_ seed: Int, _ hand: [String], reds: [String] = [], seats: Int = 2) -> GameState {
        var state = Engine.createGame(GameConfig(
            players: (1...seats).map { PlayerConfig(id: "p\($0)", name: "Seat \($0)") }, seed: seed, variant: .classic
        ))
        let wanted = Set(hand + reds)
        var rest = (state.players.flatMap(\.hand) + state.drawPile).filter { !wanted.contains($0) }
        state.players[0].hand = hand
        state.players[0].properties[.red] = reds.map { PropertyCardPlacement(cardId: $0, assignedColor: .red, setId: "red:auto-1") }
        for index in 1..<seats {
            state.players[index].hand = Array(rest.prefix(5))
            rest.removeFirst(5)
        }
        state.drawPile = rest
        state.turn.phase = .action
        state.turnCount = 6
        return state
    }

    /// The same table as p1 sees it, with a different truth behind the hidden cards.
    private func redealHidden(_ state: GameState, _ shift: Int) -> GameState {
        var copy = state
        let hidden = Array((copy.players.dropFirst().flatMap(\.hand) + copy.drawPile).reversed())
        var turned = Array(hidden[shift...] + hidden[..<shift])
        for index in copy.players.indices.dropFirst() {
            let count = copy.players[index].hand.count
            copy.players[index].hand = Array(turned.prefix(count))
            turned.removeFirst(count)
        }
        copy.drawPile = turned
        return copy
    }

    private func decide(_ state: GameState) throws -> ScoredAction {
        try XCTUnwrap(MonteCarlo.choose(state, actorId: "p1", legalActions: Engine.getLegalActions(state, "p1"), simulations: 18, depth: 11))
    }

    func testScoresItsMoveTheSameWhateverTheHiddenCardsReallyAre() throws {
        for seed in [11, 12, 13] {
            let state = table(seed, ["pass_go#1", "sly_deal#1", "money_2#1", "red_1#1"], reds: ["red_1#2"], seats: 3)
            let first = try decide(state)
            for shift in [1, 17, 40] {
                let other = try decide(redealHidden(state, shift))
                XCTAssertEqual(other.action, first.action, "seed \(seed), shift \(shift)")
                XCTAssertEqual(other.score, first.score, "seed \(seed), shift \(shift)")
            }
        }
    }

    func testBanksMoneyInsteadOfPassingIntoADiscard() throws {
        let hand = ["money_1#1", "money_1#2", "money_2#1", "money_3#1", "money_4#1", "money_5#1", "just_say_no#1", "just_say_no#2"]
        for seed in 1...6 { XCTAssertEqual(try decide(table(seed, hand)).action.type, .play_to_bank, "seed \(seed)") }
    }

    func testBanksSpareMoneyWhenNothingElseIsWorthPlaying() throws {
        for seed in 1...6 { XCTAssertEqual(try decide(table(seed, ["money_3#1", "just_say_no#1"])).action.cardId, "money_3#1", "seed \(seed)") }
    }

    func testBuildsOnAPartialSetInsteadOfPassing() throws {
        for seed in 1...6 { XCTAssertEqual(try decide(table(seed, ["red_1#1"], reds: ["red_1#2"])).action.type, .play_property, "seed \(seed)") }
    }

    func testSpendsItsLastPlayOnAPartialSetNotOnBankingADollar() throws {
        for seed in 1...6 {
            var state = table(seed, ["red_1#1", "money_1#1"], reds: ["red_1#2"])
            state.turn.playsUsed = 2
            XCTAssertEqual(try decide(state).action.cardId, "red_1#1", "seed \(seed)")
        }
    }

    /// Hands Hard really passed with in practice games. The search seed is what varies.
    func testDoesNotEndItsTurnEarlyHoldingSomethingUseful() throws {
        let hands: [([String], [String])] = [
            (["house#1", "wild_pink_orange#2", "double_rent#2", "yellow_1#1", "wild_all#1", "utility_1#1", "hotel#2"], []),
            (["utility_1#1", "rent_pink_orange#2", "wild_pink_orange#2", "pass_go#3", "pass_go#7", "double_rent#2"], []),
            (["house#3", "pass_go#5", "pass_go#1", "hotel#1", "deal_breaker#2", "debt_collector#1", "rent_railroad_utility#1"], ["red_1#1", "red_1#2", "red_1#3"]),
        ]
        for (hand, reds) in hands {
            let state = table(1, hand, reds: reds)
            let legal = Engine.getLegalActions(state, "p1")
            for seed in 4...9 {
                let choice = try XCTUnwrap(MonteCarlo.choose(state, actorId: "p1", legalActions: legal, simulations: 18, depth: 11, seed: seed))
                XCTAssertNotEqual(choice.action.type, .pass_turn, "\(hand[0]), search seed \(seed)")
            }
        }
    }

    func testMayStillEndATurnEarlyToHoldStrongCards() throws {
        XCTAssertEqual(try decide(table(1, ["deal_breaker#1", "just_say_no#1"])).action.type, .pass_turn)
    }
}
