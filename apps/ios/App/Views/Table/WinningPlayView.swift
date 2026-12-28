import DealEngine
import SwiftUI

/// Presentation data from the public board before and after one actual play.
struct WinningPlay: Equatable {
    private struct CompletedSet {
        var color: PropertyColor
        var entries: [PropertyCardPlacement]
        var identity: Set<String> { Set(entries.map(\.cardId)) }
    }

    struct Stack: Equatable {
        var label: String
        var entries: [PropertyCardPlacement]
        var isDecisive: Bool
    }

    var winner: String
    var botWon: Bool
    var variant: GameVariant
    var previousCompleteSets: Int
    var completeSets: Int
    var neededSets: Int
    var color: PropertyColor?
    var entries: [PropertyCardPlacement]
    var arriving: Set<String>
    var stacks: [Stack]
    var caption: String

    init?(before: GameState, after: GameState) {
        guard before.createdAt == after.createdAt, !Engine.isGameOver(before).done,
              let winnerId = Engine.isGameOver(after).winnerId,
              let winner = after.players.first(where: { $0.id == winnerId }),
              let previous = before.players.first(where: { $0.id == winnerId }) else { return nil }

        let variant = after.resolvedVariant
        let oldSets = Self.completedSets(previous, variant: variant)
        let finalSets = Self.completedSets(winner, variant: variant)
        let oldColors = Set(oldSets.map(\.color))
        let changes = finalSets.filter { !oldColors.contains($0.color) }.map { candidate in
            let oldIDs = Set(previous.properties[candidate.color].map(\.cardId))
            return (set: candidate, arriving: candidate.identity.subtracting(oldIDs))
        }
        let steal = after.history.dropFirst(before.history.count).reversed()
            .compactMap(\.details).first { $0.kind == "property_steal" && $0.sourcePlayerId == winnerId }
        let stolenIDs = Set(steal?.cardIds ?? [])
        let needed = Engine.ruleset(after).winCompleteSets
        let finalCount = Engine.countCompleteSets(winner, variant)
        let changed = finalCount >= needed
            ? changes.first { !$0.arriving.isDisjoint(with: stolenIDs) }
                ?? changes.first { !$0.arriving.isEmpty } ?? changes.first
            : nil

        self.winner = winner.name
        botWon = winner.controller == .bot
        self.variant = variant
        previousCompleteSets = Engine.countCompleteSets(previous, variant)
        completeSets = finalCount
        neededSets = needed
        color = changed?.set.color
        entries = changed?.set.entries ?? []
        arriving = changed?.arriving ?? []
        var ordinalByColor: [PropertyColor: Int] = [:]
        stacks = finalSets.map { set in
            ordinalByColor[set.color, default: 0] += 1
            let label = finalSets.filter { $0.color == set.color }.count > 1
                ? "\(set.color.label) \(ordinalByColor[set.color, default: 1])" : set.color.label
            return Stack(label: label, entries: set.entries, isDecisive: changed.map {
                $0.set.color == set.color && $0.set.identity == set.identity
            } ?? false)
        }
        if let setColor = changed?.set.color {
            let dealBreaker = steal?.mode == "deal_breaker" && !arriving.isDisjoint(with: stolenIDs)
            caption = dealBreaker ? "Deal Breaker · \(setColor.label) set stolen" : "\(setColor.label) set complete"
        } else {
            caption = "Match complete"
        }
    }

    private static func completedSets(_ player: PlayerState, variant: GameVariant) -> [CompletedSet] {
        PropertyColor.allCases.flatMap { color in
            Engine.propertySets(player, color, variant)
                .filter { Engine.isCompletePropertySet($0.entries, color, variant) }
                .map { CompletedSet(color: color, entries: $0.entries) }
        }
    }

    var headline: String { botWon ? "\(winner) wins" : winnerHeadline(winner) }
    func score(at count: Int) -> String {
        if completeSets >= neededSets { return "\(count) of \(neededSets) sets" }
        return "\(count) complete \(count == 1 ? "set" : "sets")"
    }
}

/// The table stays in place and the winning public cards land in a short spotlight.
struct WinningPlayView: View {
    @Environment(AppModel.self) private var app: AppModel?
    @Environment(\.colorSchemeContrast) private var contrast
    var play: WinningPlay
    var reducedMotion: Bool
    var onFinish: () -> Void
    private enum Phase { case play, sets, score }
    @State private var phase = Phase.play
    @State private var settled = false
    private var showSets: Bool { reducedMotion || play.entries.isEmpty || phase != .play }
    private var count: Int {
        reducedMotion || play.entries.isEmpty || phase == .score ? play.completeSets : play.previousCompleteSets
    }
    @AccessibilityFocusState private var titleFocused: Bool

