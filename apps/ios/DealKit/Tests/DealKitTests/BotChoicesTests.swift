@testable import DealEngine
import XCTest
@testable import DealAI

/// Mirrors `src/test/ai-bot-choices.test.ts`: choices the heuristic bot used to score flat,
/// so the first listed option won.
final class BotChoicesTests: XCTestCase {
    private func table(_ variant: GameVariant = .classic, seats: Int = 2) -> GameState {
        let names = ["Milo", "Big Mama", "Eric", "Ann"]
        var state = Engine.createGame(GameConfig(
            players: (0..<seats).map { PlayerConfig(id: "p\($0 + 1)", name: names[$0]) },
            seed: 77,
            variant: variant
        ))
        state.currentPlayerIndex = 0
        state.turn.phase = .action
        state.turn.playsUsed = 0
        state.pending = nil
        for index in state.players.indices {
            state.players[index].hand = []
            state.players[index].bank = []
            state.players[index].properties = PropertyLanes()
        }
        return state
    }

    private func place(_ state: inout GameState, _ playerIndex: Int, _ color: PropertyColor, _ cardIds: [String]) {
        state.players[playerIndex].properties[color] += cardIds.map { PropertyCardPlacement(cardId: $0, assignedColor: color, setId: "\(color.rawValue):auto-1") }
    }

    private func choose(_ state: GameState, _ playerId: PlayerId = "p1") throws -> Action {
        try XCTUnwrap(Heuristic.choose(state, actorId: playerId, legalActions: Engine.getLegalActions(state, playerId))).action
    }

    func testHardOpeningGuardDrawsInsteadOfSquanderingAnEmptyClassicTurn() throws {
        var state = table()
        state.turnCount = 2
        state.players[0].hand = ["pass_go#1", "brown_1#1"]
        let legal = Engine.getLegalActions(state, "p1")
        let pass = try XCTUnwrap(legal.first { $0.action.type == .pass_turn })
        let decision = ScoredAction(action: pass.action, label: pass.label, score: 1, reason: "fixture")
        let picked = MonteCarlo.drawingBeforeEmptyOpeningPass(decision, in: state, actorId: "p1", legalActions: legal)
        XCTAssertEqual(picked?.action.cardId, "pass_go#1")
        XCTAssertEqual(MonteCarlo.drawingBeforeEmptyOpeningPass(decision, in: state, actorId: "p1", legalActions: [pass])?.action, pass.action)
        var noCards = state
        noCards.drawPile = []
        XCTAssertEqual(MonteCarlo.drawingBeforeEmptyOpeningPass(decision, in: noCards, actorId: "p1", legalActions: legal)?.action, pass.action)
        state.turn.playsUsed = 1
        XCTAssertEqual(MonteCarlo.drawingBeforeEmptyOpeningPass(decision, in: state, actorId: "p1", legalActions: legal)?.action, pass.action)
    }

    func testClassicShortfallTransfersZeroValueWildsButNoMercyPreservesThem() {
        var state = table()
        place(&state, 1, .railroad, ["wild_all#1", "wild_all#2"])
        let player = state.players[1]
        XCTAssertTrue(Engine.suggestPayment(player, 1, .no_mercy).isEmpty)
        state.pending = .payment(PaymentRequest(sourcePlayerId: "p1", targetPlayerId: "p2", amount: 1, reason: "Rent", actionCardId: "rent_railroad_utility#1"))
        var empty = Action(.pay_request, playerId: "p2")
        empty.cards = []
        XCTAssertNotNil(Engine.applyLiveAction(state, empty).error)
        XCTAssertNil(Engine.applyAction(state, empty).error, "old replays may omit zero-value assets")
        let submitted = Engine.liveAutomationAction(state, empty)
        XCTAssertEqual(Set(submitted.cards ?? []), Set(["wild_all#1", "wild_all#2"]))
        state.variant = .no_mercy
        XCTAssertTrue(Engine.liveAutomationAction(state, empty).cards?.isEmpty == true)
        state.variant = .classic
        let both = Engine.applyLiveAction(state, submitted)
        XCTAssertNil(both.error)
        XCTAssertTrue(both.state.players[1].properties[.railroad].isEmpty)
        XCTAssertEqual(both.state.players[0].properties[.railroad].count, 2)
    }

    // MARK: Property picks

