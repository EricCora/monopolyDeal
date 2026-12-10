@testable import DealEngine
import DealStats
import XCTest

final class RentModifierPresentationTests: XCTestCase {
    private func table(_ cards: [String], variant: GameVariant = .classic) -> GameState {
        var state = Engine.createGame(GameConfig(
            players: [PlayerConfig(id: "p1", name: "Eric"), PlayerConfig(id: "p2", name: "Anna"), PlayerConfig(id: "p3", name: "Milo")],
            seed: 41, variant: variant
        ))
        state.turn = .actionWindow
        state.players[0].hand = cards
        state.players[0].properties[.railroad] = [
            PropertyCardPlacement(cardId: "railroad_1#1", assignedColor: .railroad, setId: "railroad:auto-1"),
        ]
        state.players[1].bank = ["money_1#1"]
        return state
    }

    private func action(_ type: ActionType, player: String = "p1", card: String? = nil, target: String? = nil,
                        color: PropertyColor? = nil, payment: [String]? = nil) -> Action {
        var action = Action(type, playerId: player)
        action.cardId = card
        action.targetPlayerId = target
        action.color = color
        action.cards = payment
        if type == .counter_response { action.useJustSayNo = false }
        return action
    }

    private func live(_ state: GameState, _ action: Action, file: StaticString = #filePath, line: UInt = #line) -> GameState {
        let result = Engine.applyLiveAction(state, action)
        XCTAssertNil(result.error, file: file, line: line)
        return result.state
    }

    func testDoubleRentBreakdownSurvivesTargetCounterAndPartialPayment() throws {
        let initial = table(["double_rent#1", "rent_color#1"])
        let double = action(.play_action, card: "double_rent#1")
        let rent = action(.play_action, card: "rent_color#1", color: .railroad)
        let target = action(.play_action, card: "rent_color#1", target: "p2", color: .railroad)
        let accept = action(.counter_response, player: "p2")
        let pay = action(.pay_request, player: "p2", payment: ["money_1#1"])
        let armed = live(initial, double)
        XCTAssertEqual(armed.turn.doubleRentMultiplier, 2)
        let charged = live(armed, rent)
        let expected = "$1 ×2 = $2 (Double Rent)"
        XCTAssertEqual(charged.turn.doubleRentMultiplier, 1)
        XCTAssertEqual(charged.pending?.rentCharge?.breakdown, expected)
        XCTAssertEqual(Engine.applyAction(armed, rent).state.pending?.rentCharge, nil, "pure reducer stays wire-identical")
        let roundTrip = try JSONDecoder().decode(GameState.self, from: JSONEncoder().encode(charged))
        XCTAssertEqual(roundTrip.pending?.rentCharge?.breakdown, expected)

        let counter = live(roundTrip, target)
        XCTAssertEqual(counter.pending?.rentCharge?.breakdown, expected)
        let payment = live(counter, accept)
        XCTAssertEqual(payment.pending?.rentCharge?.breakdown, expected)
        let paid = live(payment, pay)
        XCTAssertNil(paid.pending?.rentCharge)
        XCTAssertEqual(paid.history.last?.rentCharge?.breakdown, expected)
        XCTAssertEqual(paid.history.last?.message, "Anna paid Eric $1 (Rent (railroad)).")
        XCTAssertEqual(paid.players[0].bank, ["money_1#1"])

        // The original log schema contains only moves, not the multiplier metadata.
        let replay = GameLog(initial: initial, actions: [double, rent, target, accept, pay]).positions()
        XCTAssertEqual(replay.count, 6)
        XCTAssertEqual(replay[2].pending?.rentCharge?.breakdown, expected)
        XCTAssertEqual(replay.last?.history.last?.rentCharge?.breakdown, expected)
    }

    func testStackedDoubleRentPersistsAcrossAllPayersWhilePlainRentHasNoBadge() {
        let railroad = "rent_railroad_utility#1"
        let rent = action(.play_action, card: railroad, color: .railroad)
        let plain = live(table([railroad]), rent)
        XCTAssertNil(plain.pending?.rentCharge)

        var state = table(["double_rent#1", "double_rent#2", railroad])
        state = live(state, action(.play_action, card: "double_rent#1"))
        state = live(state, action(.play_action, card: "double_rent#2"))
        state = live(state, rent)
        let expected = "$1 ×4 = $4 (Double Rent)"
        XCTAssertEqual(state.pending?.rentCharge?.breakdown, expected)
        state = live(state, action(.counter_response, player: "p2"))
        state = live(state, action(.pay_request, player: "p2", payment: ["money_1#1"]))
        guard case .counter(let counter)? = state.pending else { return XCTFail("Expected the next person's counter") }
        XCTAssertEqual(counter.awaitingPlayerId, "p3")
        XCTAssertEqual(state.pending?.rentCharge?.breakdown, expected)
    }

    func testNoMercyStandaloneDoubleRentAndOldWireStates() throws {
        let id = "double_rent_railroad_utility#1"
        let charged = live(table([id], variant: .no_mercy), action(.play_action, card: id, color: .railroad))
        XCTAssertEqual(charged.pending?.rentCharge?.breakdown, "$1 ×2 = $2 (Double Rent)")

        let old = Data(#"{"sourcePlayerId":"p1","targetPlayerId":"p2","amount":2,"reason":"Double Rent (railroad)","actionCardId":"double_rent_railroad_utility#1"}"#.utf8)
        let incompatibleToInfer = Data(#"{"sourcePlayerId":"p1","targetPlayerId":"p2","amount":2,"reason":"Rent (railroad)","actionCardId":"rent_railroad_utility#1"}"#.utf8)
        let oldNoMercy = try JSONDecoder().decode(PaymentRequest.self, from: old)
        XCTAssertEqual(oldNoMercy.rentCharge?.multiplier, 2)
        XCTAssertNil(try JSONDecoder().decode(PaymentRequest.self, from: incompatibleToInfer).rentCharge)
    }
}
