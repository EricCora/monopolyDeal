import DealEngine
import SwiftUI

/// Presentation only; the existing actions, counters, payment and turn rules remain authoritative.
struct TableRentFlow {
    let sourcePlayerId: PlayerId
    let color: PropertyColor
    let amount: Int

    struct SeatChoice {
        let action: LegalAction
        let index: Int
        let amount: Int

        var label: String {
            "\(action.label) · $\(amount)" + (action.requiresPropertyTransfer == true ? " · May require property" : "")
        }

        var identifier: String { "prompt.\(index)" }
    }

    var label: String { "\(color.label) rent · $\(amount)" }

    static func pending(_ pending: PendingInteraction?) -> Self? {
        let payment: PaymentRequest
        switch pending {
        case .rent(let rent): return Self(sourcePlayerId: rent.sourcePlayerId, color: rent.color, amount: rent.amount)
        case .payment(let request): payment = request
        case .counter(let request):
            guard case .payment(let effect) = request.effect else { return nil }
            payment = effect
        default: return nil
        }
        guard let color = PropertyColor.allCases.first(where: {
            payment.reason == "Rent (\($0.rawValue))" || payment.reason == "Double Rent (\($0.rawValue))"
        }) else { return nil }
        return Self(sourcePlayerId: payment.sourcePlayerId, color: color, amount: payment.amount)
    }

    @MainActor
    static func choices(_ session: any TableSession, enabled: Bool) -> [PlayerId: SeatChoice]? {
        guard enabled, !session.isPaused, !session.isReplay, !session.isSpectating, session.isViewersPrompt,
              let game = session.game, !Engine.isGameOver(game).done,
              case .rent(let rent) = game.pending, let viewerId = session.viewerId, viewerId == rent.sourcePlayerId,
              !session.legalActions.isEmpty else { return nil }
        let opponentIDs = Set(game.players.map(\.id).filter { $0 != viewerId })
        var choices: [PlayerId: SeatChoice] = [:]
        for (index, legal) in session.legalActions.enumerated() {
            let action = legal.action
            guard action.type == .play_action, action.playerId == rent.sourcePlayerId,
                  action.cardId == rent.actionCardId, action.color == rent.color,
                  let target = action.targetPlayerId, opponentIDs.contains(target),
                  choices[target] == nil else { return nil }
            choices[target] = SeatChoice(action: legal, index: index, amount: rent.amount)
        }
        return choices
    }

    func isSource(_ player: PlayerState, _ lane: BoardLane, _ variant: GameVariant) -> Bool {
        guard player.id == sourcePlayerId, lane.color == color else { return false }
        var laneOnly = player
        laneOnly.properties[color] = lane.entries
        let laneAmount = Engine.getRentAmount(laneOnly, color, variant)
        return laneAmount > 0 && laneAmount == Engine.getRentAmount(player, color, variant)
    }

    static func result(_ history: [GameEvent]) -> String? {
        guard let event = history.last else { return nil }
        if event.type == "pay" {
            for color in PropertyColor.allCases {
                for kind in ["Rent", "Double Rent"] {
                    let suffix = " (\(kind) (\(color.rawValue)))."
                    guard event.message.hasSuffix(suffix) else { continue }
                    let paid = event.message.dropLast(suffix.count)
                    return paid.hasSuffix(" $0") ? "No value was collected for \(color.label) rent."
                        : "\(paid) in \(color.label) rent."
                }
            }
        }
        guard event.type == "counter", event.message == "Action canceled by Just Say No chain." else { return nil }
        for start in history.dropLast().reversed() {
            if start.type == "counter" || start.type == "pay" { continue }
            let beganRent = start.type == "action" && start.message.range(of: #" played (Double Rent|rent) for .+ at \$\d+\.$"#, options: .regularExpression) != nil
            return start.type == "rent_target" || beganRent ? "Rent blocked by Just Say No." : nil
        }
        return nil
    }
}

/// A dedicated line so supporting copy or a long player name cannot truncate the math.
struct RentModifierLine: View {
    let breakdown: String

    var body: some View {
        Text(breakdown)
            .font(.caption2.weight(.heavy))
            .foregroundStyle(Palette.gold)
            .lineLimit(2)
            .minimumScaleFactor(0.8)
            .accessibilityIdentifier("rent.breakdown")
    }
}

extension View {
    func rentSourceOutline(_ isSource: Bool) -> some View {
        overlay {
            if isSource {
                RoundedRectangle(cornerRadius: 8)
                    .strokeBorder(Palette.gold, lineWidth: 2)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
        }
    }
}

struct RentChoiceIdentifier: ViewModifier {
    let choice: TableRentFlow.SeatChoice?

    func body(content: Content) -> some View {
        if let choice { content.accessibilityIdentifier(choice.identifier) }
        else { content }
    }
}
