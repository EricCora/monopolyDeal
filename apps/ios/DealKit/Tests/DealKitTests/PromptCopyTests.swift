@testable import DealEngine
import DealStats
import XCTest

/// The same cases as `src/test/prompt-copy.test.tsx`, so both platforms say the same thing.
final class PromptCopyTests: XCTestCase {
    private typealias Table = [PropertyColor: [String]]
    private let one: Table = [.red: ["red_1#1"]]

    private func table(_ attacker: Table, _ target: Table, _ hands: ([String], [String]), variant: GameVariant = .classic) -> GameState {
        let seats = [PlayerConfig(id: "p1", name: "Ann", controller: .human), PlayerConfig(id: "p2", name: "House Bot", controller: .human)]
        var game = Engine.createGame(GameConfig(players: seats, seed: 13, variant: variant))
        game.turn = .actionWindow
        game.currentPlayerIndex = 0
        for (seat, lanes) in [attacker, target].enumerated() {
            for (color, ids) in lanes {
                game.players[seat].properties[color] = ids.map { PropertyCardPlacement(cardId: $0, assignedColor: color) }
            }
            game.players[seat].hand = seat == 0 ? hands.0 : hands.1
        }
        return game
    }

    private func apply(_ game: GameState, _ action: Action, file: StaticString = #filePath, line: UInt = #line) -> GameState {
        let result = Engine.applyAction(game, action)
        XCTAssertNil(result.error, file: file, line: line)
        return result.state
    }

    private func play(_ game: GameState, _ cardId: String) -> GameState {
        var action = Action(.play_action, playerId: "p1")
        action.cardId = cardId
        action.targetPlayerId = "p2"
        return apply(game, action)
    }

    private func sayNo(_ game: GameState, _ playerId: String) -> GameState {
        apply(game, Engine.getLegalActions(game, playerId).first { $0.action.useJustSayNo == true }!.action)
    }

    private func copy(_ game: GameState, _ viewer: PlayerId) throws -> CounterCopy {
        guard case .counter(let request) = game.pending else { throw XCTSkip("no counter") }
        return PromptCopy.counter(request, game: game, viewerId: viewer)
    }

    func testTellsTheAttackerWhatWasBlocked() throws {
        for (cardId, name, result) in [
            ("sly_deal#1", "Sly Deal", "You won't take a property."),
            ("forced_deal#1", "Forced Deal", "Nothing gets swapped."),
            ("deal_breaker#1", "Deal Breaker", "You won't take a set."),
            ("debt_collector#1", "Debt Collector", "You won't collect $5."),
        ] {
            let state = sayNo(play(table([.utility: ["utility_1#1"]], [.red: ["red_1#1"], .brown: ["brown_1#1", "brown_1#2"]], ([cardId], ["just_say_no#1"])), cardId), "p2")
            XCTAssertEqual(try copy(state, "p1"), CounterCopy(heading: "House Bot blocked your \(name)", detail: "\(result) Let it stand."))
        }
    }

    func testFollowsAChainToAnyDepth() throws {
        var state = play(table([:], one, (["sly_deal#1", "just_say_no#2"], ["just_say_no#1", "just_say_no#3"])), "sly_deal#1")
        state = sayNo(state, "p2")
        XCTAssertEqual(try copy(state, "p1"), CounterCopy(heading: "House Bot blocked your Sly Deal", detail: "You won't take a property. Answer with Just Say No, or let it stand."))
        state = sayNo(state, "p1")
        XCTAssertEqual(try copy(state, "p2"), CounterCopy(heading: "Ann countered your Just Say No", detail: "Takes your Red property."))
        state = sayNo(state, "p2")
        XCTAssertEqual(try copy(state, "p1").heading, "House Bot blocked your Sly Deal")
    }

    func testNamesASlyDealLossOnlyWhenOnePickIsPossible() throws {
        let single = play(table([:], one, (["sly_deal#1"], [])), "sly_deal#1")
        XCTAssertEqual(try copy(single, "p2"), CounterCopy(heading: "Ann played Sly Deal", detail: "Takes your Red property."))
        let many = play(table([:], [.red: ["red_1#1", "red_1#2"], .pink: ["pink_1#1"], .utility: ["utility_1#1"]], (["sly_deal#1"], [])), "sly_deal#1")
        XCTAssertEqual(try copy(many, "p2").detail, "Takes one of your properties: Pink, Red ×2 or Utility.")
    }

    func testNamesBothSidesOfAForcedDeal() throws {
        let single = play(table([.utility: ["utility_1#1"]], [.pink: ["pink_1#1"]], (["forced_deal#1"], [])), "forced_deal#1")
        XCTAssertEqual(try copy(single, "p2").detail, "Swaps your Pink for their Utility.")
        let many = play(table([.utility: ["utility_1#1"]], [.pink: ["pink_1#1"], .red: ["red_1#1"]], (["forced_deal#1"], [])), "forced_deal#1")
        XCTAssertEqual(try copy(many, "p2").detail, "Swaps one of yours (Pink or Red) for their Utility.")
    }

