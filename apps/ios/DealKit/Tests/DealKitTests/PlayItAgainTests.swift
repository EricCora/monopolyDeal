import DealAI
import DealEngine
import DealStats
import XCTest

final class PlayItAgainTests: XCTestCase {
    private func play(_ initial: GameState) throws -> (GameLog, GameState) {
        var game = initial
        var log = GameLog(initial: initial)
        while !Engine.isGameOver(game).done && log.actions.count < 500 {
            let actor = Engine.nextPrompt(game).playerId
            let legal = Engine.getLegalActions(game, actor)
            let choice = try XCTUnwrap(Heuristic.choose(game, actorId: actor, legalActions: legal)?.action)
            let action = Engine.liveAutomationAction(game, choice)
            let result = Engine.applyPresentedAction(game, action)
            XCTAssertNil(result.error)
            log.actions.append(Engine.actionAsRecorded(before: game, after: result.state, action: action))
            game = result.state
        }
        XCTAssertTrue(Engine.isGameOver(game).done)
        return (log, game)
    }

    private func sample(_ seed: Int = 3446) throws -> (GameLog, MatchRecord) {
        let (log, final) = try play(Engine.createGame(GameConfig(
            players: [PlayerConfig(id: "p1", name: "You"), PlayerConfig(id: "p2", name: "Ada", controller: .bot)],
            seed: seed, ruleset: Ruleset(winCompleteSets: 1)
        )))
        return (log, StatsBuilder.matchRecord(final, mode: .practice, surface: .local))
    }

    func testOnAnOpponentsTurnARealDoubleRentCanEndBothWays() throws {
        let (log, match) = try sample()
        let positions = log.positions()
        let choices = log.practiceDecisions(in: positions, source: match)
        XCTAssertTrue(choices.allSatisfy { Engine.nextPrompt(positions[$0.id]).playerId == "p1" })
        let decision = try XCTUnwrap(PracticeDecision.suggested(in: choices, pausedAt: nil))
        XCTAssertEqual(decision.label, "Turn 4 · Double Rent · $2")
        XCTAssertEqual(decision.id, 27)
        XCTAssertEqual(PracticeDecision.suggested(in: choices, pausedAt: 0)?.id, 0)
        let checkpoint = positions[decision.id]
        XCTAssertEqual(Engine.currentPlayer(checkpoint).id, "p2")
        XCTAssertEqual(checkpoint.players[0].hand, ["money_1#3", "debt_collector#3", "red_1#1"])
        XCTAssertEqual(log.actions[decision.id].cards, ["hotel#2"])
        let plays = Engine.getLegalActions(checkpoint, "p1")
        func fork(_ card: String) throws -> GameState {
            let action = try XCTUnwrap(plays.first { $0.action.cards == [card] }?.action)
            let result = Engine.applyPresentedAction(checkpoint, action)
            XCTAssertNil(result.error)
            XCTAssertEqual(result.state.drawPile, checkpoint.drawPile)
            return try play(result.state).1
        }

        let win = try fork("hotel#2")
        let loss = try fork("utility_1#2")
        XCTAssertEqual(win.winnerId, "p1")
        XCTAssertEqual(loss.winnerId, "p2")
        XCTAssertEqual(match.winnerId, "p1")
        XCTAssertEqual(positions[decision.id], checkpoint)
        XCTAssertFalse(decision.detail.contains("#"))
        XCTAssertNil(PracticeResult(source: match, decision: decision, finished: checkpoint))

        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let store = DealStore(directory: directory)
        store.record(match)
        store.saveActiveGame(checkpoint, mode: .practice)
        store.saveReplay(StoredReplay(id: match.id, endedAt: match.endedAt, title: "Original", log: log))
        let originals = try files(directory)
        store.savePractice(try XCTUnwrap(PracticeResult(source: match, decision: decision, finished: win)))
        XCTAssertEqual(store.latestPractice(for: match)?.won, true)
        store.savePractice(try XCTUnwrap(PracticeResult(source: match, decision: decision, finished: loss)))
        let reopened = DealStore(directory: directory)
        XCTAssertEqual(reopened.latestPractice(for: match)?.won, false)
        XCTAssertEqual(reopened.matchHistory(), [match])
        XCTAssertEqual(try files(directory).filter { $0.key != "practiceResults.v1.json" }, originals)
        let data = try XCTUnwrap(try files(directory)["practiceResults.v1.json"])
        XCTAssertEqual(try JSONDecoder().decode([PracticeResult].self, from: data).count, 1)
        reopened.clearStats()
        XCTAssertNil(reopened.latestPractice(for: match))
    }

    private func files(_ dir: URL) throws -> [String: Data] {
        let urls = try FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)
        return try Dictionary(uniqueKeysWithValues: urls.map { ($0.lastPathComponent, try Data(contentsOf: $0)) })
    }

    func testOnlyVerifiedCompletedSoloGamesQualify() throws {
        let (log, record) = try sample(815)
        func allowed(_ log: GameLog, _ match: MatchRecord?) -> Bool {
            !log.practiceDecisions(in: log.positions(), source: match).isEmpty
        }
        XCTAssertTrue(allowed(log, record))
        XCTAssertFalse(allowed(log, nil))
        for mode in [MatchMode.daily_challenge, .nearby, .live_online] {
            var other = record
            other.mode = mode
            XCTAssertFalse(allowed(log, other))
        }
        var other = record
        other.surface = .multiplayer
        XCTAssertFalse(allowed(log, other))
        other = record
        other.startedAt += 1
        XCTAssertFalse(allowed(log, other))
        var broken = log
        broken.actions.removeLast()
        XCTAssertFalse(allowed(broken, record))
        broken = log
        broken.initial.players[1].controller = .human
        XCTAssertFalse(allowed(broken, record))
        broken = log
        broken.initial.drawPile[0] = broken.initial.drawPile[1]
        XCTAssertFalse(allowed(broken, record))
        broken.initial.drawPile[0] = "__hidden__"
        XCTAssertFalse(allowed(broken, record))
        broken = log
        broken.initial.deckVersion = "v2"
        XCTAssertFalse(allowed(broken, record))
        broken = log
        broken.actions.append(Action(.draw_cards, playerId: "missing"))
        XCTAssertFalse(allowed(broken, record))
        broken = log
        broken.initial.currentPlayerIndex = 12
        XCTAssertFalse(allowed(broken, record))
    }
}
