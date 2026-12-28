@testable import DealEngine
import DealStats
import XCTest

/// The same cases as `src/test/wording.test.ts`, so both platforms say the same thing.
final class WordingTests: XCTestCase {
    private func events(_ pairs: [(String, String)]) -> [GameEvent] {
        pairs.enumerated().map { index, pair in GameEvent(timestamp: Double(index + 1), type: pair.0, message: pair.1) }
    }

    private func game() -> GameState {
        let seats = [PlayerConfig(id: "p1", name: "Player 1", controller: .human), PlayerConfig(id: "p2", name: "Bo", controller: .bot)]
        return Engine.createGame(GameConfig(players: seats, seed: 13))
    }

    func testCountsOneCardInTheSingular() {
        XCTAssertEqual([Wording.cards(0), Wording.cards(1), Wording.cards(2)], ["0 cards", "1 card", "2 cards"])
        XCTAssertEqual(Wording.say("Ann drew 1 cards.", you: nil), "Ann drew 1 card.")
        XCTAssertEqual(Wording.say("Ann drew 11 cards.", you: nil), "Ann drew 11 cards.")
    }

    func testNeverSaysAnActionResolvedAfterACounterChain() {
        XCTAssertEqual(Wording.say("Action resolved after counter chain.", you: nil), "Just Say No was overruled. The action went through.")
    }

    func testSpeaksToTheOnlyHumanWhoNeverPickedAName() {
        let you = "Player 1"
        for (engine, shown) in [
            ("Player 1 played Sly Deal on Bo.", "You played Sly Deal on Bo."),
            ("Bo paid Player 1 $5 (Debt Collector).", "Bo paid you $5 (Debt Collector)."),
            ("Bo stole Player 1's light_blue set.", "Bo stole your light blue set."),
            ("Player 1 gets another turn.", "You get another turn."),
            ("The deck ran out. Player 1 wins on complete sets and table value.", "The deck ran out. You win on complete sets and table value."),
            ("Player 10 played Sly Deal on Bo.", "Player 10 played Sly Deal on Bo."),
        ] {
            XCTAssertEqual(Wording.say(engine, you: you), shown)
        }
        XCTAssertEqual(Wording.say("Bo paid You $5 (Rent).", you: "You"), "Bo paid you $5 (Rent).")
        XCTAssertEqual(Wording.say("Bo played Sly Deal on You.", you: "You"), "Bo played Sly Deal on you.")
    }

    func testKeepsChosenNamesAndNamesWithMorePeople() {
        func seat(_ name: String, _ controller: PlayerController) -> PlayerConfig { PlayerConfig(id: name, name: name, controller: controller) }
        func youName(_ seats: [PlayerConfig]) -> String? { Wording.youName(Engine.createGame(GameConfig(players: seats, seed: 1)).players) }
        XCTAssertEqual(youName([seat("Player 1", .human), seat("House Bot", .bot)]), "Player 1")
        XCTAssertEqual(youName([seat("You", .human), seat("House Bot", .bot)]), "You")
        XCTAssertNil(youName([seat("Sam", .human), seat("House Bot", .bot)]))
        XCTAssertNil(youName([seat("Player 1", .human), seat("Player 2", .human)]))
    }

    func testNamesThePropertyCardsUsedToPay() {
        var paid = events([("pay", "House Bot paid You $5 (Debt Collector).")])
        let names = ["You", "House Bot"]
        // Saves from before the card list read as they did.
        XCTAssertEqual(GameLogModel.turns(paid, playerNames: names, you: "You")[0].entries[0].message, "House Bot paid you $5 (Debt Collector).")
        paid[0].paymentCardIds = ["brown_1#1", "money_4#1"]
        XCTAssertEqual(GameLogModel.turns(paid, playerNames: names, you: "You")[0].entries[0].message, "House Bot paid you $5 (Debt Collector): Brown property + $4.")
    }

    func testRecordsWhichCardsPaid() {
        var state = game()
        state.players[1].bank = ["money_4#1"]
        state.players[1].properties[.brown] = [PropertyCardPlacement(cardId: "brown_1#1", assignedColor: .brown)]
        state.pending = .payment(PaymentRequest(sourcePlayerId: "p1", targetPlayerId: "p2", amount: 5, reason: "Debt Collector", actionCardId: "debt_collector#1"))
        var action = Action(.pay_request, playerId: "p2")
        action.cards = ["brown_1#1", "money_4#1"]
        var next = Engine.applyAction(state, action).state
        next.recordAcceptedAction(action, automated: true, historyStart: state.history.count)
        XCTAssertEqual(next.history.last?.paymentCardIds, ["brown_1#1", "money_4#1"])
    }

    func testHeadlinesTheTurnWithYouAndShowsTheLastLineWorthShowing() {
        let history = events([("action", "Player 1 played Debt Collector on Bo."), ("counter", "Action resolved after counter chain.")])
        let names = ["Player 1", "Bo"]
        XCTAssertEqual(GameLogModel.turns(history, playerNames: names, you: "Player 1")[0].playerName, "You")
        XCTAssertEqual(GameLogModel.latestLine(history, playerNames: names, you: "Player 1"), "You played Debt Collector on Bo.")
    }

    func testLeavesBankMovesAndResolvedCountersOutOfTheRecap() {
        var state = game()
        state.winnerId = "p1"
        state.history = events([
            ("deal_breaker", "Player 1 played Deal Breaker on Bo."),
            ("bank", "Player 1 banked $2."),
            ("counter", "Action resolved after counter chain."),
            ("bank", "Bo banked $1."),
            ("property", "Player 1 placed Red in red."),
            ("counter", "Action resolved after counter chain."),
        ])
        let summary = PostGame.summary(state, lifetime: LifetimeStats())
        XCTAssertEqual(summary.winningMove, "Player 1 placed Red in red.")
        XCTAssertEqual(summary.momentumShift, "Player 1 flipped control by stealing a complete set.")
        let shown = summary.personalized(state.players)
        XCTAssertEqual(shown.winnerName, "You")
        XCTAssertEqual(shown.momentumShift, "You flipped control by stealing a complete set.")
        XCTAssertEqual(shown.winningMove, "You placed Red in red.")
        XCTAssertTrue(shown.players.contains { $0.name == "You" })
        XCTAssertFalse(shown.recentEvents.map(\.message).joined().contains("counter chain"))
    }
}
