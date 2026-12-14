import DealAI
import DealEngine
@testable import DealStats
import XCTest

final class GameReviewRuntimeTests: XCTestCase {
    // Recorded through the same presented actions and draw log as the app.
    private func complete() throws -> (GameLog, MatchRecord) {
        let initial = Engine.createGame(GameConfig(
            players: [
                PlayerConfig(id: "p1", name: "You'); throw Error('literal') // 😃"),
                PlayerConfig(id: "p2", name: "Ada", controller: .bot)
            ],
            seed: 3446, ruleset: Ruleset(winCompleteSets: 1)
        ))
        var state = initial
        var log = GameLog(initial: initial)
        while !Engine.isGameOver(state).done && log.actions.count < 100 {
            let actor = Engine.nextPrompt(state).playerId
            let legal = Engine.getLegalActions(state, actor)
            let choice = try XCTUnwrap(Heuristic.choose(state, actorId: actor, legalActions: legal)?.action)
            let action = Engine.liveAutomationAction(state, choice)
            let result = Engine.applyPresentedAction(state, action)
            XCTAssertNil(result.error)
            log.actions.append(Engine.actionAsRecorded(before: state, after: result.state, action: action))
            state = result.state
        }
        XCTAssertEqual(state.winnerId, "p1")
        return (log, StatsBuilder.matchRecord(state, mode: .practice, surface: .local))
    }

    @MainActor
    func testReviewReadsTheOriginalPaymentAndCanCloseWithoutChangingTheMatch() async throws {
        let (log, source) = try complete()
        let original = log
        let session = GameReviewSession(log: log, source: source)
        XCTAssertNil(session.cached(index: 27))
        let list = try await session.review()
        XCTAssertEqual(list.status, .ready)
        XCTAssertTrue(list.decisions.contains { $0.index == 27 && $0.turn == 4 && $0.kind == "payment" })
        XCTAssertNil(list.position)
        XCTAssertNil(list.detail)
        let payment = try await session.review(index: 27)
        XCTAssertEqual(payment.position?.index, 27)
        XCTAssertEqual(payment.detail?.index, 27)
        XCTAssertEqual(payment, session.cached(index: 27))
        XCTAssertNil(session.cached(index: 26))
        let decision = try XCTUnwrap(log.practiceDecisions(in: log.positions(), source: source).first { $0.id == 27 })
        XCTAssertTrue(decision.doubleRent)
        let result = try await session.review(index: log.actions.count)
        XCTAssertEqual(result.position?.terminal, true)
        XCTAssertNil(result.detail)
        XCTAssertEqual(log, original)
        XCTAssertTrue(source.viewerWon == true)
        session.close()
        XCTAssertNil(session.cached(index: 27))
        do {
            _ = try await session.review(index: 27)
            XCTFail("Closed reviews cannot evaluate again")
        } catch is CancellationError {}
    }

    @MainActor
    func testInvalidSourcesAndPartialActionsDoNotExposeDecisions() async throws {
        let (original, source) = try complete()
        var partial = original
        partial.actions.removeLast()
        var other = source
        other.startedAt += 1
        var online = source
        online.mode = .live_online
        var oversized = original
        oversized.actions = Array(repeating: try XCTUnwrap(original.actions.first), count: 1025)
        for (log, record) in [(partial, source), (original, other), (original, online), (oversized, source)] {
            let session = GameReviewSession(log: log, source: record)
            let report = try await session.review()
            XCTAssertEqual(report.status, .unavailable)
            XCTAssertTrue(report.decisions.isEmpty)
            XCTAssertNil(report.position)
            XCTAssertNil(report.detail)
            session.close()
        }
    }

    @MainActor
    func testPreviewIsNotAGradeAndInterruptedWorkDoesNotEraseScores() async throws {
        let (log, source) = try complete()
        let session = GameReviewSession(log: log, source: source)
        defer { session.close() }
        let preview = try await session.preview(index: 27)
        XCTAssertNil(preview.detail)
        XCTAssertEqual(preview.summary?.evaluated, 0)
        XCTAssertNil(preview.summary?.accuracy)
        XCTAssertNil(session.cached(index: 27))
        let scored = try await session.review(index: 27)
        XCTAssertEqual(scored.position, preview.position)
        XCTAssertEqual(scored.summary?.evaluated, 1)
        let alternatives = try XCTUnwrap(scored.detail?.alternatives)
        let uplift = alternatives.compactMap(\.delta)
        XCTAssertEqual(uplift.count, alternatives.count)
        XCTAssertEqual(scored.summary?.accuracy, 100 - max(0, try XCTUnwrap(uplift.max())))
        XCTAssertTrue(alternatives.contains { $0.status == .worse && $0.estimate.simulations == 0 && $0.estimate.percent == 0 })
        XCTAssertGreaterThan(scored.summary?.total ?? 0, 1)
        let interrupted = Task { try await session.review(index: 1) }
        try await Task.sleep(for: .milliseconds(10))
        interrupted.cancel()
        do {
            let completed = try await interrupted.value
            // A cached or very fast result must still identify only its own move.
            XCTAssertEqual(completed.position?.index, 1)
        } catch is CancellationError {}
        let terminal = try await session.preview(index: log.actions.count)
        XCTAssertTrue(terminal.position?.terminal == true)
        XCTAssertGreaterThanOrEqual(terminal.summary?.evaluated ?? 0, 1)
        XCTAssertEqual(session.cached(index: 27)?.detail, scored.detail)
        XCTAssertEqual(session.cached(index: 27)?.summary, terminal.summary)
    }

    func testInvalidVersionsAndWrongIndexNeverBecomeValidNumbers() {
        let frame = """
        {"version":1,"status":"ready","decisions":[],"position":{"index":1,"terminal":false,
        "before":{"percent":null,"low":0,"high":100,"simulations":2,"censored":2}}}
        """
        let decoded = GameReviewResult.read(frame, index: 1, last: 10)
        XCTAssertEqual(decoded.status, .ready)
        XCTAssertNil(decoded.position?.before.percent)
        XCTAssertEqual(GameReviewResult.read(frame, index: 2, last: 10), .unavailable)
        XCTAssertEqual(GameReviewResult.read(frame.replacingOccurrences(of: "\"version\":1", with: "\"version\":2"),
                                             index: 1, last: 10), .unavailable)
        XCTAssertEqual(GameReviewResult.read(frame + String(repeating: " ", count: 128 * 1024),
                                             index: 1, last: 10), .unavailable)
    }
}
