import DealEngine
import DealStats
import Foundation
import Observation

extension GameReviewEstimate {
    /// Only the evaluator can certify a visible terminal move. A sampled 100%
    /// is not a proof, nor is the real outcome after any later draw.
    var immediateResult: String? {
        guard simulations == 0, censored == 0, low == high, low == percent else { return nil }
        if low == 100 { return "Wins now" }
        if low == 0 { return "Loses now" }
        return nil
    }
    /// A missing estimate, a completed result and a 0% estimate are different things.
    var reviewPercent: Int? {
        guard let percent, 0 <= low, low <= percent, percent <= high, high <= 100,
              censored >= 0, simulations > censored || immediateResult != nil else { return nil }
        return percent
    }
    var trialWins: String? {
        guard let wins, wins >= 0, wins <= simulations, simulations > 0, censored == 0,
              reviewPercent != nil else { return nil }
        return "\(wins)/\(simulations)"
    }

    func display(_ tier: GameReviewQualification) -> String {
        if tier == .conditional || immediateResult != nil { return reviewPercent.map { "\($0)%" } ?? "Withheld" }
        return tier == .illustrative ? trialWins ?? "Withheld" : "Withheld"
    }

    func chartValue(_ tier: GameReviewQualification) -> CGFloat? {
        if tier == .conditional, let reviewPercent { return CGFloat(reviewPercent) }
        guard tier == .illustrative, trialWins != nil, let wins else { return nil }
        return 100 * CGFloat(wins) / CGFloat(simulations)
    }
    var reviewInterval: String { "\(low)–\(high)%" }
}

extension GameReviewAlternative {
    var reviewStatus: String {
        switch status {
        case .supported: "Clear gain"
        case .worse: "Your move ahead"
        case .uncertain: "Too close"
        case .sensitive: "Models differ"
        case .insufficient: "Withheld"
        }
    }

    var reviewDelta: String {
        guard let delta, status != .insufficient, estimate.reviewPercent != nil else { return "Withheld" }
        func signed(_ value: Int) -> String { value > 0 ? "+\(value)" : "\(value)" }
        return "\(signed(delta)) pp (\(signed(low)) to \(signed(high)))"
    }
}

extension GameReviewResult {
    var canCompare: Bool {
        guard let position, !position.terminal, let detail, position.index == detail.index,
              detail.after.reviewPercent != nil, position.before.reviewPercent != nil else { return false }
        return true
    }

    /// No view-side grading from a change in odds between consecutive positions.
    var supportedMove: GameReviewAlternative? {
        guard canCompare, let detail, let best = detail.best, detail.alternatives.indices.contains(best)
        else { return nil }
        let move = detail.alternatives[best]
        guard move.status == .supported, move.estimate.reviewPercent != nil, let delta = move.delta,
              move.low > 0, move.low <= delta, delta <= move.high, move.high <= 100 else { return nil }
        return move
    }

    var reviewAward: GameReviewDetail.Award? {
        guard qualification == .conditional || qualification == .illustrative,
              canCompare, let detail, let award = detail.award else { return nil }
        switch award {
        case .blunder: return supportedMove == nil ? nil : award
        case .brilliant:
            guard let choice = decisions.first(where: { $0.index == detail.index }),
                  !detail.alternatives.isEmpty, detail.alternatives.count == choice.choices - 1,
                  detail.alternatives.allSatisfy({ $0.status == .worse && $0.estimate.reviewPercent != nil && $0.high < 0 })
            else { return nil }
            return award
        }
    }

    var comparisonNote: String {
        guard let detail else { return "No choice to compare here." }
        if detail.after.immediateResult != nil, detail.after.percent == 100 { return "You won on this move." }
        if detail.alternatives.contains(where: { $0.estimate.immediateResult != nil && $0.estimate.percent == 100 }) {
            return "You had an immediate win."
        }
        if detail.after.immediateResult == "Loses now" { return "This move ends the match in a loss." }
        if detail.alternatives.contains(where: { $0.estimate.immediateResult == "Loses now" }) {
            return "One option loses immediately."
        }
        guard canCompare, !detail.alternatives.isEmpty,
              !detail.alternatives.contains(where: { $0.status == .insufficient || $0.estimate.reviewPercent == nil })
        else { return "Too little evidence to rank these moves." }
        if detail.alternatives.contains(where: { $0.status == .sensitive }) {
            return "The models disagree about this choice."
        }
        if detail.alternatives.allSatisfy({ $0.status == .worse }) {
            return "Your move led the tested options."
        }
        return "Too close to call. No clear advantage."
    }

