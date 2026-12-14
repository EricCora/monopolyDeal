import DealStats
import SwiftUI

struct GameReviewEvidence: View {
    let frame: GameReviewResult
    let decision: GameReviewDecision?
    let next: GameReviewPosition?
    let palette: CircuitPalette
    let busy: Bool
    let compact: Bool
    @State private var expanded = false
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(alignment: .leading, spacing: compact ? 7 : 11) {
            if let position = frame.position, position.terminal {
                Text("Final result").font(.headline.weight(.heavy))
                Text("The match is over. Choose an earlier decision to see your chances before it ended.")
            } else if let position = frame.position {
                verdict
                VStack(spacing: 0) {
                    row("Before the move", estimate: position.before, id: "before")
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
                if let detail = frame.detail, !detail.alternatives.isEmpty {
                    comparisons(detail)
                }
                if let next, !next.terminal, next.before.reviewPercent != nil {
                    Text("Next position · \(next.before.reviewOdds) (\(next.before.reviewInterval)). Includes newly visible information. Excluded from regret.")
                        .foregroundStyle(palette.secondary)
                }
            }
        }
        .font(.caption.weight(.medium))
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
        return layout {
            VStack(alignment: .leading, spacing: 1) {
                Text(label).foregroundStyle(palette.secondary)
                if let title { Text(title).font(.subheadline.weight(.heavy)).foregroundStyle(color) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            let oddsLayout = title == nil ?
                AnyLayout(HStackLayout(spacing: 6)) : AnyLayout(VStackLayout(alignment: .trailing, spacing: 1))
            oddsLayout {
                if estimate.reviewPercent != nil, title == nil {
                    Text(estimate.immediateResult ?? estimate.reviewInterval).foregroundStyle(palette.secondary)
                }
                Text(estimate.reviewOdds).font(title == nil ? .subheadline.weight(.heavy) : .headline.weight(.black))
                    .foregroundStyle(color)
                if estimate.reviewPercent != nil, title != nil {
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
        var message = sample.simulations == 0 ? "Known outcome" : "\(sample.simulations) simulations\(unfinished)"
        if let decision, let detail = frame.detail {
            message += " · \(detail.alternatives.count) of \(max(0, decision.choices - 1)) alternatives tested"
        }
        return message
    }

    private func comparisons(_ detail: GameReviewDetail) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            separator
            Button { expanded.toggle() } label: {
                HStack {
                    Text("Compare tested moves")
                    Spacer(minLength: 0)
                    Image(systemName: expanded ? "chevron.up" : "chevron.down")
                }
                .font(.subheadline.weight(.bold))
                .foregroundStyle(palette.accent)
                .frame(maxWidth: .infinity, minHeight: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityValue(expanded ? "Expanded" : "Collapsed")
            .accessibilityIdentifier("review.compare")
            if expanded {
                Text("Difference from your choice, in percentage points (pp).")
                    .foregroundStyle(palette.secondary)
                if let loss = detail.lossRange {
                    Text("Estimated regret range across the match: \(loss.low)–\(loss.high) pp for this move.")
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
                        if move.estimate.reviewPercent != nil {
                            Text("\(move.estimate.reviewOdds) win chance · \(move.estimate.immediateResult ?? move.estimate.reviewInterval)")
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
        }
    }
}
