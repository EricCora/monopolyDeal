import DealEngine
import Foundation
import JavaScriptCore
import Synchronization

private struct ReviewRecording: Encodable, Sendable {
    let version = 1
    let log: GameLog
    let source: MatchRecord

    // The shared evaluator performs the final replay and winner verification.
    // Bound work here before encoding anything or loading JavaScript.
    func encoded() -> String? {
        let initial = log.initial
        guard source.permitsPractice, source.viewerWon != nil,
              source.variant == initial.variant, source.startedAt == initial.createdAt,
              source.endedAt >= source.startedAt, (1...1024).contains(log.actions.count),
              (2...5).contains(initial.players.count), initial.version == 1,
              initial.deckVersion == "v1", initial.turnCount == 1,
              initial.turn.phase == .draw, initial.pending == nil, initial.winnerId == nil,
              initial.history.isEmpty, initial.drawPile.count <= 115, initial.discardPile.isEmpty,
              initial.players.filter({ $0.controller == .human }).count == 1,
              initial.players.allSatisfy({ $0.hand.count == 5 && $0.bank.isEmpty && $0.properties == PropertyLanes() }),
              source.players == initial.players.map(\.name),
              let data = try? JSONEncoder().encode(self), data.count <= 256 * 1024 else { return nil }
        return String(data: data, encoding: .utf8)
    }
}

/// A session is owned by one opt-in finished replay. No live match, store, or
/// network client is accessible. The serial queue also limits overlap on close.
public final class GameReviewSession: Sendable {
    private static let queue = DispatchQueue(label: "GameReview", qos: .userInitiated)

    private struct State: Sendable {
        var recording: ReviewRecording?
        var token: UUID?
        var cache = [Int?: GameReviewResult]()
        var order = [Int?]()
    }

    private let state: Mutex<State>
    private let evaluator = ReviewEvaluator()

    public init(log: GameLog, source: MatchRecord) {
        state = Mutex(State(recording: ReviewRecording(log: log, source: source)))
    }

    public func cached(index: Int? = nil) -> GameReviewResult? {
        state.withLock { $0.cache[index] }
    }

    public func review(index: Int? = nil) async throws -> GameReviewResult {
        try Task.checkCancellation()
        let token = UUID()
        if let hit = try state.withLock({ state throws -> GameReviewResult? in
            guard let recording = state.recording else { throw CancellationError() }
            state.token = token
            if let index, !(0...recording.log.actions.count).contains(index) { return .unavailable }
            return state.cache[index]
        }) { return hit }

        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                Self.queue.async { [self] in
                    guard let recording = state.withLock({ $0.token == token ? $0.recording : nil }) else {
                        continuation.resume(throwing: CancellationError())
                        return
                    }
                    let result = autoreleasepool {
                        evaluator.review(recording, index: index) { [weak self] in
                            self?.state.withLock { $0.token != token } ?? true
                        }
                    }
                    let current = state.withLock { state in
                        guard state.token == token else { return false }
                        if result.status != .unavailable {
                            state.cache[index] = result
                            state.order.append(index)
                            if state.order.count > 32 {
                                state.cache.removeValue(forKey: state.order.removeFirst())
                            }
                        }
                        return true
                    }
                    if current { continuation.resume(returning: result) }
                    else { continuation.resume(throwing: CancellationError()) }
                }
            }
        } onCancel: {
            self.state.withLock { if $0.token == token { $0.token = nil } }
        }
    }

    public func cancel() {
        state.withLock { $0.token = nil }
    }

    public func close() {
        state.withLock { $0 = State(recording: nil) }
        Self.queue.async { [evaluator] in evaluator.close() }
    }

    deinit {
        Self.queue.async { [evaluator] in evaluator.close() }
    }
}

// JSValue retains its context. Only GameReviewSession.queue accesses and
// releases it, including teardown. A context never handles a second recording.
private final class ReviewEvaluator: @unchecked Sendable {
    private var host: JSValue?

    func close() { host = nil }

    func review(_ recording: ReviewRecording, index: Int?, cancelled: @escaping @Sendable () -> Bool) -> GameReviewResult {
        guard !Thread.isMainThread, !cancelled() else { return .unavailable }
        var opening: Any = NSNull()
        if host == nil {
            guard let json = recording.encoded(),
                  let url = Bundle.module.url(forResource: "GameReview", withExtension: "js"),
                  let script = try? String(contentsOf: url, encoding: .utf8),
                  script.utf8.count <= 1024 * 1024, let context = JSContext() else { return .unavailable }
            context.evaluateScript(script)
            guard context.exception == nil, let object = context.objectForKeyedSubscript("DealGameReview"),
                  object.isObject else { return .unavailable }
            host = object
            opening = json
        }

        // The only native callback is a read-only interruption flag. The
        // plain-data clone helper polls it during simulation, including on seek.
        let deadline = DispatchTime.now() + .seconds(30)
        let interrupted: @convention(block) () -> Bool = { cancelled() || DispatchTime.now() >= deadline }
        host?.context.setObject(interrupted, forKeyedSubscript: "reviewInterrupted" as NSString)
        let position: Any = index.map { $0 as Any } ?? NSNull()
        guard let output = host?.invokeMethod("request", withArguments: [opening, position]),
              output.context.exception == nil, output.isString, !interrupted(),
              let text = output.toString() else {
            close()
            return .unavailable
        }
        let report = GameReviewResult.read(text, index: index, last: recording.log.actions.count)
        if report.status == .unavailable { close() }
        return report
    }
}
