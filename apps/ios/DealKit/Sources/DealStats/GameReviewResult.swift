import Foundation

/// The finished-review contract uses whole percentages and percentage points.
/// A nil estimate or comparison is withheld, never a measured zero.
public struct GameReviewEstimate: Codable, Equatable, Sendable {
    public let percent: Int?
    public let low: Int
    public let high: Int
    public let simulations: Int
    public let censored: Int
    /// Raw model wins, separate from the smoothed percentage. Not applicable
    /// to immediate proofs, withheld estimates or unfinished comparisons.
    public let wins: Int?
}

public struct GameReviewDecision: Codable, Equatable, Sendable, Identifiable {
    public var id: Int { index }
    public let index: Int
    public let turn: Int
    public let kind: String
    public let played: String
    public let choices: Int
}

public struct GameReviewPosition: Codable, Equatable, Sendable {
    public let index: Int
    public let before: GameReviewEstimate
    public let terminal: Bool
}

public struct GameReviewAlternative: Codable, Equatable, Sendable {
    public enum Status: String, Codable, Sendable {
        case supported, uncertain, sensitive, insufficient, worse
    }

    public let label: String
    public let estimate: GameReviewEstimate
    public let delta: Int?
    public let low: Int
    public let high: Int
    public let status: Status
}

public struct GameReviewDetail: Codable, Equatable, Sendable {
    public enum Award: String, Codable, Sendable { case blunder, brilliant }
    public struct LossRange: Codable, Equatable, Sendable {
        public let low: Int
        public let high: Int
    }
    public let index: Int
    /// Recorded move on the same information as position.before. A later
    /// position includes new information and cannot be used for regret.
    public let after: GameReviewEstimate
    public let alternatives: [GameReviewAlternative]
    public let best: Int?
    public let award: Award?
    public let lossRange: LossRange?
}

/// This is a score over decisive, evaluated choices only. It is not a
/// percentage of all decisions correct or a prediction of the game result.
public struct GameReviewSummary: Codable, Equatable, Sendable {
    public let accuracy: Int?
    public let low: Int
    public let high: Int
    public let evaluated: Int
    public let total: Int
}

/// Qualification is scoped to the exact rules, variant and seat count.
/// Absence never implies that probabilities or a score may be displayed.
public enum GameReviewQualification: String, Codable, Sendable {
    case conditional, illustrative, withhold
}

public struct GameReviewResult: Codable, Equatable, Sendable {
    public enum Status: String, Codable, Sendable { case ready, unavailable, unsupported }

    public let version: Int
    public let status: Status
    public let qualification: GameReviewQualification?
    public let decisions: [GameReviewDecision]
    public let position: GameReviewPosition?
    public let detail: GameReviewDetail?
    public internal(set) var summary: GameReviewSummary?

    static let unavailable = Self(version: 1, status: .unavailable, qualification: nil, decisions: [], position: nil, detail: nil)

    /// The shared JS transport validates ranges and field allowlists. Also
    /// enforce the version, selection and safe collection indices at this boundary.
    static func read(_ text: String, index: Int?, last: Int) -> Self {
        guard text.utf8.count <= 128 * 1024,
              let result = try? JSONDecoder().decode(Self.self, from: Data(text.utf8)),
              result.version == 1, result.status != .unavailable,
              result.status == .ready || result.qualification == nil,
              result.decisions.count <= last,
              result.decisions.allSatisfy({ (0..<last).contains($0.index) }) else { return .unavailable }
        if let position = result.position {
            guard position.index == index, position.terminal == (index == last) else { return .unavailable }
        } else if result.detail != nil || (index != nil && result.status == .ready) {
            return .unavailable
        }
        if let detail = result.detail {
            guard detail.index == index, result.decisions.contains(where: { $0.index == index }) else { return .unavailable }
            if let best = detail.best {
                guard detail.alternatives.indices.contains(best),
                      detail.alternatives[best].status == .supported else { return .unavailable }
            }
        }
        if let summary = result.summary {
            guard result.status == .ready, result.qualification == .conditional || summary.evaluated == 0,
                  (0...last).contains(summary.total),
                  (0...summary.total).contains(summary.evaluated), (0...100).contains(summary.low),
                  (summary.low...100).contains(summary.high), (summary.evaluated == 0) == (summary.accuracy == nil)
            else { return .unavailable }
            if let accuracy = summary.accuracy, !(summary.low...summary.high).contains(accuracy) { return .unavailable }
        }
        return result
    }
}
