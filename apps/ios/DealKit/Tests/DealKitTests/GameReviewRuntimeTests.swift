import DealAI
import DealEngine
@testable import DealStats
import XCTest

final class GameReviewRuntimeTests: XCTestCase {
    // Recorded through the same presented actions and draw log as the app.
    private func complete(seats: Int = 2, variant: GameVariant = .classic, goal: Int = 1,
                          seed: Int = 3446) throws -> (GameLog, MatchRecord) {
        let initial = Engine.createGame(GameConfig(
            players: [
                PlayerConfig(id: "p1", name: "You'); throw Error('literal') // 😃"),
                PlayerConfig(id: "p2", name: "Ada", controller: .bot)
            ] + (2..<seats).map { PlayerConfig(id: "p\($0+1)", name: "Bot \($0+1)", controller: .bot) },
            seed: seed, variant: variant, ruleset: Ruleset(winCompleteSets: goal)
        ))
        var state = initial
        var log = GameLog(initial: initial)
        while !Engine.isGameOver(state).done && log.actions.count < 1024 {
            let actor = Engine.nextPrompt(state).playerId
            let legal = Engine.getLegalActions(state, actor)
            let choice = try XCTUnwrap(Heuristic.choose(state, actorId: actor, legalActions: legal)?.action)
            let action = Engine.liveAutomationAction(state, choice)
            let result = Engine.applyPresentedAction(state, action)
            XCTAssertNil(result.error)
            log.actions.append(Engine.actionAsRecorded(before: state, after: result.state, action: action))
            state = result.state
        }
        XCTAssertNotNil(state.winnerId)
        if seats == 2 && goal == 1 && seed == 3446 { XCTAssertEqual(state.winnerId, "p1") }
        return (log, StatsBuilder.matchRecord(state, mode: .practice, surface: .local))
    }

    @MainActor
    func testNativeMultiseatGamesSurviveTheReviewBoundary() async throws {
        // Do not infer cross-language compatibility from a two-seat, one-set
        // example alone. Decode a complete standard match of each variant.
        for (seats, variant) in [(3, GameVariant.classic), (5, .no_mercy)] {
            let (log, source) = try complete(seats: seats, variant: variant, goal: 3)
            let session = GameReviewSession(log: log, source: source)
            defer { session.close() }
            let list = try await session.review()
            XCTAssertEqual(list.status, .ready, "\(seats)-seat \(variant) match")
            XCTAssertFalse(list.decisions.isEmpty)
            let result = try await session.preview(index: log.actions.count)
            XCTAssertEqual(result.position?.terminal, true)
            XCTAssertEqual(result.position?.before.simulations, 0)
            XCTAssertEqual(result.position?.before.percent, source.viewerWon == true ? 100 : 0)
            XCTAssertNil(result.summary?.accuracy)
        }
    }

    /// Reproducible end-to-end timings, opt-in to avoid running simulations
    /// in normal CI. Captures queueing, serialization, JS and decoding.
    @MainActor
    func testReviewLatencyWhenRequested() async throws {
        guard ProcessInfo.processInfo.environment["DEAL_REVIEW_BENCHMARK"] == "1" else { return }
        for (seats, variant, goal) in [(2, GameVariant.classic, 1), (2, .classic, 3), (5, .no_mercy, 3)] {
            let (log, source) = try complete(seats: seats, variant: variant, goal: goal)
            let start = ContinuousClock.now
            let session = GameReviewSession(log: log, source: source)
            defer { session.close() }
            let list = try await session.review()
            XCTAssertEqual(list.status, .ready)
            print("Review \(variant) \(seats)p \(goal) sets · open \(ContinuousClock.now - start)")
            let decisions = list.decisions
            guard let first = decisions.first else { XCTFail("Missing decisions"); return }
            for index in goal == 1 ? [27] : [first.index, decisions[decisions.count / 2].index] {
                let begin = ContinuousClock.now
                let preview = try await session.preview(index: index)
                let reviewed = ContinuousClock.now
                let full = try await session.review(index: index)
                let repeated = ContinuousClock.now
                let warm = try await session.review(index: index)
                let end = ContinuousClock.now
                XCTAssertEqual(preview.status, .ready)
                XCTAssertNotNil(full.detail)
                XCTAssertEqual(preview.position, full.position)
                XCTAssertEqual(warm, full)
                print("Review position \(index) · preview \(reviewed - begin) · detail \(repeated - reviewed) · cached \(end - repeated) · n \(full.position?.before.simulations ?? 0) · censored \(full.position?.before.censored ?? 0)")
            }
        }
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
        let estimate = try XCTUnwrap(payment.detail?.after)
        XCTAssertTrue((0...estimate.simulations).contains(try XCTUnwrap(estimate.wins)))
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
    func testIllustrativeMatchKeepsComparisonsWithoutGrantingAccuracyAfterInterruption() async throws {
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
        XCTAssertEqual(scored.qualification, .illustrative)
        XCTAssertEqual(scored.summary?.evaluated, 0)
        let alternatives = try XCTUnwrap(scored.detail?.alternatives)
        let uplift = alternatives.compactMap(\.delta)
        XCTAssertEqual(uplift.count, alternatives.count)
        XCTAssertNil(scored.summary?.accuracy)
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
        XCTAssertEqual(terminal.summary?.evaluated, 0)
        XCTAssertNil(terminal.summary?.accuracy)
        XCTAssertEqual(session.cached(index: 27)?.detail, scored.detail)
        XCTAssertEqual(session.cached(index: 27)?.summary, terminal.summary)
    }

    @MainActor
    func testCompletedStandardMatchScoresOnlyEvaluatedPromptsAndRetainsAfterCancellation() async throws {
        let (log, source) = try complete(goal: 3, seed: 8)
        let session = GameReviewSession(log: log, source: source)
        defer { session.close() }
        let list = try await session.review()
        XCTAssertEqual(list.qualification, .conditional)
        let index = try XCTUnwrap(list.decisions.last?.index)
        let preview = try await session.preview(index: index)
        XCTAssertNil(preview.summary?.accuracy)
        let result = try await session.review(index: index)
        XCTAssertEqual(result.position, preview.position)
        XCTAssertEqual(result.summary?.evaluated, 1)
        XCTAssertEqual(result.summary?.total, list.decisions.count)
        XCTAssertEqual(result.summary?.accuracy, 100)
        XCTAssertEqual(result.detail?.after.simulations, 0)
        XCTAssertEqual(result.detail?.after.percent, 100)
        let interrupted = Task { try await session.review(index: 1) }
        try await Task.sleep(for: .milliseconds(15))
        interrupted.cancel()
        do { _ = try await interrupted.value } catch is CancellationError {}
        let final = try await session.preview(index: log.actions.count)
        XCTAssertEqual(final.summary, result.summary)
        XCTAssertEqual(session.cached(index: index), result)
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
