import DealEngine
import SwiftUI

/// The scoreboard only reads information already on the public table.
struct TableScoreboard: View {
    struct Score {
        struct Lane: Identifiable {
            var board: BoardLane
            var count: Int
            var id: String { board.id }
            var required: Int { board.color.setSize }
            var needsMatching: Bool { !board.isComplete && count >= required }
            var missing: Int { board.isComplete ? 0 : max(1, required - count) }
            var short: String {
                switch board.color {
                case .brown: "Br"
                case .light_blue: "LB"
                case .pink: "Pk"
                case .orange: "Or"
                case .red: "Rd"
                case .yellow: "Ye"
                case .green: "Gr"
                case .dark_blue: "DB"
                case .railroad: "RR"
                case .utility: "Ut"
                }
            }
            var detail: String {
                let description = board.isComplete ? "complete" : (needsMatching ? "needs a matching property" : "\(count) of \(required) properties")
                return "\(board.color.label), \(description)"
            }
        }

        var complete: Int
        var needed: Int
        var bank: Int
        var nearWin: Bool
        var lanes: [Lane]

        init(_ player: PlayerState, variant: GameVariant, needed: Int, finished: Bool) {
            complete = Engine.countCompleteSets(player, variant)
            self.needed = needed
            bank = Engine.totalBankValue(player, variant)
            nearWin = !finished && complete == needed - 1
            let publicLanes = BoardLane.lanes(for: player, variant: variant)
            let established = Set(publicLanes.filter(\.isComplete).map(\.color))
            lanes = publicLanes.map { board in
                Lane(board: board, count: board.entries.filter {
                    let kind = Catalog.lookup($0.cardId, variant)?.kind
                    return kind == .property || kind == .wild
                }.count)
            }.enumerated().sorted { a, b in
                let left = a.element
                let right = b.element
                if left.board.isComplete != right.board.isComplete { return left.board.isComplete }
                let establishedLeft = established.contains(left.board.color)
                let establishedRight = established.contains(right.board.color)
                if establishedLeft != establishedRight { return !establishedLeft }
                if left.missing != right.missing { return left.missing < right.missing }
                return a.offset < b.offset
            }.map(\.element)
        }

        func spoken(showLanes: Bool) -> String {
            var parts = ["\(complete) of \(needed) sets complete", "Bank \(bank) dollars"]
            if nearWin { parts.append("One set from winning") }
            if showLanes { parts.append(contentsOf: lanes.map(\.detail)) }
            return parts.joined(separator: ". ")
        }
    }

    @Environment(AppModel.self) private var app: AppModel?
    @Environment(\.colorSchemeContrast) private var contrast
    var score: Score
    var showLanes = true

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 5) {
                    totals(showBankWord: true)
                    if score.nearWin { threat }
                }
                VStack(alignment: .leading, spacing: 2) {
                    ViewThatFits(in: .horizontal) {
                        totals(showBankWord: true)
                        totals(showBankWord: false)
                    }
                    if score.nearWin { threat }
                }
            }
            if showLanes && !score.lanes.isEmpty {
                ViewThatFits(in: .horizontal) {
                    laneRow(2)
                    laneRow(1)
                }
            }
        }
        .font(.caption2.weight(.bold).monospacedDigit())
        .foregroundStyle(.white)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(score.spoken(showLanes: showLanes))
        .accessibilityAddTraits(.isStaticText)
    }

    private func totals(showBankWord: Bool) -> some View {
        HStack(spacing: 5) {
            HStack(spacing: 2) {
                if !showLanes && app?.preferences.tableStyle.circuit.isChristmas == true && contrast != .increased {
                    ChristmasScore(count: score.complete, goal: score.needed, size: min(14, 42 / CGFloat(max(score.needed, 1))))
                } else {
                    Image(systemName: score.complete > 0 ? "star.fill" : "star")
                }
                Text("\(score.complete)/\(score.needed)")
                    .fixedSize(horizontal: true, vertical: false)
            }
            .foregroundStyle(Palette.gold)
            Text(showBankWord ? "Bank $\(score.bank)" : "$\(score.bank)")
                .fixedSize()
        }
    }

    private var threat: some View {
        Text("1 away")
            .foregroundStyle(Palette.ink)
            .padding(.horizontal, 4)
            .padding(.vertical, 1)
            .background(Palette.gold, in: RoundedRectangle(cornerRadius: 4))
    }

    private func laneRow(_ visible: Int) -> some View {
        HStack(spacing: 3) {
            ForEach(Array(score.lanes.prefix(visible))) { lane in
                HStack(spacing: 2) {
                    RoundedRectangle(cornerRadius: 1)
                        .fill(lane.board.color.tint)
                        .overlay { RoundedRectangle(cornerRadius: 1).strokeBorder(.white.opacity(0.36)) }
                        .frame(width: 4, height: 8)
                    Text(lane.needsMatching
                        ? "\(lane.short) +1"
                        : "\(lane.short) \(lane.count)/\(lane.required)\(lane.board.isComplete ? " ✓" : "")")
                        .lineLimit(1)
                        .fixedSize()
                }
                .padding(.horizontal, 3)
                .padding(.vertical, 1)
                .background(Palette.ink, in: RoundedRectangle(cornerRadius: 3))
                .overlay {
                    RoundedRectangle(cornerRadius: 3)
                        .strokeBorder(lane.board.isComplete ? Palette.gold : .white.opacity(0.30))
                }
            }
            if score.lanes.count > visible {
                Text("+\(score.lanes.count - visible)")
                    .lineLimit(1)
                    .fixedSize()
            }
        }
    }
}

/// Displayed inside an opponent button whose accessible label already includes this count.
struct ScoreboardHandCount: View {
    var count: Int

    var body: some View {
        HStack(spacing: 2) {
            Image(systemName: "rectangle.portrait.on.rectangle.portrait.fill")
            Text("\(count)").monospacedDigit()
        }
        .font(.caption2.weight(.semibold))
        .foregroundStyle(.white)
        .fixedSize()
        .padding(.horizontal, 3)
        .background(Palette.navy, in: Capsule())
        .accessibilityHidden(true)
    }
}
