import DealEngine
import DealStats
import XCTest

/// The same cases as `src/test/rival-sets.test.tsx`.
final class RivalSetsTests: XCTestCase {
    private typealias Table = [PropertyColor: [String]]

    private func table(_ rival: Table, _ mine: Table, variant: GameVariant = .classic) -> GameState {
        let seats = [PlayerConfig(id: "p1", name: "Ann", controller: .human), PlayerConfig(id: "p2", name: "Bo", controller: .human)]
        var game = Engine.createGame(GameConfig(players: seats, seed: 13, variant: variant))
        game.turn = .actionWindow
        game.currentPlayerIndex = 0
        for (seat, lanes) in [rival, mine].enumerated() {
            for (color, ids) in lanes {
                game.players[seat].properties[color] = ids.map { PropertyCardPlacement(cardId: $0, assignedColor: color) }
            }
        }
        return game
    }

    /// Ann (the rival) charges Bo, who has to choose cards.
    private func owing(_ rival: Table, _ mine: Table, variant: GameVariant = .classic) -> GameState {
        var game = table(rival, mine, variant: variant)
        let card = variant == .no_mercy ? "yoink#1" : "debt_collector#1"
        game.players[0].hand = [card]
        game.players[1].hand = []
        game.players[1].bank = ["money_1#1"]
        var play = Action(.play_action, playerId: "p1")
        play.cardId = card
        play.targetPlayerId = "p2"
        game = Engine.applyAction(game, play).state
        var accept = Action(.counter_response, playerId: "p2")
        accept.useJustSayNo = false
        let result = Engine.applyAction(game, accept)
        XCTAssertNil(result.error)
        return result.state
    }

    private func marks(_ game: GameState, _ payable: [String], _ selected: [String] = []) -> [String] {
        RivalSets.completingCards(game, payable: payable, selected: selected).sorted()
    }

    func testMarksTheCardThatCompletesTheirSetAndNeverABankCard() {
        let game = owing([.railroad: ["railroad_1#1", "railroad_1#2", "railroad_1#3"]], [.railroad: ["railroad_1#4"]])
        XCTAssertEqual(marks(game, ["money_1#1", "railroad_1#4"]), ["railroad_1#4"])
        XCTAssertEqual(RivalSets.setsCompleted(game, paying: ["money_1#1"]), [])
        XCTAssertEqual(RivalSets.warning(RivalSets.setsCompleted(game, paying: ["railroad_1#4"])), "This completes their Railroad set")
    }

    func testCountsTwoCardsThatCompleteASetTogether() {
        let game = owing([:], [.brown: ["brown_1#1", "brown_1#2"]])
        let payable = ["brown_1#1", "brown_1#2"]
        XCTAssertEqual(marks(game, payable), [])
        XCTAssertEqual(marks(game, payable, ["brown_1#1"]), ["brown_1#2"])
        XCTAssertEqual(marks(game, payable, payable), payable)
        XCTAssertEqual(RivalSets.setsCompleted(game, paying: payable), [.brown])
    }

    func testUsesTheColorAWildWillArriveAs() {
        let rival: Table = [.brown: ["brown_1#1"]]
        let wild = "wild_brown_light_blue#1"
        XCTAssertEqual(marks(owing(rival, [.brown: [wild]]), [wild]), [wild])
        XCTAssertEqual(marks(owing(rival, [.light_blue: [wild]]), [wild]), [])
    }

    func testNeverLetsAnyColorWildsCompleteASetOnTheirOwn() {
        let wilds = ["wild_all#1", "wild_all#2"]
        XCTAssertEqual(RivalSets.setsCompleted(owing([:], [.utility: wilds]), paying: wilds), [])
        XCTAssertEqual(marks(owing([.utility: ["utility_1#1"]], [.utility: wilds]), wilds), wilds)
    }

    func testSendsABuildingToTheirBankNotTheirSet() {
        let game = owing([.brown: ["brown_1#1"]], [.red: ["red_1#1", "red_1#2", "red_1#3", "house#1"]])
        XCTAssertEqual(marks(game, ["house#1"]), [])
    }

