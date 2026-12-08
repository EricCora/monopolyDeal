import DealEngine
import SwiftUI

/// Presentation data from the public board before and after one actual play.
struct WinningPlay: Equatable {
    private struct CompletedSet {
        var color: PropertyColor
        var entries: [PropertyCardPlacement]
        var identity: Set<String> { Set(entries.map(\.cardId)) }
    }

    var winner: String
    var variant: GameVariant
    var completeSets: Int
    var neededSets: Int
    var color: PropertyColor?
    var entries: [PropertyCardPlacement]
    var arriving: Set<String>
    var caption: String

    init?(before: GameState, after: GameState) {
        guard before.createdAt == after.createdAt, !Engine.isGameOver(before).done,
              let winnerId = Engine.isGameOver(after).winnerId,
              let winner = after.players.first(where: { $0.id == winnerId }),
              let previous = before.players.first(where: { $0.id == winnerId }) else { return nil }

        let variant = after.resolvedVariant
        let oldSets = Self.completedSets(previous, variant: variant)
        let finalSets = Self.completedSets(winner, variant: variant)
        let changes = finalSets.filter { candidate in
            !oldSets.contains { $0.color == candidate.color && $0.identity == candidate.identity }
        }.map { candidate in
            let oldIDs = Set(previous.properties[candidate.color].map(\.cardId))
            return (set: candidate, arriving: candidate.identity.subtracting(oldIDs))
        }
        let steal = after.history.dropFirst(before.history.count).reversed()
            .compactMap(\.details).first { $0.kind == "property_steal" && $0.sourcePlayerId == winnerId }
        let stolenIDs = Set(steal?.cardIds ?? [])
        let changed = changes.first { !$0.arriving.isDisjoint(with: stolenIDs) }
            ?? changes.first { !$0.arriving.isEmpty } ?? changes.first

        self.winner = winner.name
        self.variant = variant
        completeSets = finalSets.count
        neededSets = Engine.ruleset(after).winCompleteSets
        color = changed?.set.color
        entries = changed?.set.entries ?? []
        arriving = changed?.arriving ?? []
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

    var headline: String { winner == "You" ? "You win!" : "\(winner) wins!" }
    var score: String {
        if completeSets >= neededSets { return "\(completeSets) of \(neededSets) sets" }
        return "\(completeSets) complete \(completeSets == 1 ? "set" : "sets")"
    }
}

/// The table stays in place and the winning public cards land in a short spotlight.
struct WinningPlayView: View {
    var play: WinningPlay
    var reducedMotion: Bool
    var onFinish: () -> Void
    @State private var settled = false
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
                    Label(play.caption, systemImage: "trophy.fill")
                        .font(.subheadline.weight(.heavy))
                        .foregroundStyle(Palette.gold)
                        .multilineTextAlignment(.center)
                    if !play.entries.isEmpty {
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
                        Text(play.score)
                            .font(.footnote.weight(.heavy))
                            .foregroundStyle(Palette.gold)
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
            if reducedMotion { settled = true }
            else {
                await Task.yield()
                withAnimation(.spring(response: 0.48, dampingFraction: 0.72)) { settled = true }
            }
            titleFocused = true
            do {
                try await Task.sleep(for: .milliseconds(1400))
                onFinish()
            } catch {
                // The view was dismissed or its match was replaced.
            }
        }
    }
}
