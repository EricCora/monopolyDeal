import DealEngine
import SwiftUI

/// Public, non-winning board changes. An unresolved action or a stale event never supplies a cue.
struct CardFeedbackCue: Identifiable {
    enum Kind { case complete, transfer }
    var id: String
    var kind: Kind
    var title: String
    var detail: String
    /// The set that was just completed, so its tile can glow.
    var ownerId: PlayerId?
    var color: PropertyColor?

    /// How long the badge stays.
    var hold: Duration {
        #if DEBUG && targetEnvironment(simulator)
        // The set-complete test table keeps it up long enough to be measured on a busy Mac.
        if ClubFixture.enabled && TableLaneFixture.name == "complete" { return .seconds(6) }
        #endif
        return .milliseconds(kind == .transfer ? 1550 : 1250)
    }

    struct Stamp: Equatable {
        var createdAt: Double
        var updatedAt: Double
        var eventCount: Int

        init(_ game: GameState) {
            createdAt = game.createdAt
            updatedAt = game.updatedAt
            eventCount = game.history.count
        }
    }

    static func resolve(before: GameState, after: GameState) -> CardFeedbackCue? {
        guard before.createdAt == after.createdAt, !Engine.isGameOver(after).done,
              after.history.count > before.history.count else { return nil }
        if let prior = before.history.last, prior != after.history[before.history.count - 1] { return nil }
        let variant = after.resolvedVariant
        let id = "\(after.createdAt):\(after.history.count)"
        let steal = after.history.dropFirst(before.history.count).reversed().compactMap(\.details)
            .first { $0.kind == "property_steal" && $0.mode == "deal_breaker" }
        if let steal,
           let giver = before.players.first(where: { $0.id == steal.targetPlayerId }),
           let receiver = after.players.first(where: { $0.id == steal.sourcePlayerId }),
           let giverAfter = after.players.first(where: { $0.id == giver.id }),
           let receiverBefore = before.players.first(where: { $0.id == receiver.id }) {
            let stolenIDs = Set(steal.cardIds ?? [])
            func stolenColor(in player: PlayerState) -> PropertyColor? {
                PropertyColor.allCases.first { color in
                    Engine.propertySets(player, color, variant).contains { set in
                        !set.entries.isEmpty && set.entries.allSatisfy { stolenIDs.contains($0.cardId) }
                            && Engine.isCompletePropertySet(set.entries, color, variant)
                    }
                }
            }
            if let color = stolenColor(in: receiver), stolenColor(in: giver) != nil,
               stolenColor(in: giverAfter) == nil, stolenColor(in: receiverBefore) == nil {
                return CardFeedbackCue(id: id, kind: .transfer, title: "\(color.label) set stolen", detail: "\(giver.name) → \(receiver.name)", ownerId: receiver.id, color: color)
            }
        }
        let needed = Engine.ruleset(after).winCompleteSets
        func completeColors(_ player: PlayerState) -> [PropertyColor] {
            PropertyColor.allCases.filter { color in
                Engine.propertySets(player, color, variant).contains { Engine.isCompletePropertySet($0.entries, color, variant) }
            }
        }
        for player in after.players {
            guard let previous = before.players.first(where: { $0.id == player.id }) else { continue }
            let now = completeColors(player)
            let old = completeColors(previous)
            guard now.count > old.count, let color = now.first(where: { !old.contains($0) }) else { continue }
            return CardFeedbackCue(
                id: id, kind: .complete, title: "\(color.label) set complete",
                detail: "\(player.name) · \(now.count) of \(needed) sets",
                ownerId: player.id, color: color
            )
        }
        return nil
    }
}

struct CardFeedbackBadge: View {
    var cue: CardFeedbackCue

    private var ink: Color { cue.kind == .transfer ? Color(red: 1, green: 0.77, blue: 0.63) : Palette.gold }

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: cue.kind == .transfer ? "bolt.fill" : "star.fill")
                .font(.callout.weight(.bold))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(cue.title)
                    .font(.subheadline.weight(.heavy))
                Text(cue.detail)
                    .font(.caption.weight(.medium))
                    .foregroundStyle(.white.opacity(0.9))
                    .lineLimit(1)
            }
        }
        .foregroundStyle(ink)
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
        .background(Palette.navy, in: RoundedRectangle(cornerRadius: 13))
        .overlay { RoundedRectangle(cornerRadius: 13).strokeBorder(ink.opacity(0.76), lineWidth: 1) }
        .shadow(color: .black.opacity(0.54), radius: 8, y: 4)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("table.cardFeedback")
        .allowsHitTesting(false)
    }
}