    func testCreditsEachCardOnlyWithTheSetItAdds() {
        let game = owing([.brown: ["brown_1#1"], .utility: ["utility_1#1"]], [.brown: ["brown_1#2"], .utility: ["utility_1#2"]])
        let selected = ["brown_1#2", "utility_1#2"]
        XCTAssertEqual(RivalSets.setsAdded(game, by: "brown_1#2", selected: selected), [.brown])
        XCTAssertEqual(RivalSets.setsAdded(game, by: "utility_1#2", selected: selected), [.utility])
    }

    func testNoticesASecondSetOfAColorTheyAlreadyHave() {
        let game = owing([.brown: ["brown_1#1", "brown_1#2", "wild_all#1"]], [.brown: ["wild_brown_light_blue#1"]])
        XCTAssertEqual(marks(game, ["wild_brown_light_blue#1"]), ["wild_brown_light_blue#1"])
    }

    func testStillWorksOnAnOnlineTableWhereHandsAreHidden() {
        for variant in [GameVariant.classic, .no_mercy] {
            var game = owing([.brown: ["brown_1#1"]], [.brown: ["brown_1#2"]], variant: variant)
            for seat in game.players.indices { game.players[seat].hand = game.players[seat].hand.map { _ in "__hidden__" } }
            game.drawPile = game.drawPile.map { _ in "__hidden__" }
            XCTAssertEqual(marks(game, ["brown_1#2"]), ["brown_1#2"])
        }
    }

    func testWorksUnderNoMercy() {
        let game = owing([.brown: ["brown_1#1"]], [.brown: ["brown_1#2"]], variant: .no_mercy)
        XCTAssertEqual(marks(game, ["money_1#1", "brown_1#2"]), ["brown_1#2"])
    }

    func testCaptionsYourOwnProgress() {
        let viewer = table([:], [.red: ["red_1#1", "red_1#2"], .brown: ["brown_1#1"]]).players[1]
        XCTAssertEqual(RivalSets.progressCaption(viewer, .classic, cardId: "red_1#3", colors: [.red]), "You have 2 of 3")
        XCTAssertEqual(RivalSets.progressCaption(viewer, .classic, cardId: "green_1#1", colors: [.green]), "You have 0 of 3")
        XCTAssertEqual(RivalSets.progressCaption(viewer, .classic, cardId: "wild_red_yellow#1", colors: [.red, .yellow]), "Red: 2 of 3")
        XCTAssertEqual(RivalSets.progressCaption(viewer, .classic, cardId: "red_1#3", colors: [.red], excluding: "red_1#2"), "You have 1 of 3")
    }

    func testPicksAForcedDealInEitherOrder() {
        var game = table([.pink: ["pink_1#1"], .red: ["red_1#1"]], [.utility: ["utility_1#1"], .brown: ["brown_1#1"]])
        game.players[0].hand = ["forced_deal#1"]
        var play = Action(.play_action, playerId: "p1")
        play.cardId = "forced_deal#1"
        play.targetPlayerId = "p2"
        game = Engine.applyAction(game, play).state
        var accept = Action(.counter_response, playerId: "p2")
        accept.useJustSayNo = false
        game = Engine.applyAction(game, accept).state
        let picks = Engine.getLegalActions(game, "p1")
        let give = ForcedDealPick(isGive: true, cardId: "pink_1#1")
        let take = ForcedDealPick(isGive: false, cardId: "brown_1#1")
        for (first, second) in [(give, take), (take, give)] {
            let one = RivalSets.forcedDealTap(nil, first, picks: picks)
            XCTAssertEqual(one.selection, first)
            XCTAssertTrue(one.matches.isEmpty)
            let two = RivalSets.forcedDealTap(one.selection, second, picks: picks)
            XCTAssertEqual(two.matches.first?.action.giveCardId, "pink_1#1")
            XCTAssertEqual(two.matches.first?.action.takeCardId, "brown_1#1")
        }
        let other = ForcedDealPick(isGive: true, cardId: "red_1#1")
        XCTAssertEqual(RivalSets.forcedDealTap(give, other, picks: picks).selection, other)
        XCTAssertNil(RivalSets.forcedDealTap(give, give, picks: picks).selection)
    }
}
