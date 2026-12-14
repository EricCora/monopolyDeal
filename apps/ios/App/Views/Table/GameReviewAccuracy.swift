import DealStats

/// Presentation floor only. Coverage is shown even when too little evidence
/// has been graded to put a score at the top of the review.
struct GameReviewAccuracy {
    static let minimumDecisions = 3
    let score: String
    let scope: String

    init(tier: GameReviewQualification, graded: GameReviewSummary?, total: Int, checked: Int) {
        switch tier {
        case .conditional:
            let evaluated = graded?.evaluated ?? 0
            let coverage = "\(evaluated)/\(total) graded"
            if let graded, let value = graded.accuracy, evaluated >= Self.minimumDecisions {
                score = checked < total ? "\(value)% early accuracy" : "\(value)% accuracy"
                scope = "\(graded.low)–\(graded.high)% · \(coverage)"
            } else {
                score = "Accuracy withheld"
                scope = "\(coverage) · Need \(Self.minimumDecisions)"
            }
        case .illustrative:
            score = "Simulation only"
            scope = "Wins / trials · No score"
        case .withhold:
            score = "Odds withheld"
            scope = "Comparisons only"
        }
    }
}
