@testable import DealEngine
@testable import DealStats
import XCTest

/// Mirrors `src/test/overpayment-log.test.ts`.
final class OverpaymentLogTests: XCTestCase {
    private func billed(_ amount: Int, _ reason: String, _ bank: [String], _ variant: GameVariant = .classic) -> GameState {
        var state = Engine.createGame(GameConfig(
            players: [PlayerConfig(id: "p1", name: "Eric"), PlayerConfig(id: "p2", name: "Anna")], seed: 41, variant: variant
        ))
        state.turn.phase = .action
        state.players[1].bank = bank
        state.pending = .payment(PaymentRequest(sourcePlayerId: "p1", targetPlayerId: "p2", amount: amount, reason: reason, actionCardId: "debt_collector#1"))
        return state
    }

    private func pay(_ state: GameState, _ cards: [String]) -> GameState {
        var action = Action(.pay_request, playerId: "p2")
        action.cards = cards
        let result = Engine.applyAction(state, action)
        XCTAssertNil(result.error)
        return result.state
    }

    func testSaysWhatWasHandedOverAndWhatWasOwed() {
        let history = pay(billed(2, "Debt Collector", ["money_5#1"]), ["money_5#1"]).history
        XCTAssertEqual(history.last?.message, "Anna paid Eric $5 for $2 owed (Debt Collector).")
        XCTAssertEqual(GameLogModel.turns(history, playerNames: ["Eric", "Anna"], you: "Eric")[0].entries[0].message,
                       "Anna paid you $5 for $2 owed (Debt Collector).")
    }

    func testCountsAShackThatTravelsWithItsProperty() {
        var state = billed(2, "Rent (railroad)", [], .no_mercy)
        var shack = PropertyCardPlacement(cardId: "shack#1", assignedColor: .railroad, setId: "railroad:auto-1")
        shack.attachedToCardId = "railroad_1#1"
        state.players[1].properties[.railroad] = [PropertyCardPlacement(cardId: "railroad_1#1", assignedColor: .railroad, setId: "railroad:auto-1"), shack]
        let worth = Engine.cardMoneyValue("railroad_1#1", .no_mercy) + Engine.cardMoneyValue("shack#1", .no_mercy)
        let paid = pay(state, ["railroad_1#1"])
        XCTAssertTrue(paid.players[0].properties[.railroad].contains { $0.cardId == "shack#1" })
        XCTAssertEqual(paid.history.last?.message, "Anna paid Eric $\(worth) for $2 owed (Rent (railroad)).")
    }

    func testLeavesExactAndShortPaymentsAsTheyWere() {
        XCTAssertEqual(pay(billed(5, "Debt Collector", ["money_5#1"]), ["money_5#1"]).history.last?.message, "Anna paid Eric $5 (Debt Collector).")
        XCTAssertEqual(pay(billed(5, "Debt Collector", ["money_1#1"]), ["money_1#1"]).history.last?.message, "Anna paid Eric $1 (Debt Collector).")
    }
}
