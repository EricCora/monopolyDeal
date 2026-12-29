import DealAI
import DealEngine
import DealStats
import Observation
import SwiftUI

/// One thing a card can do, as offered to the player.
struct CardOption: Identifiable {
    let id: Int
    var label: String
    var detail: String?
    var legal: LegalAction
    /// Leave off the "Big play" badge, as on a rent color that earns less than another.
    var hidesRiskBadge = false
}

struct ChooserContent: Identifiable {
    let id = UUID()
    var cardId: String
    var title: String
    /// Why the card can't do what it's meant for, when only something lesser is on offer.
    var note: String?
    var options: [CardOption]
    /// Only the initial selection can be replaced by another hand tap. The same
    /// chooser also serves board moves and follow-ups on already committed plays.
    var fromHand = false
}

struct PlaySpotlight: Identifiable, Equatable {
    let id = UUID()
    var cardId: String
    var playerName: String
}

struct RiskyConfirmation: Identifiable {
    let id = UUID()
    var action: Action
    var label: String
    var risk: RiskLevel
    var preview: String
}

/// Screen state for one table: what's selected, and which dialogs are open.
@MainActor
@Observable
final class TableUI {
    @ObservationIgnored var handSettlesAt = ContinuousClock.now
    var selectedCardId: String?
    var chooser: ChooserContent?
    var confirmation: RiskyConfirmation?
    var paymentCards: [String] = []
    var forcedDealPick: ForcedDealPick?
    var inspectedCard: String?
    var inspectedOpponent: PlayerId?
    var showLog = false
    var showRules = false
    var showSettings = false
    var showSaves = false
    var showDiscards = false
    /// The card another player just played, shown large for a moment.
    var spotlight: PlaySpotlight?
    var noStamp: JustSayNoStamp?
    var showBank = false
    /// The hand, opened by hand on another player's turn.
    var handOpen = false
    /// Bumped each time the viewer completes a set, to start the celebration.
    var setBurstToken = 0
    var setBanner: String?
    /// A short explanation of why a tap didn't do anything.
    var notice: String?
    var coach: CoachHint?
    var shakeToken: CGFloat = 0
    var shakeCardId: String?
    /// God mode's deck choice for a draw or Pass Go.
    var deckPick: DeckPickRequest?
    var godModeCue: (on: Bool, token: Int)?

    func dismissHandPreview() {
        guard chooser?.fromHand == true else { return }
        chooser = nil
        selectedCardId = nil
    }

    func clearSelection() {
        selectedCardId = nil
        chooser = nil
        paymentCards = []
        forcedDealPick = nil
    }
}

/// Turns taps into game actions. Shared by every table panel.
@MainActor
struct TableActions {
    let session: any TableSession
    let ui: TableUI
    let confirmRisky: Bool
    let previewHandPlays: Bool
    /// God mode: draws and Pass Go first show the deck. See `GodMode`.
    var godMode = false
    /// The seat god mode belongs to. At a table played on this device, only its draws show the deck.
    var godModeOwner: String?
    let tapFeedback: () -> Void
    let errorFeedback: () -> Void

    /// Everything the hand card can do right now, in the order the rules list it.
    func options(forHandCard cardId: String) -> [CardOption] {
        var shackSets = Set<String>()
        let options: [CardOption] = session.legalActions.enumerated().compactMap { index, legal in
            guard Self.handCardId(legal.action) == cardId else { return nil }
            // A Shack is offered once per property it could attach to, but the player is
            // choosing a set, so only the first placement in each set is shown.
            let action = legal.action
            if action.type == .play_property, action.attachedToCardId != nil,
               !shackSets.insert("\(action.color?.rawValue ?? "")|\(action.setId ?? "")").inserted { return nil }
            let preview = session.game.flatMap { PromptCopy.actionPreview(legal, game: $0) }
            return CardOption(
                id: index,
                label: describe(legal),
                detail: preview?.previewText ?? legal.previewText,
                legal: legal,
                hidesRiskBadge: preview?.hideRiskBadge ?? false
            )
        }
        return orderingRent(options)
    }