    private func slyDealState() -> GameState {
        var state = table()
        place(&state, 0, .red, ["red_1#a", "red_1#b"])
        place(&state, 1, .brown, ["brown_1#a"])
        place(&state, 1, .red, ["red_1#c"])
        state.pending = .slyDeal(PendingDeal(sourcePlayerId: "p1", targetPlayerId: "p2", actionCardId: "sly_deal#1"))
        return state
    }

    func testSlyDealTakesTheCardThatCompletesTheBotSet() throws {
        let action = try choose(slyDealState())
        XCTAssertEqual(action.type, .sly_deal_pick)
        XCTAssertEqual(action.cardId, "red_1#c")
        XCTAssertEqual(action.destinationColor, .red)
    }

    func testTheCoachHintNamesTheSameSlyDealPick() throws {
        let state = slyDealState()
        let hint = try XCTUnwrap(Coach.hint(state, playerId: "p1", legalActions: Engine.getLegalActions(state, "p1")))
        XCTAssertEqual(hint.topAction.cardId, "red_1#c")
    }

    func testSlyDealIsAimedAtTheOpponentHoldingTheCardTheBotNeeds() throws {
        var state = table(seats: 3)
        place(&state, 0, .red, ["red_1#a", "red_1#b"])
        place(&state, 1, .brown, ["brown_1#a"])
        place(&state, 2, .red, ["red_1#c"])
        state.players[0].hand = ["sly_deal#1"]
        let legal = Engine.getLegalActions(state, "p1").filter { $0.action.type == .play_action }
        let action = try XCTUnwrap(Heuristic.choose(state, actorId: "p1", legalActions: legal)).action
        XCTAssertEqual(action.cardId, "sly_deal#1")
        XCTAssertEqual(action.targetPlayerId, "p3")
    }

    func testForcedDealGivesAwayALooseCard() throws {
        var state = table()
        place(&state, 0, .light_blue, ["light_blue_1#a", "light_blue_1#b"])
        place(&state, 0, .utility, ["utility_1#a"])
        place(&state, 1, .pink, ["pink_1#a"])
        state.pending = .forcedDeal(PendingDeal(sourcePlayerId: "p1", targetPlayerId: "p2", actionCardId: "forced_deal#1"))
        let action = try choose(state)
        XCTAssertEqual(action.type, .forced_deal_pick)
        XCTAssertEqual(action.giveCardId, "utility_1#a")
        XCTAssertEqual(action.takeCardId, "pink_1#a")
    }

    func testDealBreakerTakesTheMostValuableCompleteSet() throws {
        var state = table()
        place(&state, 1, .brown, ["brown_1#a", "brown_1#b"])
        place(&state, 1, .dark_blue, ["dark_blue_1#a", "dark_blue_1#b"])
        state.pending = .dealBreaker(PendingDeal(sourcePlayerId: "p1", targetPlayerId: "p2", actionCardId: "deal_breaker#1"))
        let action = try choose(state)
        XCTAssertEqual(action.type, .deal_breaker_pick)
        XCTAssertEqual(action.color, .dark_blue)
    }

    // MARK: Debt repayment

    func testRepaysWithPlainMoneyBeforeADealBreaker() throws {
        var state = table(.no_mercy)
        state.turn.phase = .debt
        let debt = DebtRecord(id: "p1-chip-1", chipId: "p1-chip-1", debtorPlayerId: "p1", creditorPlayerId: "p2", amount: 1, createdTurn: 1)
        state.players[0].debts = [debt]
        state.players[0].debtChipsRemaining = 2
        state.players[1].debtChipsHeld = [debt]
        state.players[0].hand = ["deal_breaker#1", "just_say_no#1", "money_2#1", "money_1#1"]
        let action = try choose(state)
        XCTAssertEqual(action.type, .repay_debt)
        XCTAssertEqual(action.cardId, "money_1#1")
    }

    // MARK: Wild repositioning

    func testMovesAWildWhenThatCompletesASet() throws {
        var state = table()
        state.turn.playsUsed = 3
        place(&state, 0, .red, ["wild_red_yellow#1"])
        place(&state, 0, .yellow, ["yellow_1#a", "yellow_1#b"])
        let action = try choose(state)
        XCTAssertEqual(action.type, .move_wild)
        XCTAssertEqual(action.cardId, "wild_red_yellow#1")
        XCTAssertEqual(action.toColor, .yellow)
    }