    func choiceLabel(expanded: Bool) -> String {
        if expanded && reviewAward == .blunder { return "Blunder" }
        if reviewAward == .brilliant { return "Brilliant" }
        if let delta = supportedMove?.delta { return "+\(delta) pp" }
        guard let detail else { return expanded ? "Not checked" : "View" }
        if detail.after.immediateResult == "Wins now" { return "Won here" }
        if detail.after.immediateResult == "Loses now" { return "Lost here" }
        if detail.alternatives.contains(where: { $0.estimate.immediateResult == "Wins now" }) { return "Win available" }
        if detail.alternatives.contains(where: { $0.estimate.immediateResult == "Loses now" }) { return "Risk avoided" }
        if detail.alternatives.isEmpty || !canCompare || detail.alternatives.contains(where: { $0.status == .insufficient }) { return "No estimate" }
        if detail.alternatives.allSatisfy({ $0.status == .worse }) { return "Ahead" }
        if detail.alternatives.contains(where: { $0.status == .sensitive }) { return "Models differ" }
        return "Too close"
    }
}

/// Lives only as long as this opt-in, finished-game replay. All simulation, validation
/// and grading happen on the session's serial background queue, not in SwiftUI.
@MainActor
@Observable
final class GameReviewModel {
    enum Phase { case loading, ready, unavailable, failed }

    private let session: GameReviewSession
    private let last: Int
    @ObservationIgnored private var job: Task<Void, Never>?
    @ObservationIgnored private var closed = false

    private(set) var phase: Phase = .loading
    private(set) var tier: GameReviewQualification = .withhold
    private(set) var index = 0
    private(set) var busy = false
    private(set) var incomplete = false
    private(set) var skipped = Set<Int>()
    private(set) var decisions: [GameReviewDecision] = []
    private(set) var frames: [Int: GameReviewResult] = [:]
    private(set) var summary: GameReviewSummary?

    /// Only a visibility filter; both practice reconstruction and the evaluator
    /// independently validate the full recording before a move can be reviewed.
    static func eligible(_ log: GameLog, source: MatchRecord) -> Bool {
        guard source.surface == .local, source.mode == .practice || source.mode == .hot_seat,
              source.roomCode == nil, let winner = source.winnerId, !source.id.isEmpty,
              source.endedAt >= source.startedAt, source.startedAt == log.initial.createdAt,
              source.variant != nil, source.variant == log.initial.variant,
              log.initial.version == 1, log.initial.deckVersion == "v1",
              (1...1024).contains(log.actions.count), (2...5).contains(log.initial.players.count),
              source.players == log.initial.players.map(\.name),
              let human = log.initial.players.first(where: { $0.controller == .human }),
              source.viewerWon == (human.id == winner),
              log.initial.players.allSatisfy({ $0.id == human.id || $0.controller == .bot })
        else { return false }
        return true
    }

    init(log: GameLog, source: MatchRecord) {
        session = GameReviewSession(log: log, source: source)
        last = log.actions.count
    }

    var decision: GameReviewDecision? { decisions.first { $0.index == index } }
    var previous: GameReviewDecision? { decisions.last { $0.index < index } }
    var next: GameReviewDecision? { decisions.first { $0.index > index } }
    var checked: Int { decisions.filter { frames[$0.index]?.detail != nil }.count }

    var graded: GameReviewSummary? {
        guard tier == .conditional, let summary, summary.total == decisions.count, summary.evaluated > 0,
              summary.evaluated <= checked, summary.accuracy != nil else { return nil }
        return summary
    }