    var body: some View {
        GeometryReader { geometry in
            let compact = geometry.size.height < 370
            let width = min(CGFloat(compact ? 42 : 62), max(29, (geometry.size.width - 88) / CGFloat(max(play.entries.count, 1))))
            ZStack {
                Color.black.opacity(0.62)
                    .ignoresSafeArea()
                    .contentShape(Rectangle())
                    .onTapGesture(perform: onFinish)
                    .accessibilityHidden(true)
                VStack(spacing: compact ? 4 : 7) {
                    Label(play.caption, systemImage: play.botWon ? "flag.checkered" : "trophy.fill")
                        .font(.subheadline.weight(.heavy))
                        .foregroundStyle(Palette.gold)
                        .multilineTextAlignment(.center)
                    if showSets && !play.stacks.isEmpty {
                        completedStacks(maxWidth: min(geometry.size.width, 430))
                            .transition(reducedMotion ? .identity : .scale(scale: 1.08).combined(with: .opacity))
                    } else if !play.entries.isEmpty && !showSets {
                        HStack(spacing: 5) {
                            ForEach(play.entries, id: \.cardId) { entry in
                                let inFlight = play.arriving.contains(entry.cardId) && !settled && !reducedMotion
                                CardView(cardId: entry.cardId, variant: play.variant, width: width, assignedColor: entry.assignedColor)
                                    .overlay {
                                        RoundedRectangle(cornerRadius: width * 0.09, style: .continuous)
                                            .strokeBorder(Palette.gold, lineWidth: 1.1)
                                    }
                                    .shadow(color: Palette.gold.opacity(0.48), radius: 5)
                                    .rotationEffect(.degrees(inFlight ? 11 : 0))
                                    .offset(x: inFlight ? 36 : 0, y: inFlight ? -18 : 0)
                                    .scaleEffect(inFlight ? 1.15 : 1)
                                    .opacity(inFlight ? 0.25 : 1)
                            }
                        }
                        .accessibilityHidden(true)
                    }
                    VStack(spacing: 2) {
                        Text(play.headline)
                            .font(.system(compact ? .title3 : .title, design: .rounded, weight: .black))
                            .foregroundStyle(.white)
                        HStack(spacing: 6) {
                            if app?.preferences.tableStyle.circuit.isChristmas == true && contrast != .increased {
                                ChristmasScore(count: count, goal: play.neededSets, size: compact ? 15 : 23)
                            }
                            Text(play.score(at: count))
                                .contentTransition(reducedMotion ? .identity : .numericText(value: Double(count)))
                                .font(.footnote.weight(.heavy))
                                .foregroundStyle(Palette.gold)
                        }
                    }
                    .multilineTextAlignment(.center)
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier("winningPlay.reveal")
                    .accessibilityFocused($titleFocused)
                    .opacity(settled || reducedMotion ? 1 : 0.25)
                    Button("Show results", action: onFinish)
                        .font(.subheadline.weight(.heavy))
                        .padding(.horizontal, 14)
                        .frame(minHeight: 44)
                        .foregroundStyle(Palette.ink)
                        .background(Palette.gold, in: RoundedRectangle(cornerRadius: 10))
                        .accessibilityIdentifier("winningPlay.results")
                }
                .padding(compact ? 9 : 14)
                .background(Color(red: 0.07, green: 0.13, blue: 0.10), in: RoundedRectangle(cornerRadius: 18))
                .overlay { RoundedRectangle(cornerRadius: 18).strokeBorder(Palette.gold.opacity(0.70)) }
                .shadow(color: .black.opacity(0.54), radius: 16, y: 6)
                .padding(8)
                .environment(\.colorScheme, .dark)
            }
        }
        .task {
            if reducedMotion || play.entries.isEmpty { settled = true }
            else {
                await Task.yield()
                withAnimation(.spring(response: 0.48, dampingFraction: 0.72)) { settled = true }
            }
            titleFocused = true
            do {
                if reducedMotion || play.entries.isEmpty {
                    try await Task.sleep(for: .milliseconds(1850))
                } else {
                    try await Task.sleep(for: .milliseconds(610))
                    withAnimation(.easeOut(duration: 0.28)) { phase = .sets }
                    try await Task.sleep(for: .milliseconds(310))
                    withAnimation(.easeOut(duration: 0.18)) { phase = .score }
                    try await Task.sleep(for: .milliseconds(930))
                }
                onFinish()
            } catch {
                // The view was dismissed or its match was replaced.
            }
        }
    }

    private func completedStacks(maxWidth: CGFloat) -> some View {
        let columns = max(1, Int((maxWidth - 44) / 64))
        let rows = stride(from: 0, to: play.stacks.count, by: columns).map {
            Array(play.stacks[$0 ..< min($0 + columns, play.stacks.count)])
        }
        return VStack(spacing: 4) {
            ForEach(rows.indices, id: \.self) { row in
                HStack(spacing: 4) {
                    ForEach(rows[row].indices, id: \.self) { index in
                        setStack(rows[row][index])
                    }
                }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Winner’s completed sets")
        .accessibilityIdentifier("winningPlay.completedSets")
    }

    private func setStack(_ stack: WinningPlay.Stack) -> some View {
        VStack(spacing: 2) {
            ZStack(alignment: .leading) {
                ForEach(stack.entries.indices, id: \.self) { index in
                    let entry = stack.entries[index]
                    CardView(cardId: entry.cardId, variant: play.variant, width: 26, assignedColor: entry.assignedColor)
                        .shadow(color: .black.opacity(0.7), radius: 1, x: 1, y: 0)
                        .offset(x: CGFloat(index) * 6)
                        .zIndex(Double(stack.entries.count - index))
                }
            }
            .frame(width: 26 + CGFloat(max(0, stack.entries.count - 1)) * 6, alignment: .leading)
            Text(stack.label)
                .font(.caption2.weight(.heavy))
                .foregroundStyle(stack.isDecisive ? Palette.gold : .white)
                .lineLimit(2)
                .multilineTextAlignment(.center)
        }
        .padding(3)
        .frame(minWidth: 55)
        .background(stack.isDecisive ? Palette.gold.opacity(0.16) : Color.white.opacity(0.07), in: RoundedRectangle(cornerRadius: 7))
        .overlay {
            RoundedRectangle(cornerRadius: 7)
                .strokeBorder(stack.isDecisive ? Palette.gold : Color.white.opacity(0.3))
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(stack.isDecisive ? "\(stack.label), winning set" : stack.label)
    }
}