    func testDoesNotMoveItBackOnceItIsBetterPlaced() throws {
        var state = table()
        state.turn.playsUsed = 3
        place(&state, 0, .yellow, ["yellow_1#a", "yellow_1#b", "wild_red_yellow#1"])
        XCTAssertEqual(try choose(state).type, .pass_turn)
    }

    // MARK: Charging cards

    func testDoesNotPlayRentNobodyCanPay() throws {
        var state = table(.no_mercy, seats: 4)
        place(&state, 0, .light_blue, ["light_blue_1#a"])
        state.players[0].hand = ["rent_any_color#1", "money_3#1"]
        let action = try choose(state)
        XCTAssertFalse(action.type == .play_action && action.cardId == "rent_any_color#1", "Played rent nobody could pay")
    }

    func testChargesRentForTheColorThatCollectsTheMost() throws {
        var state = table(.no_mercy, seats: 3)
        place(&state, 0, .light_blue, ["light_blue_1#a"])
        place(&state, 0, .dark_blue, ["dark_blue_1#a", "dark_blue_1#b"])
        state.players[0].hand = ["rent_any_color#1"]
        state.players[1].bank = ["money_10#1"]
        state.players[2].bank = ["money_5#1", "money_4#1"]
        let action = try choose(state)
        XCTAssertEqual(action.cardId, "rent_any_color#1")
        XCTAssertEqual(action.color, .dark_blue)
    }

    func testChargesTheRentTargetWhoCanActuallyPay() throws {
        var state = table(seats: 3)
        place(&state, 0, .dark_blue, ["dark_blue_1#a", "dark_blue_1#b"])
        state.players[2].bank = ["money_5#1", "money_3#1"]
        state.pending = .rent(PendingRent(sourcePlayerId: "p1", actionCardId: "rent_color#1", color: .dark_blue, amount: 8))
        let action = try choose(state)
        XCTAssertEqual(action.type, .play_action)
        XCTAssertEqual(action.targetPlayerId, "p3")
    }

    func testPlaysDoubleRentBeforeTheRentItDoubles() throws {
        var state = table()
        place(&state, 0, .dark_blue, ["dark_blue_1#a", "dark_blue_1#b"])
        state.players[0].hand = ["rent_color#1", "double_rent#1"]
        state.players[1].bank = ["money_10#1", "money_5#1", "money_4#1"]
        let action = try choose(state)
        XCTAssertEqual(action.type, .play_action)
        XCTAssertEqual(action.cardId, "double_rent#1")
    }

    // MARK: Just Say No

    private func counter(_ state: inout GameState, _ effect: PendingEffect) {
        state.pending = .counter(CounterRequest(sourcePlayerId: "p2", targetPlayerId: "p1", actionCardId: "rent_color#9", effect: effect, chain: [], awaitingPlayerId: "p1"))
    }

    func testJustSayNoIsNotSpentOnADollarRent() throws {
        var state = table()
        state.currentPlayerIndex = 1
        state.players[0].hand = ["just_say_no#1"]
        state.players[0].bank = ["money_1#1", "money_2#1"]
        counter(&state, .payment(PaymentRequest(sourcePlayerId: "p2", targetPlayerId: "p1", amount: 1, reason: "Rent (brown)", actionCardId: "rent_color#9")))
        let action = try choose(state)
        XCTAssertEqual(action.type, .counter_response)
        XCTAssertEqual(action.useJustSayNo, false)
    }

    func testJustSayNoStillBlocksADealBreaker() throws {
        var state = table()
        state.currentPlayerIndex = 1
        state.players[0].hand = ["just_say_no#1"]
        place(&state, 0, .dark_blue, ["dark_blue_1#a", "dark_blue_1#b"])
        counter(&state, .dealBreaker(PendingDeal(sourcePlayerId: "p2", targetPlayerId: "p1", actionCardId: "deal_breaker#1")))
        XCTAssertEqual(try choose(state).useJustSayNo, true)
    }

    func testJustSayNoBlocksAChargeThatWouldTakeItsProperties() throws {
        var state = table()
        state.currentPlayerIndex = 1
        state.players[0].hand = ["just_say_no#1"]
        place(&state, 0, .green, ["green_1#a", "green_1#b"])
        counter(&state, .payment(PaymentRequest(sourcePlayerId: "p2", targetPlayerId: "p1", amount: 5, reason: "Debt Collector", actionCardId: "debt_collector#1")))
        XCTAssertEqual(try choose(state).useJustSayNo, true)
    }
}
