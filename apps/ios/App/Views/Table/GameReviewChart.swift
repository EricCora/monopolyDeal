import DealStats
import SwiftUI

/// A gap in the line is deliberate: never interpolate through an unscored decision.
struct GameReviewChart: View {
    let model: GameReviewModel
    let palette: CircuitPalette
    let compact: Bool
    @State private var dragOrder: Int?

    private struct Mark {
        let x: CGFloat
        let value: CGFloat
        let low: CGFloat
        let high: CGFloat
    }

    var body: some View {
        let choices = model.decisions
        let selected = model.index
        let marks: [Mark?] = choices.enumerated().map { order, choice -> Mark? in
            guard let position = model.frames[choice.index]?.position, !position.terminal,
                  let value = position.before.chartValue(model.tier) else { return nil }
            return Mark(
                x: choices.count > 1 ? CGFloat(order) / CGFloat(choices.count - 1) : 0.5,
                value: value, low: CGFloat(position.before.low), high: CGFloat(position.before.high)
            )
        }
        let order = choices.firstIndex { $0.index == selected }
        let result = model.frames[selected]?.position?.before
        let described = result.flatMap { estimate in
            estimate.chartValue(model.tier).map { _ in "\(estimate.display(model.tier)), range \(estimate.reviewInterval)" }
        }
        let current = model.decision.map { choice in
            "Turn \(choice.turn), move \(choice.index + 1), \(choice.played). " + (described ?? "No estimate")
        } ?? "Between decisions"
        VStack(spacing: compact ? 5 : 9) {
            HStack {
                Text(model.tier == .illustrative ? "Trial win rate" : "Model win chance").font(.subheadline.weight(.heavy))
                Spacer(minLength: 4)
                Text("Slide to explore").foregroundStyle(palette.secondary)
            }
            HStack(spacing: 4) {
                VStack(alignment: .trailing, spacing: 0) {
                    Text("100%")
                    Spacer(minLength: 0)
                    Text("50%")
                    Spacer(minLength: 0)
                    Text("0%")
                }
                .foregroundStyle(palette.secondary)
                .font(.caption2.bold().monospacedDigit())
                .accessibilityHidden(true)
                GeometryReader { proxy in
                    Canvas { canvas, size in
                        drawChart(&canvas, size: size, marks: marks, order: order)
                    }
                    .contentShape(Rectangle())
                    .gesture(DragGesture(minimumDistance: 0)
                        .onChanged { event in
                            guard !choices.isEmpty else { return }
                            let x = min(1, max(0, (event.location.x - 7) / max(proxy.size.width - 14, 1)))
                            let target = Int((x * CGFloat(choices.count - 1)).rounded())
                            guard choices.indices.contains(target), dragOrder != target else { return }
                            dragOrder = target
                            if selected != choices[target].index {
                                model.seek(choices[target].index, debounce: true)
                            }
                        }
                        .onEnded { _ in dragOrder = nil })
                }
            }
            .frame(height: compact ? 66 : 136)
            HStack(spacing: 5) {
                if let first = choices.first { Text("Turn \(first.turn)") }
                Spacer(minLength: 2)
                RoundedRectangle(cornerRadius: 2)
                    .fill(palette.accent.opacity(0.26))
                    .stroke(palette.accent, lineWidth: 1)
                    .frame(width: 8, height: 8)
                Text("95% simulation range")
                Spacer(minLength: 2)
                if let last = choices.last { Text("Turn \(last.turn)") }
            }
            .foregroundStyle(palette.secondary)
            .font(.caption2.weight(.semibold))
        }
        .font(.caption.weight(.medium))
        .padding(compact ? 10 : 15)
        .background(palette.field, in: RoundedRectangle(cornerRadius: 16))
        .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(palette.secondary.opacity(0.28)))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(model.tier == .illustrative ?
            "Trial win rate before each decision, 95 percent simulation range" :
            "Model win chance before each decision, 95 percent simulation range")
        .accessibilityValue(current)
        .accessibilityHint("Adjust to compare decisions.")
        .accessibilityAdjustableAction { direction in
            switch direction {
            case .increment: if let next = model.next { model.seek(next.index) }
            case .decrement: if let previous = model.previous { model.seek(previous.index) }
            @unknown default: break
            }
        }
        .accessibilityIdentifier("review.chart")
    }

    private func drawChart(_ canvas: inout GraphicsContext, size: CGSize, marks: [Mark?], order: Int?) {
        let width = max(size.width - 14, 0)
        let height = max(size.height - 14, 0)
        func pt(_ x: CGFloat, _ odds: CGFloat) -> CGPoint {
            CGPoint(x: 7 + x * width, y: 7 + height * (1 - odds / 100))
        }
        var axes = Path()
        for level: CGFloat in [0, 50, 100] {
            axes.move(to: pt(0, level))
            axes.addLine(to: pt(1, level))
        }
        canvas.stroke(axes, with: .color(palette.secondary.opacity(0.28)),
                      style: StrokeStyle(lineWidth: 1, dash: [3, 4]))
        let runs = marks.split(whereSeparator: { $0 == nil })
        for run in runs {
            let line = run.compactMap { $0 }
            guard let first = line.first else { continue }
            if line.count > 1 {
                var band = Path()
                band.move(to: pt(first.x, first.high))
                for mark in line.dropFirst() { band.addLine(to: pt(mark.x, mark.high)) }
                for mark in line.reversed() { band.addLine(to: pt(mark.x, mark.low)) }
                band.closeSubpath()
                canvas.fill(band, with: .color(palette.accent.opacity(0.22)))
                var trend = Path()
                trend.move(to: pt(first.x, first.value))
                for mark in line.dropFirst() { trend.addLine(to: pt(mark.x, mark.value)) }
                canvas.stroke(trend, with: .color(palette.accent),
                              style: StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
            } else {
                var range = Path()
                range.move(to: pt(first.x, first.high))
                range.addLine(to: pt(first.x, first.low))
                canvas.stroke(range, with: .color(palette.accent.opacity(0.5)), lineWidth: 4)
            }
            for mark in line {
                let center = pt(mark.x, mark.value)
                canvas.fill(Path(ellipseIn: CGRect(x: center.x - 2.8, y: center.y - 2.8, width: 5.6, height: 5.6)),
                            with: .color(palette.accent))
            }
        }
        guard let order, marks.indices.contains(order) else { return }
        let x = marks.count > 1 ? CGFloat(order) / CGFloat(marks.count - 1) : 0.5
        var cursor = Path()
        cursor.move(to: pt(x, 100))
        cursor.addLine(to: pt(x, 0))
        canvas.stroke(cursor, with: .color(palette.text.opacity(0.8)),
                      style: StrokeStyle(lineWidth: 1, dash: [3, 2]))
        if let mark = marks[order] {
            let center = pt(mark.x, mark.value)
            let outer = CGRect(x: center.x - 6.5, y: center.y - 6.5, width: 13, height: 13)
            canvas.fill(Path(ellipseIn: outer), with: .color(palette.night))
            canvas.stroke(Path(ellipseIn: outer), with: .color(palette.text), lineWidth: 1.5)
            canvas.fill(Path(ellipseIn: outer.insetBy(dx: 2.5, dy: 2.5)), with: .color(palette.accent))
        }
    }
}

