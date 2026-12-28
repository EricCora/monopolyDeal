import DealEngine
import XCTest
@testable import DealStats

final class GameSwitchTests: XCTestCase {
    func testResumeInterruptedExchangeAndCountOnlyOnce() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = DealStore(directory: directory)
        let seats = ["a", "b"].map { PlayerConfig(id: $0, name: $0, controller: .human) }
        let initial = Engine.createGame(GameConfig(players: seats, seed: 5))
        let draw = Action(.draw_cards, playerId: Engine.currentPlayer(initial).id)
        let game = Engine.applyAction(initial, draw).state
        let log = GameLog(initial: initial, actions: [draw])
        let options = MatchOptions(speed: true, speedSeconds: 30, series: MatchSeries())
        store.saveActiveGame(game, mode: .daily_challenge)
        store.saveActiveReplay(log)
        store.saveMatchOptions(options, for: game)
        var next = initial
        next.createdAt += 1000
        let saved = try XCTUnwrap(store.switchGame(to: next, mode: .practice, log: GameLog(initial: next),
                                                  options: MatchOptions(), name: { _ in "Daily" }))
        XCTAssertEqual(saved.log, log)
        XCTAssertEqual(saved.options?.series, options.series)
        var replacement = saved
        replacement.gameState = Engine.applyAction(next, draw).state
        replacement.matchMode = .practice
        replacement.log = GameLog(initial: next, actions: [draw])
        let plan = GameSwitch(active: ActiveGame(timestamp: 0, gameState: game, matchMode: .daily_challenge),
                              log: saved.log, options: try XCTUnwrap(saved.options), insert: replacement, removeId: saved.id)
        try JSONEncoder().encode(plan).write(to: store.url("gameSwitch"))
        try JSONEncoder().encode([replacement]).write(to: store.url("savedGames"))
        let reopened = DealStore(directory: directory)
        XCTAssertEqual(reopened.loadActiveGame()?.matchMode, .daily_challenge)
        XCTAssertEqual(reopened.activeReplay(for: game), log)
        XCTAssertEqual(reopened.matchOptions(for: game).speedSeconds, 30)
        XCTAssertEqual(reopened.savedSlots().map(\.gameState.createdAt), [next.createdAt])
        var finished = game
        finished.winnerId = "a"
        for _ in 0..<2 {
            finished.updatedAt += 1000
            reopened.record(StatsBuilder.matchRecord(finished, mode: .daily_challenge, surface: .local))
        }
        XCTAssertEqual(reopened.matchHistory().count, 1)
        XCTAssertEqual(reopened.dailyChallenge().attempts, 1)
    }
}

extension GameSwitchTests {
    func testLoadingAParkedGameTakesItBackSoCopiesNeverPileUp() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = DealStore(directory: directory)
        let seats = ["a", "b"].map { PlayerConfig(id: $0, name: $0, controller: .human) }
        func played(_ seed: Int) -> GameState {
            var game = Engine.createGame(GameConfig(players: seats, seed: seed))
            game.createdAt = Double(seed * 1000)
            return Engine.applyAction(game, Action(.draw_cards, playerId: Engine.currentPlayer(game).id)).state
        }
        store.saveActiveGame(played(1), mode: .practice)
        try _ = store.switchGame(to: played(2), mode: .practice, log: nil, options: MatchOptions(), name: { _ in "Parked" })
        for _ in 0..<6 {
            let slot = try XCTUnwrap(store.savedSlots().first)
            XCTAssertEqual(slot.parked, true)
            try _ = store.switchGame(to: slot.gameState, mode: .practice, log: nil, options: MatchOptions(),
                                     exchanging: slot, name: { _ in "Parked" })
            XCTAssertEqual(store.savedSlots().count, 1)
        }
    }
}

