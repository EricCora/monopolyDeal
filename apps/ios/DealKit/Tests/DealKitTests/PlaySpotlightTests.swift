import DealEngine
import DealStats
import XCTest

final class PlaySpotlightTests: XCTestCase {
    private func makeGame(
        variant: GameVariant = .classic,
        humanHand: [String] = [],
        botHand: [String] = [],
        currentIndex: Int = 0
    ) -> GameState {
        let seats = [
            PlayerConfig(id: "p1", name: "You", controller: .human),
            PlayerConfig(id: "p2", name: "Ada", controller: .bot),
        ]
        var game = Engine.createGame(GameConfig(players: seats, seed: 42, variant: variant))
        game.turn = .actionWindow
        game.currentPlayerIndex = currentIndex
        game.players[0].hand = humanHand
        game.players[1].hand = botHand
        return game
    }

    private func apply(_ game: GameState, _ action: Action, file: StaticString = #filePath, line: UInt = #line) -> GameState {
        let result = Engine.applyAction(game, action)
        XCTAssertNil(result.error, file: file, line: line)
        return result.state
    }

    func testDiscardOfActionCardNeverAnnouncesForHumanOrBotInEitherVariant() {
        for variant in [GameVariant.classic, .no_mercy] {
            let filler = ["money_1#1", "money_1#2", "money_1#3", "money_1#4", "money_2#1", "money_2#2", "money_2#3"]
            let actionCard = variant == .no_mercy ? "double_rent_brown_light_blue#1" : "double_rent#1"

            // Human holds 8 cards (7 money + 1 action), taps End Turn, then discards the action card.
            let humanStart = makeGame(variant: variant, humanHand: filler + [actionCard], currentIndex: 0)
            let humanEnding = apply(humanStart, Action(.pass_turn, playerId: "p1"))
            var humanDiscard = Action(.discard_card, playerId: "p1")
            humanDiscard.cardId = actionCard
            let afterHuman = apply(humanEnding, humanDiscard)
            XCTAssertEqual(afterHuman.currentPlayerIndex, 1)
            XCTAssertEqual(afterHuman.discardPile.last, actionCard)
            XCTAssertNil(
                PlaySpotlightResolver.resolve(before: humanEnding, after: afterHuman, viewerId: "p1"),
                "Human discard in \(variant) must never announce as a play"
            )

            // Bot holds 8 cards, ends turn, discards the action card, turn advances to You.
            let botStart = makeGame(variant: variant, botHand: filler + [actionCard], currentIndex: 1)
            let botEnding = apply(botStart, Action(.pass_turn, playerId: "p2"))
            var botDiscard = Action(.discard_card, playerId: "p2")
            botDiscard.cardId = actionCard
            let afterBot = apply(botEnding, botDiscard)
            XCTAssertEqual(afterBot.currentPlayerIndex, 0)
            XCTAssertEqual(afterBot.discardPile.last, actionCard)
            XCTAssertNil(
                PlaySpotlightResolver.resolve(before: botEnding, after: afterBot, viewerId: "p1"),
                "Bot discard in \(variant) must never announce as a play"
            )
        }
    }

    func testRealBotPlayAttributesToEventActorEvenIfTurnChanged() {
        let before = makeGame(variant: .classic, botHand: ["pass_go#1"], currentIndex: 1)
        var playPassGo = Action(.play_action, playerId: "p2")
        playPassGo.cardId = "pass_go#1"
        var after = apply(before, playPassGo)
        // Simulate turn already having advanced back to You.
        after.currentPlayerIndex = 0

        let cue = PlaySpotlightResolver.resolve(before: before, after: after, viewerId: "p1")
        XCTAssertEqual(cue?.cardId, "pass_go#1")
        XCTAssertEqual(cue?.playerId, "p2")
        XCTAssertEqual(cue?.playerName, "Ada")
        XCTAssertEqual(cue?.isJustSayNo, false)
    }

