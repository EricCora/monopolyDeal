@testable import DealEngine
import DealStats
import XCTest

final class MobileGameplayTests: XCTestCase {
    private func makeGame(variant: GameVariant = .classic) -> GameState {
        let seats = [
            PlayerConfig(id: "p1", name: "Ann", controller: .human),
            PlayerConfig(id: "p2", name: "Bo", controller: .human),
        ]
        var game = Engine.createGame(GameConfig(players: seats, seed: 21, variant: variant))
        game.turn = .actionWindow
        game.currentPlayerIndex = 0
        game.players[0].hand = ["debt_collector#1"]
        game.players[1].bank = []
        return game
    }

    func testDebtCollectorPreviewSuppressesBigPlayAtZero() {
        var game = makeGame()
        let legal = Engine.getLegalActions(game, "p1").first { $0.action.type == .play_action && $0.action.cardId == "debt_collector#1" }!

        let broke = PromptCopy.actionPreview(legal, game: game)
        XCTAssertEqual(broke?.hideRiskBadge, true)
        XCTAssertTrue(broke?.previewText.contains("$0") == true || broke?.previewText.lowercased().contains("nothing") == true)

        game.players[1].bank = ["money_2#1"]
        let partial = PromptCopy.actionPreview(legal, game: game)
        XCTAssertEqual(partial?.hideRiskBadge, false)
        XCTAssertTrue(partial?.previewText.contains("$2") == true)
        XCTAssertTrue(partial?.previewText.contains("$5") == true)

        var nm = makeGame(variant: .no_mercy)
        nm.players[0].hand = ["yoink#1"]
        let nmLegal = Engine.getLegalActions(nm, "p1").first { $0.action.type == .play_action && $0.action.cardId == "yoink#1" }!
        let nmDebt = PromptCopy.actionPreview(nmLegal, game: nm)
        XCTAssertTrue(nmDebt?.previewText.lowercased().contains("debt") == true)
        XCTAssertTrue(nmDebt?.previewText.contains("$10") == true)
    }

    func testHandoffDetailDescribesPublicActionWithoutLeakingHands() {
        var game = makeGame()
        game.turn.playsUsed = 1
        game.turnCount = 3
        XCTAssertTrue(PromptCopy.handoffDetail(game, prompt: TurnPrompt(playerId: "p1", text: "", kind: .main)).lowercased().contains("2 plays left"))

        var play = Action(.play_action, playerId: "p1")
        play.cardId = "debt_collector#1"
        play.targetPlayerId = "p2"
        let afterPlay = Engine.applyAction(game, play).state
        XCTAssertTrue(PromptCopy.handoffDetail(afterPlay, prompt: TurnPrompt(playerId: "p2", text: "", kind: .response)).contains("Debt Collector"))

        var accept = Action(.counter_response, playerId: "p2")
        accept.useJustSayNo = false
        let accepted = Engine.applyAction(afterPlay, accept).state
        XCTAssertTrue(PromptCopy.handoffDetail(accepted, prompt: TurnPrompt(playerId: "p2", text: "", kind: .payment)).contains("$5"))
    }
}
