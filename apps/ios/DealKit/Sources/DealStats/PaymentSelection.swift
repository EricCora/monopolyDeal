import DealEngine

/// Human Auto-Select only. Mirrors src/ui/paymentSelection.ts; the bot and
/// replay suggestion remains bank-first, but mixed payments can spare cash.
public enum PaymentSelection {
    public static func automatic(_ game: GameState) -> [String] {
        guard case .payment(let request) = game.pending,
              let payer = Engine.player(game, request.targetPlayerId) else { return [] }
        let variant = game.resolvedVariant
        let amount = request.amount
        let baseline = Engine.suggestedPaymentCards(game, playerId: payer.id, amount: amount)
        let ceiling = baseline.reduce(0) { $0 + Engine.cardMoneyValue($1, variant) }
        let bank = Set(payer.bank)
        let propertyLimit = baseline.filter { !bank.contains($0) }.count
        if ceiling == amount || (ceiling > amount && propertyLimit == 0) { return baseline }

        var available = payer.bank
        var candidates = payer.bank
        for color in PropertyColor.allCases {
            for lane in Engine.propertySets(payer, color, variant) {
                let complete = Engine.isCompletePropertySet(lane.entries, color, variant)
                let parents = Set(lane.entries.compactMap(\.attachedToCardId))
                for entry in lane.entries {
                    let id = entry.cardId
                    available.append(id)
                    // Don't add a new set break, Wild or attached building loss.
                    if baseline.contains(id) || (!complete && !parents.contains(id) && Catalog.card(id, variant).kind == .property) {
                        candidates.append(id)
                    }
                }
            }
        }
        func eligible(_ id: String) -> Bool { variant != .no_mercy || !Catalog.isEveryColorWild(id, variant) }
        if ceiling < amount { return available.filter(eligible) }

        // One best subset per dollar total; ties preserve table order.
        typealias Pick = (ids: [String], properties: Int, actions: Int)
        var picks: [Int: Pick] = [0: ([], 0, 0)]
        for id in candidates where eligible(id) {
            let worth = Engine.cardMoneyValue(id, variant)
            guard worth > 0 else { continue }
            for (total, pick) in picks where total < amount {
                let sum = total + worth
                let properties = pick.properties + (bank.contains(id) ? 0 : 1)
                guard sum < ceiling, properties <= propertyLimit else { continue }
                let actions = pick.actions + (bank.contains(id) && Catalog.card(id, variant).kind != .money ? 1 : 0)
                if let held = picks[sum], (held.properties, held.actions, held.ids.count) <= (properties, actions, pick.ids.count + 1) {
                    continue
                }
                picks[sum] = (pick.ids + [id], properties, actions)
            }
        }
        guard let best = picks.keys.filter({ $0 >= amount }).min(), let cards = picks[best]?.ids else { return baseline }
        var action = Action(.pay_request, playerId: payer.id)
        action.cards = cards
        return Engine.applyLiveAction(game, action).error == nil ? cards : baseline
    }
}
