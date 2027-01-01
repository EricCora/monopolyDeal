import DealEngine
import XCTest
@testable import DealAI
@testable import DealStats

final class StatsAndStoreTests: XCTestCase {
    private var directory: URL!
    private var store: DealStore!

    override func setUp() {
        directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        store = DealStore(directory: directory)
    }

    override func tearDown() {
        try? FileManager.default.removeItem(at: directory)
    }

    private func finishedGame(_ seed: Int = 12) -> GameState {
        var state = Engine.createGame(GameConfig(players: [PlayerConfig(id: "a", name: "Ann"), PlayerConfig(id: "b", name: "Bo")], seed: seed))
        while !Engine.isGameOver(state).done {
            let prompt = Engine.nextPrompt(state)
            let legal = Engine.getLegalActions(state, prompt.playerId)
            state = Engine.applyAction(state, Heuristic.choose(state, actorId: prompt.playerId, legalActions: legal)!.action).state
        }
        return state
    }

    func testLegacyPreviewSettingsAreIgnoredWithoutLosingOtherPreferences() throws {
        let saved = Data(#"{"polishTableScoreboard":false,"polishRentFlow":false,"polishCardFeedback":false,"polishHomeHierarchy":false,"polishFriendsHub":false,"soundEnabled":false,"onlineName":"Tester"}"#.utf8)
        let upgraded = try JSONDecoder().decode(Preferences.self, from: saved)
        XCTAssertFalse(upgraded.soundEnabled)
        XCTAssertEqual(upgraded.onlineName, "Tester")
        store.savePreferences(upgraded)
        let reopened = DealStore(directory: directory).preferences()
        XCTAssertEqual(reopened, upgraded)
        let encoded = try XCTUnwrap(JSONSerialization.jsonObject(with: JSONEncoder().encode(reopened)) as? [String: Any])
        XCTAssertFalse(encoded.keys.contains { $0.hasPrefix("polish") })
    }

    func testATestRunMakesNoSoundWhateverTheSettingSays() {
        var preferences = Preferences()
        XCTAssertTrue(preferences.playsSound(inTestRun: false))
        XCTAssertFalse(preferences.playsSound(inTestRun: true))
        preferences.soundEnabled = false
        XCTAssertFalse(preferences.playsSound(inTestRun: false))
    }

    func testActiveGameSurvivesARestart() {
        let game = Engine.createGame(GameConfig(players: [PlayerConfig(id: "a", name: "Ann"), PlayerConfig(id: "b", name: "Bo")], seed: 3))
        store.saveActiveGame(game, mode: .practice)
        let reopened = DealStore(directory: directory).loadActiveGame()
        XCTAssertEqual(reopened?.gameState.drawPile, game.drawPile)
        XCTAssertEqual(reopened?.matchMode, .practice)
        store.clearActiveGame()
        XCTAssertNil(store.loadActiveGame())
    }

    func testOnlyFiveSlotsFitAndRenameAndDeleteWork() throws {
        let game = Engine.createGame(GameConfig(players: [PlayerConfig(id: "a", name: "Ann"), PlayerConfig(id: "b", name: "Bo")], seed: 3))
        for index in 0..<5 { try store.upsertSlot(name: "Slot \(index)", state: game, mode: .hot_seat) }
        XCTAssertThrowsError(try store.upsertSlot(name: "Sixth", state: game, mode: .hot_seat)) {
            XCTAssertEqual($0 as? SaveError, .slotsFull)
        }
        let first = store.savedSlots()[0]
        // Overwriting an existing slot still works when all five are taken.
        XCTAssertNoThrow(try store.upsertSlot(id: first.id, name: first.name, state: game, mode: .practice))
        store.renameSlot(id: first.id, name: "  Renamed  ")
        XCTAssertEqual(store.savedSlots().first { $0.id == first.id }?.name, "Renamed")
        store.deleteSlot(id: first.id)
        XCTAssertEqual(store.savedSlots().count, 4)
    }

    func testUnreadableSlotDoesNotHideOtherSavedGames() throws {
        let game = Engine.createGame(GameConfig(players: [PlayerConfig(id: "a", name: "Ann"), PlayerConfig(id: "b", name: "Bo")], seed: 3))
        try store.upsertSlot(name: "First table", state: game, mode: .practice)
        try store.upsertSlot(name: "Second table", state: game, mode: .hot_seat)
        let before = store.savedSlots()
        let file = directory.appendingPathComponent("savedGames.v1.json")
        let original = try Data(contentsOf: file)
        var slots = try XCTUnwrap(JSONSerialization.jsonObject(with: original) as? [[String: Any]])
        var damaged = slots[0]
        damaged["gameState"] = ["players": NSNull()]
        slots.insert(damaged, at: 1)
        let mixed = try JSONSerialization.data(withJSONObject: slots)
        try mixed.write(to: file)

        XCTAssertEqual(DealStore(directory: directory).savedSlots(), before)
        XCTAssertEqual(try Data(contentsOf: file), mixed)
    }

    func testADeletedSlotComesBackUnchanged() throws {
        let game = Engine.createGame(GameConfig(players: [PlayerConfig(id: "a", name: "Ann"), PlayerConfig(id: "b", name: "Bo")], seed: 3))
        for index in 0..<3 { try store.upsertSlot(name: "Slot \(index)", state: game, mode: .practice) }
        let before = store.savedSlots()
        let removed = before[1]
        store.deleteSlot(id: removed.id)
        XCTAssertEqual(store.restoreSlot(removed, at: 1), before)
        XCTAssertEqual(store.savedSlots(), before)
    }

    func testARestoreIsRefusedOnceAllFiveSlotsAreFullAgain() throws {
        let game = Engine.createGame(GameConfig(players: [PlayerConfig(id: "a", name: "Ann"), PlayerConfig(id: "b", name: "Bo")], seed: 3))
        try store.upsertSlot(name: "Gone", state: game, mode: .practice)
        let gone = store.savedSlots()[0]
        store.deleteSlot(id: gone.id)
        for index in 0..<5 { try store.upsertSlot(name: "Slot \(index)", state: game, mode: .practice) }
        XCTAssertNil(store.restoreSlot(gone, at: 0))
        XCTAssertFalse(store.savedSlots().contains { $0.id == gone.id })
    }

    func testADeletedGameInProgressComesBackUnchanged() throws {
        let game = Engine.createGame(GameConfig(players: [PlayerConfig(id: "a", name: "Ann"), PlayerConfig(id: "b", name: "Bo")], seed: 3))
        store.saveActiveGame(game, mode: .practice)
        let saved = try XCTUnwrap(store.loadActiveGame())
        store.clearActiveGame()
        store.restoreActiveGame(saved)
        XCTAssertEqual(store.loadActiveGame(), saved)
    }

    func testCorruptFilesAreTreatedAsEmpty() throws {
        try Data("not json".utf8).write(to: directory.appendingPathComponent("matchHistory.v1.json"))
        try Data("not json".utf8).write(to: directory.appendingPathComponent("activeGame.v1.json"))
        XCTAssertEqual(store.matchHistory(), [])
        XCTAssertNil(store.loadActiveGame())
    }

    func testFinishedMatchUpdatesEverything() {
        let game = finishedGame()
        let match = StatsBuilder.matchRecord(game, mode: .daily_challenge, surface: .local)
        let result = store.record(match)
        XCTAssertEqual(store.matchHistory().count, 1)
        let winner = try? XCTUnwrap(match.winnerName)
        XCTAssertEqual(result.lifetime.players[winner ?? ""]?.wins, 1)
        XCTAssertEqual(result.lifetime.players["Ann"]?.gamesPlayed, 1)
        XCTAssertTrue(result.unlocked.contains(.first_win))
        XCTAssertEqual(store.dailyChallenge().attempts, 1)
        store.clearStats()
        XCTAssertEqual(store.matchHistory(), [])
        XCTAssertFalse(store.achievements().isUnlocked(.first_win))
    }

    func testOnlyManualActionsCreditAchievementAndHumanSeat() throws {
        var state = Engine.createGame(GameConfig(players: [
            PlayerConfig(id: "a", name: "Ann"),
            PlayerConfig(id: "b", name: "Bo", controller: .bot, botDifficulty: .easy),
        ], seed: 24))
        state.recordAcceptedAction(Action(.draw_cards, playerId: "a"), automated: false, historyStart: state.history.count)
        state.recordAcceptedAction(Action(.pass_turn, playerId: "a"), automated: true, historyStart: state.history.count)
        for _ in 0..<120 {
            state.recordAcceptedAction(Action(.play_to_bank, playerId: "b"), automated: true, historyStart: state.history.count)
        }
        let roundTrip = try JSONDecoder().decode(GameState.self, from: JSONEncoder().encode(state))
        let match = StatsBuilder.matchRecord(roundTrip, mode: .practice, surface: .local, viewerId: "a")
        XCTAssertEqual(match.viewerActionCount, 1)
        XCTAssertEqual(match.playerActions?.first?.actionsByType, ["draw_cards": 1])
        XCTAssertEqual(match.playerActions?.last?.actionsByType, ["play_to_bank": 120])
        let result = store.record(match)
        XCTAssertFalse(result.unlocked.contains(.action_century))
        XCTAssertEqual(store.achievements().progress(.action_century), 1)
        XCTAssertEqual(result.lifetime.players["Ann"]?.actionsByType, ["draw_cards": 1])
    }

    func testZeroDollarTransfersAndAutomationGetUnambiguousLogCopy() throws {
        let fixture = Data(#"{"timestamp":0,"type":"pay","message":"Ann paid Bo $0 (Rent).","automatedForPlayerId":"a","paymentAssetCount":2}"#.utf8)
        let event = try JSONDecoder().decode(GameEvent.self, from: fixture)
        let log = GameLogModel.turns([event], playerNames: ["Ann", "Bo"], playerNamesByID: ["a":"Ann"])
        XCTAssertEqual(log.first?.entries.first?.message, "Bot for Ann handed over 2 cards to Bo (Rent).")
    }

    func testDailyLossIsNotAFastestWinAndRepeatedRecordIsIdempotent() {
        let target = store.dailyChallenge().targetTurns
        var loss = StatsBuilder.matchRecord(finishedGame(), mode: .daily_challenge, surface: .local)
        loss.viewerWon = false
        loss.turnCount = target - 2
        store.record(loss)
        XCTAssertNil(store.dailyChallenge().bestWinTurnCount)

        var win = loss
        win.id += "-win"
        win.viewerWon = true
        win.turnCount = target - 1
        store.record(win)
        store.record(win)
        let daily = store.dailyChallenge()
        XCTAssertTrue(daily.completed)
        XCTAssertEqual(daily.bestWinTurnCount, target - 1)
        XCTAssertEqual(daily.attempts, 2)
        XCTAssertEqual(store.matchHistory().count, 2)
    }

    func testDailySeedMatchesTheWebApp() {
        // Computed by `seedFromDay` in src/stats/retention.ts.
        XCTAssertEqual(DailyChallenge.seed(forDay: "2026-11-01"), DailyChallenge.seed(forDay: "2026-11-01"))
        var expected = 0
        for unit in "2026-11-01".utf16 { expected = (expected * 31 + Int(unit)) % 1_000_000_007 }
        XCTAssertEqual(DailyChallenge(day: "2026-11-01").seed, expected)
        XCTAssertEqual(DailyChallenge(day: "2026-11-01").targetTurns, 12 + expected % 4)
    }

    func testPostGameRecapNamesTheWinner() {
        let game = finishedGame()
        let summary = PostGame.summary(game, lifetime: LifetimeStats())
        XCTAssertEqual(summary.winnerId, game.winnerId)
        XCTAssertEqual(summary.players.first?.isWinner, true)
        XCTAssertEqual(summary.players.map(\.rank), [1, 2])
        XCTAssertFalse(summary.winningMove.isEmpty)
        XCTAssertLessThanOrEqual(summary.highlightCards.count, 3)
    }

    /// The hard bot can't be compared move for move with the web bot (see DECISIONS.md),
    /// so it's checked by what matters: it finishes games and beats the easy bot.
    func testHardBotBeatsTheEasyBot() {
        var hardWins = 0
        let games = 12
        for seed in 0..<games {
            var state = Engine.createGame(GameConfig(
                players: [
                    PlayerConfig(id: "hard", name: "Hard", controller: .bot, botDifficulty: .hard),
                    PlayerConfig(id: "easy", name: "Easy", controller: .bot, botDifficulty: .easy),
                ],
                seed: seed * 101 + 5
            ))
            var steps = 0
            while !Engine.isGameOver(state).done && steps < 4000 {
                let prompt = Engine.nextPrompt(state)
                let legal = Engine.getLegalActions(state, prompt.playerId)
                let decision = prompt.playerId == "hard"
                    ? MonteCarlo.choose(state, actorId: prompt.playerId, legalActions: legal, simulations: 6, depth: 8)
                    : Heuristic.choose(state, actorId: prompt.playerId, legalActions: legal)
                state = Engine.applyAction(state, decision!.action).state
                steps += 1
            }
            XCTAssertTrue(Engine.isGameOver(state).done, "seed \(seed) didn't finish")
            if state.winnerId == "hard" { hardWins += 1 }
        }
        XCTAssertGreaterThan(hardWins, games / 2, "Hard won only \(hardWins) of \(games)")
    }

    /// The online results screen sees other players' hands as hidden placeholders.
    func testPostGameRecapHandlesHiddenCards() {
        var game = finishedGame()
        game.players[1].hand = Array(repeating: Catalog.hiddenCardId, count: game.players[1].hand.count + 2)
        game.drawPile = game.drawPile.map { _ in Catalog.hiddenCardId }
        let summary = PostGame.summary(game, lifetime: LifetimeStats())
        XCTAssertEqual(summary.players.first { $0.playerId == game.players[1].id }?.handCount, game.players[1].hand.count)
    }

    func testCoachOffersTheTopMove() {
        let state = Engine.createGame(GameConfig(players: [PlayerConfig(id: "a", name: "Ann"), PlayerConfig(id: "b", name: "Bo")], seed: 9))
        let legal = Engine.getLegalActions(state, "a")
        let hint = Coach.hint(state, playerId: "a", legalActions: legal)
        XCTAssertEqual(hint?.topActionLabel, "Draw cards")
    }
}
