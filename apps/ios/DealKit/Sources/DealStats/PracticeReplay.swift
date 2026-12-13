import DealEngine
import Foundation

/// An index points at the position BEFORE the recorded action. No future actions,
/// hidden cards or card IDs are copied into the picker or saved practice result.
public struct PracticeDecision: Identifiable, Hashable, Sendable {
    public let id: Int
    public let turn: Int
    public let title: String
    public let detail: String
    public let kind: PromptKind
    public let doubleRent: Bool

    public var label: String { "Turn \(turn) · \(title)" }

    public static func suggested(in choices: [Self], pausedAt index: Int?) -> Self? {
        choices.first { $0.id == index }
            ?? choices.last { $0.doubleRent }
            ?? choices.last { $0.kind == .payment || $0.kind == .response }
            ?? choices.last { $0.kind == .main }
            ?? choices.last
    }
}

public struct PracticeResult: Codable, Hashable, Sendable {
    public let matchID: String
    public let decision: String
    public let won: Bool

    public init?(source: MatchRecord, decision: PracticeDecision, finished: GameState) {
        guard source.permitsPractice, source.startedAt == finished.createdAt,
              Engine.isGameOver(finished).done,
              let winner = finished.players.first(where: { $0.id == finished.winnerId }) else { return nil }
        matchID = source.id
        self.decision = decision.label
        won = winner.controller == .human
    }
}

extension MatchRecord {
    var permitsPractice: Bool {
        surface == .local && (mode == .practice || mode == .hot_seat) && roomCode == nil && winnerId != nil
    }
}

extension GameLog {
    /// A partial log remains viewable, never playable. Reject masked or missing
    /// instances even if those cards would not have been drawn in the original game.
    public func practiceDecisions(in positions: [GameState], source: MatchRecord?) -> [PracticeDecision] {
        guard let source, source.permitsPractice, initial.version == 1, initial.deckVersion == "v1",
              initial.turnCount == 1, initial.pending == nil, initial.turn.phase == .draw,
              initial.currentPlayerIndex == 0, initial.winnerId == nil, initial.discardPile.isEmpty,
              initial.turn.playsUsed == 0, initial.turn.doubleRentMultiplier == 1,
              (2...5).contains(initial.players.count), Set(initial.players.map(\.id)).count == initial.players.count,
              let human = initial.players.first(where: { $0.controller == .human }),
              initial.players.allSatisfy({ player in
                  !player.id.isEmpty && (player.id == human.id || player.controller == .bot)
                      && player.hand.count == 5 && player.bank.isEmpty && player.properties == PropertyLanes()
              }),
              source.startedAt == initial.createdAt, source.players == initial.players.map(\.name),
              source.variant == initial.variant, source.viewerWon == (source.winnerId == human.id),
              positions.count == actions.count + 1, let final = positions.last,
              final.turnCount == source.turnCount, final.winnerId == source.winnerId,
              Engine.isGameOver(final).done else { return [] }
        let variant = initial.resolvedVariant
        let expected = Set(Catalog.definitions(variant).flatMap { card in
            (1...card.quantity).map { "\(card.id)#\($0)" }
        })
        let dealt = initial.players.flatMap(\.hand) + initial.drawPile
        guard expected.count == dealt.count, Set(dealt) == expected else { return [] }

        var choices: [PracticeDecision] = []
        for (index, action) in actions.enumerated() where action.playerId == human.id {
            let state = positions[index]
            let prompt = Engine.nextPrompt(state)
            guard prompt.playerId == human.id, !Engine.isGameOver(state).done else { return [] }
            // A draw is the start of a turn. Other checkpoints must really offer a choice,
            // not a forced counter acknowledgement, empty payment or auto-pass.
            guard prompt.kind == .draw || Engine.getLegalActions(state, human.id).count > 1 else { continue }
            let name = action.cardId.map { Catalog.displayName($0, variant) } ?? "a card"
            let title: String
            let detail: String
            var doubled = false
            switch prompt.kind {
            case .draw:
                title = "Start of turn"
                detail = "Pick up before the draw, with the same deck order."
            case .payment:
                guard case .payment(let request)? = state.pending else { return [] }
                doubled = (request.rentCharge?.multiplier ?? 1) > 1
                title = "\(doubled ? "Double Rent" : "Payment") · $\(request.amount)"
                let paid = action.cards ?? []
                let fromBank = state.players.first { $0.id == human.id }?.bank ?? []
                let names = paid.prefix(2).map { card in
                    Catalog.displayName(card, variant) + (fromBank.contains(card) ? " (bank)" : "")
                }
                detail = "You paid with " + names.joined(separator: " + ") + (paid.count > 2 ? " + \(paid.count - 2) more." : ".")
            case .response:
                title = "Just Say No"
                detail = action.useJustSayNo == true ? "You blocked the action." : "You let the action through."
            case .main:
                switch action.type {
                case .play_to_bank: title = "Bank · \(name)"
                case .play_property: title = "Place · \(name)"
                case .move_wild: title = "Move a wild"
                case .pass_turn: title = "End turn"
                default: title = name
                }
                detail = "Choose a different play from your original hand."
            case .debt:
                title = "Repay debt"
                detail = "Choose which card to repay."
            case .selection:
                title = "Choose a target"
                detail = "Change your selection before it resolves."
            case .discard:
                title = "Discard · \(name)"
                detail = "Choose which cards to keep."
            }
            choices.append(PracticeDecision(id: index, turn: state.turnCount, title: title,
                                            detail: detail, kind: prompt.kind, doubleRent: doubled))
        }
        return choices
    }
}