    /// Use the same multiplier as applyAction: Classic arms the next ordinary rent;
    /// in No Mercy the colored Double Rent card charges twice the amount directly.
    func rentQuote(_ option: CardOption) -> (amount: Int, multiplier: Int)? {
        let action = option.legal.action
        guard action.type == .play_action, let color = action.color, let cardId = action.cardId, let viewer = session.viewer,
              let kind = Catalog.lookup(cardId, session.variant)?.actionKind else { return nil }
        let multiplier: Int
        switch kind {
        case .rent, .rent_wild: multiplier = session.game?.turn.doubleRentMultiplier ?? 1
        case .double_rent where session.variant == .no_mercy: multiplier = 2
        default: return nil
        }
        return (Engine.getRentAmount(viewer, color, session.variant) * multiplier, multiplier)
    }

    /// Puts rent colors in order of what they'd earn. Only the highest keeps its Big play badge.
    private func orderingRent(_ options: [CardOption]) -> [CardOption] {
        let quotes = options.map(rentQuote)
        return RentChoiceOrder.arrange(quotes.map { $0?.amount }).map { slot in
            var placed = options[slot.index]
            guard let rent = slot.rent, let quote = quotes[slot.index] else { return placed }
            if quote.multiplier > 1 {
                let color = placed.legal.action.color?.label ?? "property"
                placed.label = "Charge $\(rent) (×\(quote.multiplier))"
                placed.detail = "\(color) rent. \(placed.detail ?? "")".trimmingCharacters(in: .whitespaces)
                placed.legal.previewText = "Charge $\(rent) for \(color) rent (×\(quote.multiplier))."
            } else {
                placed.detail = "Earns $\(rent). \(placed.detail ?? "")".trimmingCharacters(in: .whitespaces)
            }
            placed.hidesRiskBadge = slot.hidesRiskBadge
            return placed
        }
    }

    static func handCardId(_ action: Action) -> String? {
        switch action.type {
        case .play_to_bank, .play_property, .play_action, .discard_card, .repay_debt: action.cardId
        default: nil
        }
    }

    func moveOptions(forWild cardId: String) -> [CardOption] {
        session.legalActions.enumerated().compactMap { index, legal in
            guard legal.action.type == .move_wild, legal.action.cardId == cardId else { return nil }
            let target = legal.action.toColor?.label ?? "another color"
            let suffix = legal.action.setId?.contains("auto") == false ? " (new set)" : ""
            return CardOption(id: index, label: "Move to \(target)\(suffix)", detail: nil, legal: legal)
        }
    }

    /// A clearer label than the engine's, since the card is already on screen.
    func describe(_ legal: LegalAction) -> String {
        let action = legal.action
        let variant = session.variant
        switch action.type {
        case .play_to_bank:
            let value = action.cardId.map { Engine.cardMoneyValue($0, variant) } ?? 0
            return "Bank as $\(value)"
        case .play_property:
            let color = action.color?.label ?? ""
            if let cardId = action.cardId, Catalog.card(cardId, variant).kind == .building {
                return "Build on \(color)"
            }
            return "Play to \(color)"
        case .play_action:
            let target = action.targetPlayerId.map { session.playerName($0) }
            if let color = action.color, let target { return "Use on \(target) (\(color.label) rent)" }
            if let target { return "Use on \(target)" }
            if let color = action.color { return "Charge \(color.label) rent" }
            return "Play it"
        case .discard_card:
            return "Discard"
        case .repay_debt:
            let debts = session.viewer?.debts ?? []
            let creditor = debts.first { ($0.id ?? $0.chipId) == action.debtId }?.creditorPlayerId
            return "Repay \(session.playerName(creditor))"
        default:
            return legal.label
        }
    }

    private func restriction(for cardId: String) -> String? {
        guard let game = session.game, let viewerId = session.viewerId else { return nil }
        return Engine.playRestriction(game, playerId: viewerId, cardId: cardId)
    }

    private func immediatePlay(_ cardId: String, options: [CardOption]) -> LegalAction? {
        guard options.count == 1, let legal = options.first?.legal else { return nil }
        switch (Catalog.card(cardId, session.variant).kind, legal.action.type) {
        case (.money, .play_to_bank), (.property, .play_property): return legal
        case (.wild, .play_property) where !previewHandPlays: return legal
        default: return nil
        }
    }

