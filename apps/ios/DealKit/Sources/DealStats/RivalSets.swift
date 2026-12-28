import DealEngine

/// One side of a Forced Deal picked before the other.
public struct ForcedDealPick: Equatable, Sendable {
    public var isGive: Bool
    public var cardId: String

    public init(isGive: Bool, cardId: String) {
        self.isGive = isGive
        self.cardId = cardId
    }
}

/// What a choice does to property sets. Mirrors `src/ui/table/rivalSets.ts`.
public enum RivalSets {
    /// Colors in which paying these cards gives the collector another complete set.
    /// The engine makes the transfer on a throwaway copy, so Wild colors, buildings and
    /// combinations come out exactly as they will for real.
    public static func setsCompleted(_ game: GameState, paying cards: [String]) -> [PropertyColor] {
        guard !cards.isEmpty, case .payment(var request) = game.pending else { return [] }
        let variant = game.resolvedVariant
        var trial = game
        trial.history = []
        request.amount = 0
        trial.pending = .payment(request)
        var pay = Action(.pay_request, playerId: request.targetPlayerId)
        // The order the Pay button submits.
        pay.cards = cards.sorted {
            let delta = Engine.cardMoneyValue($0, variant) - Engine.cardMoneyValue($1, variant)
            return delta != 0 ? delta < 0 : $0 < $1
        }
        let result = Engine.applyAction(trial, pay)
        guard result.error == nil,
              let before = Engine.player(game, request.sourcePlayerId),
              let after = Engine.player(result.state, request.sourcePlayerId) else { return [] }
        return PropertyColor.allCases.filter { complete(after, $0, variant) > complete(before, $0, variant) }
    }

    /// Colors this card completes on top of the other picked cards, so each card is credited only with its own.
    public static func setsAdded(_ game: GameState, by card: String, selected: [String]) -> [PropertyColor] {
        let others = selected.filter { $0 != card }
        let without = setsCompleted(game, paying: others)
        return setsCompleted(game, paying: others + [card]).filter { !without.contains($0) }
    }

    /// Cards that complete one of their sets, alone or along with what is already picked.
    public static func completingCards(_ game: GameState, payable: [String], selected: [String]) -> Set<String> {
        Set(payable.filter { !setsAdded(game, by: $0, selected: selected).isEmpty })
    }

    public static func warning(_ colors: [PropertyColor]) -> String? {
        let names = colors.map(\.label)
        guard let last = names.last else { return nil }
        if names.count == 1 { return "This completes their \(last) set" }
        return "This completes their \(names.dropLast().joined(separator: ", ")) and \(last) sets"
    }

    /// Cards in the player's set of this color that is still being built, else in the finished one.
    public static func progress(_ player: PlayerState, _ color: PropertyColor, _ variant: GameVariant, excluding: String? = nil) -> (have: Int, need: Int) {
        let sets = Engine.propertySets(player, color, variant)
        func count(_ entries: [PropertyCardPlacement]) -> Int {
            entries.filter { entry in
                let kind = Catalog.card(entry.cardId, variant).kind
                return entry.cardId != excluding && (kind == .property || kind == .wild)
            }.count
        }
        let building = sets.filter { !Engine.isCompletePropertySet($0.entries, color, variant) }.map { count($0.entries) }.max() ?? 0
        let have = building > 0 ? building : sets.map { count($0.entries) }.max() ?? 0
        return (min(have, color.setSize), color.setSize)
    }

    /// "You have 2 of 3". A card that could go to several colors names the closest one.
    public static func progressCaption(_ viewer: PlayerState, _ variant: GameVariant, cardId: String, colors: [PropertyColor], excluding: String? = nil) -> String {
        var best: (color: PropertyColor, have: Int, need: Int)?
        for color in PropertyColor.allCases where colors.contains(color) {
            let (have, need) = progress(viewer, color, variant, excluding: excluding)
            if best.map({ have * $0.need > $0.have * need }) ?? true { best = (color, have, need) }
        }
        guard let best else { return "" }
        return Catalog.card(cardId, variant).kind == .wild
            ? "\(best.color.label): \(best.have) of \(best.need)"
            : "You have \(best.have) of \(best.need)"
    }

    /// The first pick is kept; picking the other side returns the swaps to perform.
    /// Picking the same side switches cards, and picking the same card clears it.
    public static func forcedDealTap(_ selection: ForcedDealPick?, _ tapped: ForcedDealPick, picks: [LegalAction]) -> (selection: ForcedDealPick?, matches: [LegalAction]) {
        guard let selection, selection.isGive != tapped.isGive else {
            return (selection == tapped ? nil : tapped, [])
        }
        let give = selection.isGive ? selection.cardId : tapped.cardId
        let take = selection.isGive ? tapped.cardId : selection.cardId
        return (selection, picks.filter { $0.action.type == .forced_deal_pick && $0.action.giveCardId == give && $0.action.takeCardId == take })
    }

    private static func complete(_ player: PlayerState, _ color: PropertyColor, _ variant: GameVariant) -> Int {
        Engine.propertySets(player, color, variant).filter { Engine.isCompletePropertySet($0.entries, color, variant) }.count
    }
}