    func testRealBotPlayInNoMercyAttributesFromEventMessage() {
        let seats = [
            PlayerConfig(id: "p1", name: "You", controller: .human),
            PlayerConfig(id: "p2", name: "Ada", controller: .bot),
            PlayerConfig(id: "p3", name: "Sam", controller: .bot),
        ]
        var before = Engine.createGame(GameConfig(players: seats, seed: 42, variant: .no_mercy))
        before.turn = .actionWindow
        before.currentPlayerIndex = 1
        before.players[1].hand = ["double_rent_brown_light_blue#1"]
        before.players[1].properties[.brown] = [PropertyCardPlacement(cardId: "brown_1#1", assignedColor: .brown)]
        var playAction = Action(.play_action, playerId: "p2")
        playAction.cardId = "double_rent_brown_light_blue#1"
        playAction.color = .brown
        let after = apply(before, playAction)

        // Check as viewer p3 (who is not the player currently awaiting the counter prompt).
        let cue = PlaySpotlightResolver.resolve(before: before, after: after, viewerId: "p3")
        XCTAssertEqual(cue?.cardId, "double_rent_brown_light_blue#1")
        XCTAssertEqual(cue?.playerId, "p2")
        XCTAssertEqual(cue?.playerName, "Ada")
        XCTAssertEqual(cue?.isJustSayNo, false)
    }

    func testOwnNonCounterActionDoesNotSpotlight() {
        let before = makeGame(variant: .classic, humanHand: ["pass_go#1"], currentIndex: 0)
        var playPassGo = Action(.play_action, playerId: "p1")
        playPassGo.cardId = "pass_go#1"
        let after = apply(before, playPassGo)

        XCTAssertNil(PlaySpotlightResolver.resolve(before: before, after: after, viewerId: "p1"))
    }

    func testJustSayNoByNonCurrentPlayerAttributesToDefender() {
        let before = makeGame(variant: .classic, humanHand: ["debt_collector#1"], botHand: ["just_say_no#1"], currentIndex: 0)
        var playDebt = Action(.play_action, playerId: "p1")
        playDebt.cardId = "debt_collector#1"
        playDebt.targetPlayerId = "p2"
        let challenged = apply(before, playDebt)
        let sayNoAction = Engine.getLegalActions(challenged, "p2").first { $0.action.useJustSayNo == true }!.action
        let after = apply(challenged, sayNoAction)

        let cue = PlaySpotlightResolver.resolve(before: challenged, after: after, viewerId: "p1")
        XCTAssertEqual(cue?.isJustSayNo, true)
        XCTAssertEqual(cue?.playerId, "p2")
        XCTAssertEqual(cue?.playerName, "Ada")
    }

    func testDiscardOfJustSayNoNeverStamps() {
        let filler = ["money_1#1", "money_1#2", "money_1#3", "money_1#4", "money_2#1", "money_2#2", "money_2#3"]
        let before = makeGame(variant: .classic, humanHand: filler + ["just_say_no#1"], currentIndex: 0)
        let ending = apply(before, Action(.pass_turn, playerId: "p1"))
        var discard = Action(.discard_card, playerId: "p1")
        discard.cardId = "just_say_no#1"
        let after = apply(ending, discard)

        XCTAssertNil(PlaySpotlightResolver.resolve(before: ending, after: after, viewerId: "p1"))
    }

    func testInitialLoadAndUndoReturnNil() {
        let before = makeGame(variant: .classic, botHand: ["pass_go#1"], currentIndex: 1)
        var playPassGo = Action(.play_action, playerId: "p2")
        playPassGo.cardId = "pass_go#1"
        let after = apply(before, playPassGo)

        XCTAssertNil(PlaySpotlightResolver.resolve(before: nil, after: after, viewerId: "p1"))
        XCTAssertNil(PlaySpotlightResolver.resolve(before: after, after: before, viewerId: "p1"))
    }

    func testSpotlightWidthFitsLandscapePhoneAndIPad() {
        // 874x402 landscape iPhone: open band between header and hand is ~200 pt.
        let phoneWidth = PlaySpotlightResolver.cardWidth(wide: false, landscape: true, height: 402)
        XCTAssertLessThanOrEqual(phoneWidth * 1.4 + 36, 200)
        XCTAssertGreaterThanOrEqual(phoneWidth, 70)

        // Even with wide == true (874 > 700), landscape must win over wide.
        let landscapeWideWidth = PlaySpotlightResolver.cardWidth(wide: true, landscape: true, height: 402)
        XCTAssertEqual(landscapeWideWidth, phoneWidth)

        // iPad portrait/landscape keeps a readable full card.
        let padWidth = PlaySpotlightResolver.cardWidth(wide: true, landscape: false, height: 1024)
        XCTAssertGreaterThanOrEqual(padWidth, 180)
        XCTAssertLessThanOrEqual(padWidth, 240)
    }
}