    func testNamesADealBreakerSetOnlyWhenOneIsComplete() throws {
        let single = play(table([:], [.brown: ["brown_1#1", "brown_1#2"]], (["deal_breaker#1"], [])), "deal_breaker#1")
        XCTAssertEqual(try copy(single, "p2").detail, "Takes your complete Brown set.")
        let many = play(table([:], [.brown: ["brown_1#1", "brown_1#2"], .utility: ["utility_1#1", "utility_1#2"]], (["deal_breaker#1"], [])), "deal_breaker#1")
        XCTAssertEqual(try copy(many, "p2").detail, "Takes one complete set: Brown or Utility.")
    }

    func testKeepsTheAmountForAPayment() throws {
        let state = play(table([:], [.red: ["red_1#1"], .brown: ["brown_1#1", "brown_1#2"]], (["debt_collector#1"], [])), "debt_collector#1")
        XCTAssertEqual(try copy(state, "p2").detail, "Debt Collector: pay $5 unless you stop it.")
    }

    func testSaysWhatANoMercyCardTakes() throws {
        var game = table([:], one, (["unfair_trade#a"], []), variant: .no_mercy)
        game.players[0].bank = ["money_1#1"]
        game.players[1].bank = ["money_4#1"]
        XCTAssertEqual(try copy(play(game, "unfair_trade#a"), "p2").detail, "Swaps your $4 Bank for their $1 Bank.")
    }

    private func accept(_ game: GameState, _ playerId: String) -> GameState {
        var action = Action(.counter_response, playerId: playerId)
        action.useJustSayNo = false
        return apply(game, action)
    }

    func testNamesWhoWasNotCollectedFromWhenSeveralPlayersOwe() throws {
        let seats = [("p1", "Ann"), ("p2", "House Bot"), ("p3", "Riley")].map { PlayerConfig(id: $0.0, name: $0.1, controller: .human) }
        var state = Engine.createGame(GameConfig(players: seats, seed: 13))
        state.turn = .actionWindow
        state.currentPlayerIndex = 0
        state.players[0].hand = ["its_my_birthday#1"]
        state.players[1].hand = []
        state.players[1].bank = ["money_2#1"]
        state.players[2].hand = ["just_say_no#1"]
        state.players[2].bank = ["money_2#2"]
        var birthday = Action(.play_action, playerId: "p1")
        birthday.cardId = "its_my_birthday#1"
        state = apply(state, birthday)
        var blocking = state
        blocking.players[1].hand = ["just_say_no#2"]
        XCTAssertEqual(try copy(sayNo(blocking, "p2"), "p1").detail, "You won't collect $2 from House Bot. Let it stand.")
        state = accept(state, "p2")
        var pay = Action(.pay_request, playerId: "p2")
        pay.cards = ["money_2#1"]
        state = apply(state, pay)
        XCTAssertEqual(try copy(sayNo(state, "p3"), "p1").detail, "You won't collect $2 from Riley. Let it stand.")
    }

    func testSaysARepossessionTakesNothing() throws {
        for (lanes, detail) in [
            (Table(), "Nothing is taken: you have no properties."),
            (one, "Nothing is taken: you keep your only property."),
        ] {
            let state = play(table([:], lanes, (["repossession#1"], []), variant: .no_mercy), "repossession#1")
            XCTAssertEqual(try copy(state, "p2").detail, detail)
        }
    }

    private func shacked(_ target: Table, _ cardId: String, color: PropertyColor? = nil) -> GameState {
        var game = table(one, target, ([cardId], []), variant: .no_mercy)
        game.players[1].properties[.red].append(PropertyCardPlacement(cardId: "shack#1", assignedColor: .red, attachedToCardId: "red_1#1"))
        var action = Action(.play_action, playerId: "p1")
        action.cardId = cardId
        action.color = color
        return apply(game, action)
    }

    func testIncludesAnAttachedShackInWhatMarketCrashTakes() throws {
        XCTAssertEqual(try copy(shacked(one, "market_crash#1"), "p2").detail, "Takes your Red property and its Shack.")
        XCTAssertEqual(try copy(shacked([.red: ["red_1#1", "red_1#2"], .pink: ["pink_1#1"]], "market_crash#1"), "p2").detail,
                       "Takes one of your properties: Pink or Red ×2 (1 with a Shack).")
    }

    func testIncludesAnAttachedShackInWhatSuperSlyDealTakes() throws {
        XCTAssertEqual(try copy(shacked(one, "super_sly_deal#1", color: .red), "p2").detail, "Takes your Red property and its Shack.")
        XCTAssertEqual(try copy(shacked([.red: ["red_1#1", "red_1#2"]], "super_sly_deal#1", color: .red), "p2").detail,
                       "Takes all of these: Red ×2 (1 with a Shack).")
    }