extension GameSwitchTests {
    func testAFailedSwitchIsNeverReplayedOverLaterMoves() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = DealStore(directory: directory)
        let seats = ["a", "b"].map { PlayerConfig(id: $0, name: $0, controller: .human) }
        func played(_ seed: Int) -> GameState {
            var game = Engine.createGame(GameConfig(players: seats, seed: seed))
            game.createdAt = Double(seed * 1000)
            return Engine.applyAction(game, Action(.draw_cards, playerId: Engine.currentPlayer(game).id)).state
        }
        store.saveActiveGame(played(1), mode: .practice)
        try _ = store.switchGame(to: played(2), mode: .practice, log: nil, options: MatchOptions(), name: { _ in "Parked" })
        let parked = try XCTUnwrap(store.savedSlots().first)
        // A folder in the way makes the options write fail, after the slots and the game were written.
        try? FileManager.default.removeItem(at: store.url("matchOptions"))
        try FileManager.default.createDirectory(at: store.url("matchOptions").appendingPathComponent("x"), withIntermediateDirectories: true)
        XCTAssertThrowsError(try store.switchGame(to: parked.gameState, mode: .practice, log: nil, options: MatchOptions(),
                                                  exchanging: parked, name: { _ in "Parked" }))
        try FileManager.default.removeItem(at: store.url("matchOptions"))
        // The table stayed on game 2, and the player went on with it.
        Thread.sleep(forTimeInterval: 0.01)
        var later = played(2)
        later.turnCount = 9
        store.saveActiveGame(later, mode: .practice)
        let reopened = DealStore(directory: directory)
        XCTAssertEqual(reopened.loadActiveGame()?.gameState.turnCount, 9)
        XCTAssertEqual(reopened.savedSlots().map(\.gameState.createdAt), [1000])
    }

    func testAnUnreadableSwitchDoesNotBlockNewGames() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = DealStore(directory: directory)
        try Data("{broken".utf8).write(to: store.url("gameSwitch"))
        let seats = ["a", "b"].map { PlayerConfig(id: $0, name: $0, controller: .human) }
        let game = Engine.createGame(GameConfig(players: seats, seed: 5))
        try _ = store.switchGame(to: game, mode: .practice, log: nil, options: MatchOptions(), name: { _ in "" })
        XCTAssertEqual(store.loadActiveGame()?.gameState.createdAt, game.createdAt)
    }
}

extension GameSwitchTests {
    func testABestOfThreeScoreIsKeptBeforeTheNextGameHasAMove() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = DealStore(directory: directory)
        let seats = ["a", "b"].map { PlayerConfig(id: $0, name: $0, controller: .human) }
        var next = Engine.createGame(GameConfig(players: seats, seed: 1))
        next.createdAt = 1000
        store.saveActiveGame(next, mode: .hot_seat)
        store.saveMatchOptions(MatchOptions(series: MatchSeries(wins: ["a": 1], gameNumber: 2)), for: next)
        var other = next
        other.createdAt = 2000
        try _ = store.switchGame(to: other, mode: .practice, log: nil, options: MatchOptions(), name: { _ in "Parked" })
        XCTAssertEqual(store.savedSlots().map { $0.options?.series?.wins }, [["a": 1]])
    }

    func testAGameAlreadySavedAsItStandsIsNotParkedAgain() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = DealStore(directory: directory)
        let seats = ["a", "b"].map { PlayerConfig(id: $0, name: $0, controller: .human) }
        let fresh = Engine.createGame(GameConfig(players: seats, seed: 1))
        let saved = Engine.applyAction(fresh, Action(.draw_cards, playerId: Engine.currentPlayer(fresh).id)).state
        try store.upsertSlot(name: "Mine", state: saved, mode: .practice)
        for _ in 0..<6 {
            let slot = try XCTUnwrap(store.savedSlots().first)
            try _ = store.switchGame(to: slot.gameState, mode: .practice, log: nil, options: MatchOptions(), name: { _ in "Parked" })
        }
        XCTAssertEqual(store.savedSlots().map(\.name), ["Mine"])
    }
}