/// Replaces the hand picker only in a reviewed replay. No previous-frame fallback.
struct GameReviewBar: View {
    let model: GameReviewModel
    let index: Int
    let palette: CircuitPalette
    let onOpen: () -> Void

    var body: some View {
        let position = model.frames[index]?.position
        let estimate = position?.terminal == false ? position?.before : nil
        let odds = estimate?.chartValue(model.tier)
        let value = estimate?.display(model.tier) ?? ""
        let raw = model.tier == .illustrative
        let waiting = position == nil && (model.busy || model.index != index)
        let title = position?.terminal == true ? "Result" : odds.map { _ in (raw ? "Sim " : "You ") + value } ?? (waiting ? "…" : "Review")
        let prefix = raw ? "Simulated wins" : "Estimated win chance"
        let label = position?.terminal == true ? "Match over" :
            (odds.map { _ in "\(prefix) \(value), range \(estimate?.reviewInterval ?? "")" } ??
                (waiting ? "Estimating win chance" : "Open game review"))
        Button(action: onOpen) {
            VStack(spacing: 2) {
                Label(title, systemImage: "chart.line.uptrend.xyaxis")
                    .font(.caption2.bold().monospacedDigit())
                    .lineLimit(1)
                    .foregroundStyle(palette.accent)
                GeometryReader { proxy in
                    let scale = proxy.size.width / 100
                    Capsule().fill(palette.highlight)
                    if let odds, let estimate {
                        Capsule().fill(palette.accent).frame(width: scale * odds)
                        Rectangle().fill(palette.text.opacity(0.55))
                            .frame(width: scale * CGFloat(estimate.high - estimate.low), height: 7)
                            .offset(x: scale * CGFloat(estimate.low), y: -1.5)
                    }
                }
                .frame(height: 4).padding(.horizontal, 10)
            }
            .frame(width: 94, height: 34)
            .background(palette.night, in: Capsule())
            .overlay(Capsule().strokeBorder(palette.accent.opacity(0.5)))
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("replay.review")
        .accessibilityLabel(label)
        .accessibilityHint("Show the review at this position.")
    }
}