    func testNeverClaimsABiggerPaymentThanThePayerCanMake() throws {
        let short = play(table([:], [.brown: ["brown_1#1"]], (["debt_collector#1"], ["just_say_no#1"])), "debt_collector#1")
        XCTAssertEqual(try copy(short, "p2").detail, "Debt Collector: pay $1, all you have of the $5, unless you stop it.")
        XCTAssertEqual(try copy(sayNo(short, "p2"), "p1").detail, "You won't collect $1. Let it stand.")
        let broke = play(table([:], [:], (["debt_collector#1"], ["just_say_no#1"])), "debt_collector#1")
        XCTAssertEqual(try copy(broke, "p2").detail, "Debt Collector: you have nothing to pay the $5 with.")
        XCTAssertEqual(try copy(sayNo(broke, "p2"), "p1").detail, "House Bot had nothing to pay with. Let it stand.")
    }

    func testTellsAPayerHoldingOnlyZeroValueCardsThatTheyStillGoOver() throws {
        let one0 = play(table([:], [.brown: ["wild_all#1"]], (["debt_collector#1"], ["just_say_no#1"])), "debt_collector#1")
        XCTAssertEqual(try copy(one0, "p2").detail, "Debt Collector: your $0 card still goes toward the $5, unless you stop it.")
        XCTAssertEqual(try copy(sayNo(one0, "p2"), "p1").detail, "You won't get House Bot's $0 card. Let it stand.")
        let two0 = play(table([:], [.brown: ["wild_all#1"], .red: ["wild_all#2"]], (["debt_collector#1"], ["just_say_no#1"])), "debt_collector#1")
        XCTAssertEqual(try copy(two0, "p2").detail, "Debt Collector: your $0 cards still go toward the $5, unless you stop it.")
        XCTAssertEqual(try copy(sayNo(two0, "p2"), "p1").detail, "You won't get House Bot's $0 cards. Let it stand.")
    }

    func testCountsNoMercyDebtForWhatAPayerCannotCover() throws {
        let short = play(table([:], [.brown: ["brown_1#1"]], (["yoink#1"], ["just_say_no#1"]), variant: .no_mercy), "yoink#1")
        XCTAssertEqual(try copy(short, "p2").detail, "Yoink!: pay $1, all you have, and owe $9 as a debt, unless you stop it.")
        XCTAssertEqual(try copy(sayNo(short, "p2"), "p1").detail, "You won't collect $1 now or a $9 debt. Let it stand.")
        let broke = play(table([:], [:], (["yoink#1"], ["just_say_no#1"]), variant: .no_mercy), "yoink#1")
        XCTAssertEqual(try copy(broke, "p2").detail, "Yoink!: owe $10 as a debt, unless you stop it.")
        XCTAssertEqual(try copy(sayNo(broke, "p2"), "p1").detail, "You won't collect a $10 debt. Let it stand.")
        var chipless = play(table([:], [.brown: ["brown_1#1"]], (["yoink#1"], []), variant: .no_mercy), "yoink#1")
        chipless.players[1].debtChipsRemaining = 0
        XCTAssertEqual(try copy(chipless, "p2").detail, "Yoink!: pay $1, all you have of the $10, unless you stop it.")
    }

    func testSaysWhatABotTookOnceItHasPicked() throws {
        var state = play(table([:], one, (["sly_deal#1"], [])), "sly_deal#1")
        var accept = Action(.counter_response, playerId: "p2")
        accept.useJustSayNo = false
        state = apply(state, accept)
        state = apply(state, Engine.getLegalActions(state, "p1")[0].action)
        let event = try XCTUnwrap(state.history.last)
        XCTAssertEqual(PromptCopy.lossLine(state, event: event, viewerId: "p2"), "Ann took your Red property.")
        XCTAssertNil(PromptCopy.lossLine(state, event: event, viewerId: "p1"))
    }

    func testKeepsPickerHeadlinesShort() {
        let deal = PendingDeal(sourcePlayerId: "p1", targetPlayerId: "p2", actionCardId: "x")
        XCTAssertEqual(PromptCopy.selectionHeadline(.slyDeal(deal)), "Steal a property")
        XCTAssertEqual(PromptCopy.selectionHeadline(.forcedDeal(deal)), "Swap properties")
        XCTAssertEqual(PromptCopy.selectionHeadline(.dealBreaker(deal)), "Steal a set")
        XCTAssertEqual(PromptCopy.selectionHeadline(.rent(PendingRent(sourcePlayerId: "p1", actionCardId: "x", color: .red, amount: 3))), "Choose who pays")
        XCTAssertNil(PromptCopy.selectionHeadline(nil))
    }

    func testOffersCancelOnlyOnTheRentTarget() {
        let rent = PendingInteraction.rent(PendingRent(sourcePlayerId: "p1", actionCardId: "x", color: .red, amount: 3))
        XCTAssertTrue(PromptCopy.canCancelPick(rent, canUndo: true))
        XCTAssertFalse(PromptCopy.canCancelPick(rent, canUndo: false))
        let deal = PendingDeal(sourcePlayerId: "p1", targetPlayerId: "p2", actionCardId: "x")
        for pending: PendingInteraction in [.slyDeal(deal), .forcedDeal(deal), .dealBreaker(deal)] {
            XCTAssertFalse(PromptCopy.canCancelPick(pending, canUndo: true))
        }
    }
}