    func handHint(_ cardId: String) -> String {
        let kind = Catalog.card(cardId, session.variant).kind
        guard kind == .money || kind == .property || (kind == .wild && !previewHandPlays),
              let play = immediatePlay(cardId, options: options(forHandCard: cardId)),
              !(confirmRisky && play.requiresConfirmation == true) else { return "Opens play options" }
        return describe(play) + " immediately"
    }

    func tapHandCard(_ cardId: String) {
        guard !session.isPaused, !session.actionInFlight, ui.confirmation == nil else { return }
        if session.prompt?.kind == .main && ContinuousClock.now < ui.handSettlesAt { return }
        if previewHandPlays {
            // Never dismiss a committed target, property pick or board move.
            guard session.game?.pending == nil else { return }
            if let existing = ui.chooser {
                guard existing.fromHand else { return }
                ui.dismissHandPreview()
                if existing.cardId == cardId { tapFeedback(); return }
            }
            ui.coach = nil
            ui.notice = nil
        }
        let options = session.isViewersPrompt ? options(forHandCard: cardId) : []
        guard !options.isEmpty else {
            ui.shakeCardId = cardId
            ui.shakeToken += 1
            ui.notice = restriction(for: cardId)
            errorFeedback()
            return
        }
        tapFeedback()
        ui.selectedCardId = cardId
        let card = Catalog.card(cardId, session.variant)
        if let play = immediatePlay(cardId, options: options) {
            run(play)
        } else {
            ui.chooser = ChooserContent(cardId: cardId, title: card.kind == .money ? "$\(card.value)" : card.name, note: restriction(for: cardId), options: options, fromHand: true)
        }
    }

    func tapBoardCard(_ cardId: String, in color: PropertyColor) {
        guard session.isViewersPrompt, !session.isPaused else { return }
        let options = moveOptions(forWild: cardId)
        if options.isEmpty {
            ui.inspectedCard = cardId
            return
        }
        tapFeedback()
        ui.chooser = ChooserContent(cardId: cardId, title: "Move Wild", options: options)
    }

    /// Runs an action, asking first if it's risky and the player wants to be asked.
    func run(_ legal: LegalAction) {
        if legal.requiresConfirmation == true && confirmRisky {
            let preview = session.game.flatMap { PromptCopy.actionPreview(legal, game: $0) }
            ui.chooser = nil
            ui.confirmation = RiskyConfirmation(
                action: legal.action,
                label: legal.label,
                risk: legal.riskLevel ?? .medium,
                preview: preview?.previewText ?? legal.previewText ?? "This play can't be undone once it resolves."
            )
            return
        }
        perform(legal.action)
    }

    func perform(_ action: Action) {
        // Leave the submitted payment selected until the request actually changes.
        // A server error can then be resolved without picking the same cards again.
        let attemptedPayment = action.type == .pay_request ? ui.paymentCards : []
        ui.clearSelection()
        ui.paymentCards = attemptedPayment
        ui.confirmation = nil
        if godMode, action.pick == nil, let game = session.game,
           let count = Engine.drawCount(for: action, in: game), count > 0,
           // Online and nearby, this phone only draws for its own seat. At a shared table,
           // nobody but the owner ever sees the picker.
           !(session is LocalMatch) || GodModeSeats.applies(owner: godModeOwner, players: game.players, playerId: action.playerId) {
            pickFromDeck(action, count: count)
            return
        }
        session.perform(action)
    }

    /// Fetches the deck, then lets the player choose. Without a deck to show, the draw goes ahead as usual.
    private func pickFromDeck(_ action: Action, count: Int) {
        let request = DeckPickRequest(action: action, count: count)
        ui.deckPick = request
        let session = session
        let ui = ui
        Task { @MainActor in
            let pile = await session.peekDeck()
            guard ui.deckPick?.id == request.id else { return }
            if let pile, !pile.isEmpty {
                ui.deckPick?.pile = pile
            } else {
                ui.deckPick = nil
                session.perform(action)
            }
        }
    }

    /// Draws the cards chosen in the deck picker.
    func drawPicked(_ pick: [String]) {
        guard let request = ui.deckPick else { return }
        ui.deckPick = nil
        var chosen = request.action
        chosen.pick = pick
        session.perform(chosen)
    }
}