    /// Prefer evidence-backed comparisons. With no evidence yet, lead with a late
    /// payment/counter, not a guessed mistake or a position picked from the winner.
    var keyMoments: [GameReviewDecision] {
        func priority(_ choice: GameReviewDecision) -> Int {
            if let report = frames[choice.index] {
                if let move = report.supportedMove { return 10 + move.low }
                if report.reviewAward != nil { return 9 }
                if report.detail?.alternatives.contains(where: { $0.estimate.immediateResult != nil && $0.estimate.percent == 100 }) == true { return 8 }
            }
            return choice.kind == "payment" || choice.kind == "response" ? 2 : 1
        }
        let ranked = decisions.sorted {
            let left = priority($0), right = priority($1)
            return left == right ? $0.index > $1.index : left > right
        }
        var picks: [GameReviewDecision] = []
        for item in ranked {
            if priority(item) > 2 || !picks.contains(where: { $0.turn == item.turn }) { picks.append(item) }
            if picks.count == 3 { return picks }
        }
        for item in ranked where !picks.contains(item) {
            picks.append(item)
            if picks.count == 3 { break }
        }
        return picks
    }

    func pause() {
        job?.cancel()
        job = nil
        session.cancel()
        busy = false
        incomplete = true
    }

    func close() {
        pause()
        closed = true
        session.close()
    }

    func seek(_ requested: Int? = nil, panel: Bool = true, debounce: Bool = false) {
        guard !closed, requested.map({ (0...last).contains($0) }) ?? true else { return }
        pause()
        busy = true
        incomplete = false
        if let requested { index = requested }
        if decisions.isEmpty { phase = .loading }
        job = Task { [weak self] in
            if debounce { try? await Task.sleep(for: .milliseconds(100)) }
            guard !Task.isCancelled, let self else { return }
            defer { if !Task.isCancelled { self.busy = false } }
            do {
                if self.decisions.isEmpty {
                    let list = try await self.session.review()
                    try Task.checkCancellation()
                    if list.status == .unavailable { self.phase = .failed; return }
                    guard list.status == .ready, !list.decisions.isEmpty else { self.phase = .unavailable; return }
                    self.decisions = list.decisions
                    self.tier = list.qualification ?? .withhold
                    self.index = requested ?? self.keyMoments.first?.index ?? 0
                    self.phase = .ready
                }
                try await self.evaluate(panel: panel)
            } catch {
                guard !Task.isCancelled else { return }
                if self.decisions.isEmpty { self.phase = .failed }
                else { self.incomplete = true }
            }
        }
    }

    /// Scrubbing never waits behind an accuracy sweep. Bound each foreground
    /// pass by time and new work, retaining completed comparisons on Continue.
    private func evaluate(panel: Bool) async throws {
        var targets: [(Int, Bool)] = []
        var visited = Set<Int>()
        let decisionIndices = Set(decisions.map(\.index))
        func enqueue(_ target: Int) {
            if (0...last).contains(target), visited.insert(target).inserted {
                targets.append((target, panel && decisionIndices.contains(target)))
            }
        }
        enqueue(index)
        if panel {
            if decisionIndices.contains(index) { enqueue(index + 1) }
            for choice in keyMoments { enqueue(choice.index) }
            for choice in decisions.reversed() { enqueue(choice.index) }
        } else {
            enqueue(index + 1)
            enqueue(index + 2)
        }
        let deadline = ContinuousClock.now.advanced(by: .seconds(30))
        var count = 0
        for (target, full) in targets {
            try Task.checkCancellation()
            if skipped.contains(target) { continue }
            if let existing = frames[target], !full || existing.detail != nil { continue }
            guard count < 32, ContinuousClock.now < deadline else { incomplete = true; return }
            let cached = session.cached(index: target)
            if cached == nil, full, target == index, frames[target] == nil {
                let glimpse = try await session.preview(index: target)
                try Task.checkCancellation()
                if glimpse.status == .ready, (glimpse.qualification ?? .withhold) == tier,
                   glimpse.position?.index == target { frames[target] = glimpse }
            }
            let report: GameReviewResult
            if let cached { report = cached }
            else if full { report = try await session.review(index: target) }
            else { report = try await session.preview(index: target) }
            try Task.checkCancellation()
            count += 1
            if report.status == .unsupported { skipped.insert(target); continue }
            guard report.status == .ready, (report.qualification ?? .withhold) == tier,
                  report.position?.index == target, !full || report.detail != nil
            else { incomplete = true; return }
            frames[target] = report
            if let update = report.summary, update.total == decisions.count,
               update.evaluated >= (summary?.evaluated ?? 0) { summary = update }
        }
    }
}
