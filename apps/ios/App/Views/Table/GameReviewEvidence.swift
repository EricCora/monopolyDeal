import DealStats
import SwiftUI

struct GameReviewEvidence: View {
    let frame: GameReviewResult
    let decision: GameReviewDecision?
    let next: GameReviewPosition?
    let palette: CircuitPalette
    let busy: Bool
    let compact: Bool
    let dataOpen: Bool
    let prompt: String?
    @Environment(\.dynamicTypeSize) private var typeSize
    private var tier: GameReviewQualification { frame.qualification ?? .withhold }

    var body: some View {
        VStack(alignment: .leading, spacing: compact ? 7 : 11) {
            if let position = frame.position, position.terminal {
                Text("Final result").font(.headline.weight(.heavy))
                Text("The match is over. Choose an earlier decision to see your chances before it ended.")
            } else if dataOpen, let detail = frame.detail {
                comparisons(detail)
                if let next, !next.terminal, next.before.chartValue(tier) != nil {
                    Text("Next position · \(next.before.display(tier)) (\(next.before.reviewInterval)). Includes newly visible information. Excluded from regret.")
                        .foregroundStyle(palette.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
            } else if let position = frame.position {
                verdict
                VStack(spacing: 0) {
                    row(prompt.map { "Before \($0)" } ?? "Before the move", estimate: position.before, id: "before")
                    if let detail = frame.detail {
                        separator
                        row("After your choice", title: decision?.played, estimate: detail.after, id: "played")
                        if let best = frame.supportedMove {
                            separator
                            row("Best supported alternative", title: best.label, estimate: best.estimate,
                                highlight: true, id: "alternative")
                        } else if let alternative = detail.alternatives.first(where: { $0.estimate.immediateResult != nil && $0.estimate.percent == 100 }) {
                            separator
                            row("Immediate win", title: alternative.label, estimate: alternative.estimate,
                                highlight: true, id: "alternative")
                        } else if let alternative = detail.alternatives.first(where: { $0.estimate.immediateResult == "Loses now" }) {
                            separator
                            row("Immediate loss", title: alternative.label, estimate: alternative.estimate, id: "alternative")
                        } else if frame.canCompare, let alternative = detail.alternatives.first(where: { $0.status != .insufficient }) {
                            separator
                            row("Also tested · \(alternative.reviewStatus)", title: alternative.label,
                                estimate: alternative.estimate, id: "alternative")
                        }
                    }
                }
                .background(palette.night, in: RoundedRectangle(cornerRadius: 12))
                Text(sampleDescription(position))
                    .foregroundStyle(palette.secondary)
                    .accessibilityIdentifier("review.samples")
            }
        }
        .font(.caption.weight(.medium))
        .lineLimit(nil)
        .fixedSize(horizontal: false, vertical: true)
        .monospacedDigit()
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.bottom, 5)
    }

    private var separator: some View {
        Rectangle().fill(palette.secondary.opacity(0.24)).frame(height: 1)
    }

    private var verdict: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(alignment: .firstTextBaseline, spacing: 5) {
                if frame.detail == nil && decision != nil {
                    Text(busy ? "Comparing your move…" : "Comparison paused")
                        .font(.subheadline.weight(.heavy))
                } else if let move = frame.supportedMove, let delta = move.delta {
                    Text("\(delta) pp").font(.title3.weight(.black))
                    Text("estimated regret").font(.caption.weight(.heavy))
                } else {
                    Text(frame.comparisonNote).font(.subheadline.weight(.heavy))
                }
                Spacer(minLength: 0)
                if let award = frame.reviewAward {
                    Label(award == .brilliant ? "Brilliant" : "Blunder",
                          systemImage: award == .brilliant ? "sparkles" : "flag.fill")
                        .font(.caption.weight(.black))
                        .foregroundStyle(award == .brilliant ? palette.accent : palette.caution)
                        .padding(.horizontal, 7).padding(.vertical, 3)
                        .background(palette.night, in: Capsule())
                        .accessibilityIdentifier("review.award")
                }
            }
            if let move = frame.supportedMove {
                Text(move.estimate.immediateResult != nil && move.estimate.percent == 100 ?
                     "You had an immediate win · \(move.low)–\(move.high) pp ahead" :
                     "Alternative ahead by \(move.low)–\(move.high) percentage points")
                    .foregroundStyle(palette.secondary)
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("review.verdict")
    }

    private func row(_ label: String, title: String? = nil, estimate: GameReviewEstimate,
                     highlight: Bool = false, id: String) -> some View {
        let layout = typeSize.isAccessibilitySize ?
            AnyLayout(VStackLayout(alignment: .leading, spacing: 3)) : AnyLayout(HStackLayout(spacing: 6))
        let color = highlight ? palette.accent : palette.text
        let value = estimate.display(tier)
        return layout {
            VStack(alignment: .leading, spacing: 1) {
                Text(label).foregroundStyle(palette.secondary)
                if let title { Text(title).font(.subheadline.weight(.heavy)).foregroundStyle(color) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            let oddsLayout = title == nil ?
                AnyLayout(HStackLayout(spacing: 6)) : AnyLayout(VStackLayout(alignment: .trailing, spacing: 1))
            oddsLayout {
                if value != "Withheld", title == nil {
                    Text(estimate.immediateResult ?? estimate.reviewInterval).foregroundStyle(palette.secondary)
                }
                Text(value).font(title == nil ? .subheadline.weight(.heavy) : .headline.weight(.black))
                    .foregroundStyle(color)
                if value != "Withheld", title != nil {
                    Text(estimate.immediateResult ?? estimate.reviewInterval).foregroundStyle(palette.secondary)
                }
            }
            .fixedSize(horizontal: !typeSize.isAccessibilitySize, vertical: true)
        }
        .padding(.horizontal, compact ? 8 : 11)
        .padding(.vertical, compact ? 5 : 8)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("review.\(id)")
    }

    private func sampleDescription(_ position: GameReviewPosition) -> String {
        let sample = position.before
        let unfinished = sample.censored > 0 ? " · \(sample.censored) unfinished" : ""
        let alternate = frame.detail?.alternatives.map { $0.estimate.simulations }.max() ?? 0
        let count = max(sample.simulations, frame.detail?.after.simulations ?? 0, alternate)
        var message = count == 0 ? "Known outcome" : "\(count) simulations\(unfinished)"
        if let decision, let detail = frame.detail {
            message += " · \(detail.alternatives.count) of \(max(0, decision.choices - 1)) alternatives tested"
        }
        return message
    }

    private func comparisons(_ detail: GameReviewDetail) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Compared with your choice")
                .font(.subheadline.weight(.heavy))
                .foregroundStyle(palette.accent)
                .accessibilityIdentifier("review.comparisons")
            Group {
                if let wins = detail.after.trialWins, tier != .withhold {
                    Text("Your seat won \(wins) trials.")
                        .foregroundStyle(palette.secondary)
                }
                Text("Smoothed differences in percentage points (pp).")
                    .foregroundStyle(palette.secondary)
                if let loss = detail.lossRange {
                    Text("Regret: \(loss.low)–\(loss.high) pp (match-wide range).")
                        .foregroundStyle(palette.secondary)
                }
                if detail.after.censored > 0 {
                    Text("Your move: \(detail.after.censored) of \(detail.after.simulations) unfinished.")
                        .foregroundStyle(palette.secondary)
                }
                ForEach(detail.alternatives.indices, id: \.self) { index in
                    let move = detail.alternatives[index]
                    VStack(alignment: .leading, spacing: 4) {
                        Text(move.label).font(.subheadline.weight(.heavy))
                        Text("\(move.reviewStatus) · \(move.reviewDelta)").foregroundStyle(palette.accent)
                        if move.estimate.display(tier) != "Withheld" {
                            let wins = tier == .conditional ? move.estimate.trialWins.map { " · \($0) trials won" } ?? "" : ""
                            Text("\(move.estimate.display(tier)) · \(move.estimate.immediateResult ?? move.estimate.reviewInterval)\(wins)")
                                .foregroundStyle(palette.secondary)
                        }
                        if move.estimate.censored > 0 {
                            Text("\(move.estimate.censored) of \(move.estimate.simulations) unfinished")
                                .foregroundStyle(palette.secondary)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(9)
                    .background(palette.field, in: RoundedRectangle(cornerRadius: 11))
                    .accessibilityElement(children: .combine)
                }
            }
            .fixedSize(horizontal: false, vertical: true)
        }
    }
}
