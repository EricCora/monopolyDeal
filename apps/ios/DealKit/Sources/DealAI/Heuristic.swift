import DealEngine

/// Mirrors `src/ai/heuristic.ts`.
public struct ScoredAction: Hashable, Sendable {
    public var action: Action
    public var label: String
    public var score: Double
    public var reason: String
}

public enum Heuristic {
    private static func actionKindScore(_ kind: ActionKind) -> Double {
        switch kind {
        case .deal_breaker: 650
        case .forced_deal: 560
        case .sly_deal: 500
        case .debt_collector: 450
        case .its_my_birthday: 430
        case .rent, .rent_wild: 410
        case .just_say_no: 230
        case .pass_go: 380
        case .house: 360
        case .hotel: 330
        case .double_rent: 340
        case .forced_debt: 520
        case .go_again: 480
        case .heist: 500
        case .market_crash: 560
        case .repossession: 540
        case .shack: 320
        case .super_sly_deal: 620
        case .tax_collector: 500
        case .tough_luck: 470
        case .unfair_trade: 360
        case .yoink: 460
        }
    }

    /// How good a pile the property or Wild joins. Completing a set is best, then joining the
    /// fullest open pile. An any-color Wild alone can never complete a set, so starting a new
    /// color with one scores below anything else. Buildings score 0: this is only about piles.
    /// Mirrors `propertyPlacementScore` in `src/ai/heuristic.ts`.
    public static func propertyPlacementScore(_ state: GameState, actorId: PlayerId, action: Action) -> Double {
        let variant = state.resolvedVariant
        func isProperty(_ cardId: String) -> Bool {
            let kind = Catalog.card(cardId, variant).kind
            return kind == .property || kind == .wild
        }
        guard action.type == .play_property, let cardId = action.cardId, let color = action.color,
              isProperty(cardId), let actor = Engine.player(state, actorId) else { return 0 }
        let everyColor = Catalog.isEveryColorWild(cardId, variant)
        var best: Double = 0
        for set in Engine.propertySets(actor, color, variant) {
            if Engine.isCompletePropertySet(set.entries, color, variant) { continue }
            let pile = set.entries.filter { isProperty($0.cardId) }
            if pile.count >= color.setSize { continue }
            let completes = pile.count + 1 >= color.setSize && (!everyColor || pile.contains { !Catalog.isEveryColorWild($0.cardId, variant) })
            best = max(best, completes ? 120 : Double(pile.count * 25))
        }
        return best == 0 && everyColor ? -30 : best
    }

    private static let holdInHand: Set<ActionKind> = [.deal_breaker, .just_say_no, .sly_deal, .forced_deal, .super_sly_deal]

    /// No Mercy effects worth a Just Say No whatever else is at stake.
    private static let alwaysBlock: Set<String> = ["repossession", "tax_collector", "tough_luck", "super_sly_deal"]

    /// How many times a bot may reposition Wilds in one turn.
    public static let maxWildMovesPerTurn = 2

    private static func isPileCard(_ cardId: String, _ variant: GameVariant) -> Bool {
        let kind = Catalog.card(cardId, variant).kind
        return kind == .property || kind == .wild
    }

    private static func money(_ cardId: String, _ variant: GameVariant) -> Int { Engine.cardMoneyValue(cardId, variant) }

    public static func wildMovesThisTurn(_ state: GameState) -> Int {
        var wildMoves = 0
        for event in state.history.reversed() {
            if event.type == "draw" || event.type == "turn_passed" || event.type == "go_again" { break }
            if event.type == "wild_move" { wildMoves += 1 }
        }
        return wildMoves
    }

    /// The other property cards in the pile that holds `cardId`.
    private static func pileMates(_ player: PlayerState, _ color: PropertyColor, _ cardId: String, _ variant: GameVariant) -> Int {
        guard let set = Engine.propertySets(player, color, variant).first(where: { $0.entries.contains { $0.cardId == cardId } }) else { return 0 }
        return set.entries.filter { $0.cardId != cardId && isPileCard($0.cardId, variant) }.count
    }

    private static func placement(_ state: GameState, _ actorId: PlayerId, _ cardId: String, _ color: PropertyColor) -> Double {
        var action = Action(.play_property, playerId: actorId)
        action.cardId = cardId
        action.color = color
        return propertyPlacementScore(state, actorId: actorId, action: action)
    }

    /// Taking a card: how well it joins the bot's piles, how much it sets the owner back, and its worth.
    private static func takeValue(_ state: GameState, _ actorId: PlayerId, _ owner: PlayerState, _ cardId: String, _ sourceColor: PropertyColor, _ destination: PropertyColor) -> Double {
        let variant = state.resolvedVariant
        return placement(state, actorId, cardId, destination) + Double(10 * pileMates(owner, sourceColor, cardId, variant) + money(cardId, variant))
    }

    /// Giving a card away: what its own pile loses, and its worth.
    private static func giveCost(_ state: GameState, _ actor: PlayerState, _ cardId: String, _ color: PropertyColor) -> Double {
        let variant = state.resolvedVariant
        return Double(30 * pileMates(actor, color, cardId, variant) + money(cardId, variant))
    }

    private static func bestTake(_ state: GameState, _ actorId: PlayerId, _ owner: PlayerState) -> Double? {
        let variant = state.resolvedVariant
        var best: Double?
        for movable in Engine.movablePropertyCards(owner, variant) {
            let definition = Catalog.card(movable.cardId, variant)
            for color in PropertyColor.allCases where Engine.canCardBePlaced(definition, in: color) {
                let value = takeValue(state, actorId, owner, movable.cardId, movable.color, color)
                if best == nil || value > best! { best = value }
            }
        }
        return best
    }

    private static func setWorth(_ player: PlayerState, _ color: PropertyColor, _ setId: String?, _ variant: GameVariant) -> Int {
        guard let set = Engine.propertySets(player, color, variant).first(where: { setId == nil || $0.setId == setId }) else { return 0 }
        return set.entries.reduce(0) { $0 + money($1.cardId, variant) }
    }

    /// What the payers can actually hand over for a charge of `amount` each.
    private static func collectible(_ state: GameState, _ payers: [PlayerState], _ amount: Int, onePayer: Bool) -> Int {
        let variant = state.resolvedVariant
        var total = 0
        var best = 0
        for payer in payers {
            let paid = min(amount, Engine.totalPayableValue(payer, variant))
            total += paid
            best = max(best, paid)
        }
        return onePayer ? best : total
    }

    private static func rentCollection(_ state: GameState, _ actor: PlayerState, _ kind: ActionKind, _ color: PropertyColor, _ multiplier: Int) -> Int {
        let variant = state.resolvedVariant
        let opponents = state.players.filter { $0.id != actor.id }
        return collectible(state, opponents, Engine.getRentAmount(actor, color, variant) * multiplier, onePayer: variant == .classic && kind == .rent)
    }

    /// The most the rent cards in hand could collect, at the given multiplier.
    private static func bestRentInHand(_ state: GameState, _ actor: PlayerState, excluding excluded: String, _ multiplier: Int) -> Int {
        let variant = state.resolvedVariant
        var best = 0
        for cardId in actor.hand where cardId != excluded {
            let card = Catalog.card(cardId, variant)
            guard let kind = card.actionKind, kind == .rent || kind == .rent_wild else { continue }
            for color in PropertyColor.allCases where card.rentColors.contains(color) {
                best = max(best, rentCollection(state, actor, kind, color, multiplier))
            }
        }
        return best
    }

    /// What a charge card is expected to collect, or nil if the action isn't a charge.
    private static func expectedCollection(_ state: GameState, _ actor: PlayerState, _ action: Action) -> Int? {
        let variant = state.resolvedVariant
        let target = action.targetPlayerId.flatMap { Engine.player(state, $0) }
        if case .rent(let pending) = state.pending {
            return target.map { collectible(state, [$0], pending.amount, onePayer: true) } ?? 0
        }
        guard let kind = Catalog.card(action.cardId ?? "", variant).actionKind else { return nil }
        let opponents = state.players.filter { $0.id != actor.id }
        let multiplier = state.pending == nil ? state.turn.doubleRentMultiplier : 1
        switch kind {
        case .rent, .rent_wild:
            return action.color.map { rentCollection(state, actor, kind, $0, multiplier) } ?? 0
        case .double_rent where variant == .no_mercy:
            return action.color.map { rentCollection(state, actor, kind, $0, 2) } ?? 0
        case .its_my_birthday:
            return collectible(state, opponents, 2, onePayer: false)
        case .debt_collector:
            return target.map { collectible(state, [$0], 5, onePayer: true) } ?? 0
        case .yoink:
            return target.map { collectible(state, [$0], 10, onePayer: true) } ?? 0
        default:
            return nil
        }
    }

    /// Charging nobody who can pay wastes the card; otherwise each dollar collected counts.
    private static func chargeScore(_ expected: Int) -> Double {
        expected <= 0 ? 150 : Double(410 + 10 * expected)
    }

    /// What the bot stands to lose (or, answering a counter to its own card, to gain).
    private static func counterStake(_ state: GameState, _ request: CounterRequest) -> Int {
        let variant = state.resolvedVariant
        let defending = request.awaitingPlayerId == request.targetPlayerId
        switch request.effect {
        case .payment(let payment):
            guard let target = Engine.player(state, payment.targetPlayerId) else { return 0 }
            if !defending { return collectible(state, [target], payment.amount, onePayer: true) }
            let cards = Engine.suggestedPaymentCards(state, playerId: target.id, amount: payment.amount)
            return cards.reduce(0) { $0 + money($1, variant) + (isPileCard($1, variant) ? 3 : 0) }
        case .dealBreaker: return 20
        case .slyDeal: return 5
        case .forcedDeal: return 4
        case .noMercy(let effect):
            if alwaysBlock.contains(effect.effect) { return 20 }
            if effect.effect == "forced_debt" { return 3 }
            if effect.effect == "unfair_trade" { return 4 }
            return 5
        case .rent: return 4
        }
    }

    /// Board strength a Wild move must raise: a complete set, then how full the fullest open
    /// pile is (squared, so gathering cards beats spreading them), then rent. Colors add up
    /// independently, and a move counts only if it raises the total, so moves can't cycle.
    private static func colorPotential(_ player: PlayerState, _ color: PropertyColor, _ variant: GameVariant) -> Int {
        var complete = false
        var open = 0
        for set in Engine.propertySets(player, color, variant) {
            if Engine.isCompletePropertySet(set.entries, color, variant) { complete = true }
            else { open = max(open, set.entries.filter { isPileCard($0.cardId, variant) }.count) }
        }
        return (complete ? 100 : 0) + 10 * open * open + Engine.getRentAmount(player, color, variant)
    }

    /// Per-ranking memo of color potentials, since many Wild moves share a source or a color.
    private final class PotentialCache {
        var values: [String: Int] = [:]
        func memo(_ key: String, _ compute: () -> Int) -> Int {
            if let value = values[key] { return value }
            let value = compute()
            values[key] = value
            return value
        }
    }

    private static func wildMoveGain(_ state: GameState, _ actorId: PlayerId, _ action: Action, _ cache: PotentialCache) -> Int {
        let variant = state.resolvedVariant
        guard let actor = Engine.player(state, actorId), let cardId = action.cardId,
              let from = action.fromColor, let to = action.toColor else { return 0 }
        func before(_ color: PropertyColor) -> Int {
            cache.memo("\(actorId)|\(color.rawValue)") { colorPotential(actor, color, variant) }
        }
        let fromAfter = cache.memo("\(actorId)|\(from.rawValue)|-\(cardId)") {
            var without = actor
            without.properties[from] = actor.properties[from].filter { $0.cardId != cardId }
            return colorPotential(without, from, variant)
        }
        var added = actor
        added.properties[to].append(PropertyCardPlacement(cardId: cardId, assignedColor: to, setId: action.setId))
        let toAfter = colorPotential(added, to, variant)
        return fromAfter - before(from) + toAfter - before(to)
    }

    /// Repay a debt with the card that costs least to lose: money, then other actions, then properties, key cards last.
    private static func repayScore(_ cardId: String, _ variant: GameVariant) -> Double {
        let card = Catalog.card(cardId, variant)
        let key = card.actionKind.map { holdInHand.contains($0) } == true || Catalog.isEveryColorWild(cardId, variant)
        let tier = key ? 3 : card.kind == .money ? 0 : (card.kind == .property || card.kind == .wild) ? 2 : 1
        return Double(540 - 20 * tier - money(cardId, variant))
    }

    private static func pickScore(_ state: GameState, _ actorId: PlayerId, _ action: Action) -> Double {
        let variant = state.resolvedVariant
        guard let actor = Engine.player(state, actorId) else { return 520 }
        switch (action.type, state.pending) {
        case (.sly_deal_pick, .slyDeal(let deal)?):
            guard let owner = Engine.player(state, deal.targetPlayerId), let cardId = action.cardId,
                  let source = action.sourceColor, let destination = action.destinationColor else { return 520 }
            return 520 + takeValue(state, actorId, owner, cardId, source, destination)
        case (.forced_deal_pick, .forcedDeal(let deal)?):
            var gain: Double = 0
            if let owner = Engine.player(state, deal.targetPlayerId), let take = action.takeCardId,
               let takeColor = action.takeColor, let destination = action.destinationColor {
                gain = takeValue(state, actorId, owner, take, takeColor, destination)
            }
            guard let give = action.giveCardId, let giveColor = action.giveColor else { return 520 + gain }
            return 520 + gain - giveCost(state, actor, give, giveColor)
        case (.deal_breaker_pick, .dealBreaker(let deal)?):
            guard let owner = Engine.player(state, deal.targetPlayerId), let color = action.color else { return 520 }
            return Double(520 + setWorth(owner, color, action.setId, variant))
        case (.no_mercy_pick, .noMercy(let request)?):
            if let recipientId = action.recipientPlayerId {
                // Hand redistributed cards to whoever is furthest from winning.
                guard let recipient = Engine.player(state, recipientId) else { return 520 }
                return Double(520 - (100 * Engine.countCompleteSets(recipient, variant) + Engine.totalBankValue(recipient, variant)))
            }
            guard let cardId = action.cardId else { return 520 }
            if request.effect == "heist" || request.effect == "tax_collector" { return Double(520 + money(cardId, variant)) }
            if request.effect == "market_crash", let owner = action.targetPlayerId.flatMap({ Engine.player(state, $0) }), let color = action.color {
                return 520 + takeValue(state, actorId, owner, cardId, color, color)
            }
            if request.effect == "repossession", let color = action.color {
                return Double(520 + 30 * pileMates(actor, color, cardId, variant) + money(cardId, variant))
            }
            return 520
        default:
            return 520
        }
    }

    /// How much better a targeted steal or swap is against this opponent than against a bare board.
    private static func targetBonus(_ state: GameState, _ actor: PlayerState, _ kind: ActionKind, _ targetId: PlayerId) -> Double {
        let variant = state.resolvedVariant
        guard let target = Engine.player(state, targetId) else { return 0 }
        switch kind {
        case .sly_deal:
            return min(100, bestTake(state, actor.id, target) ?? 0)
        case .forced_deal:
            let take = bestTake(state, actor.id, target)
            var give: Double?
            for own in Engine.movablePropertyCards(actor, variant) {
                let cost = giveCost(state, actor, own.cardId, own.color)
                if give == nil || cost < give! { give = cost }
            }
            guard let take, let give else { return 0 }
            return max(-100, min(100, take - give))
        case .deal_breaker:
            var best = 0
            for color in PropertyColor.allCases {
                for set in Engine.propertySets(target, color, variant) where Engine.isCompletePropertySet(set.entries, color, variant) {
                    best = max(best, setWorth(target, color, set.setId, variant))
                }
            }
            return Double(min(40, best))
        default:
            return 0
        }
    }

    private static func score(_ state: GameState, actorId: PlayerId, item: LegalAction, cache: PotentialCache = PotentialCache()) -> ScoredAction {
        let variant = state.resolvedVariant
        let action = item.action
        func scored(_ score: Double, _ reason: String) -> ScoredAction {
            ScoredAction(action: action, label: item.label, score: score, reason: reason)
        }
        switch action.type {
        case .draw_cards:
            return scored(900, "Drawing unlocks the whole turn.")
        case .discard_card:
            return scored(Double(80 - Engine.cardMoneyValue(action.cardId ?? "", variant)), "Discarding a lower-value card preserves stronger options.")
        case .counter_response:
            guard action.useJustSayNo == true else { return scored(260, "Passing on the counter preserves cards for later.") }
            let held = (Engine.player(state, actorId)?.hand ?? []).filter { Catalog.card($0, variant).actionKind == .just_say_no }.count
            var stake = 0
            if case .counter(let request) = state.pending { stake = counterStake(state, request) }
            // With a spare Just Say No, smaller stakes are worth blocking.
            if stake < (held >= 2 ? 2 : 4) { return scored(200, "Too little is at stake to spend a Just Say No.") }
            return scored(500, "Countering can fully cancel the incoming effect.")
        case .pay_request:
            let paid = (action.cards ?? []).reduce(0) { $0 + Engine.cardMoneyValue($1, variant) }
            var amount = 0
            if case .payment(let request) = state.pending { amount = request.amount }
            let sensible = Engine.suggestedPaymentCards(state, playerId: actorId, amount: amount).sorted()
            if (action.cards ?? []).sorted() == sensible {
                return scored(300, "This is what a careful player would hand over.")
            }
            return scored(Double(250 - paid), "Prefer lower-cost payment options when resolving debt.")
        case .play_property:
            let beforeSets = Engine.player(state, actorId).map { Engine.countCompleteSets($0, variant) } ?? 0
            let base: Double = Catalog.card(action.cardId ?? "", variant).kind == .property ? 420 : 340
            return scored(base + (beforeSets >= 2 ? 180 : 40) + propertyPlacementScore(state, actorId: actorId, action: action), "Playing property directly improves set progress and win pressure.")
        case .move_wild:
            // Moving a Wild is free, so it only scores above Pass when it strictly raises complete
            // sets and rent. That can't go round in circles, and the per-turn cap backs it up.
            let gain = wildMovesThisTurn(state) < maxWildMovesPerTurn ? wildMoveGain(state, actorId, action, cache) : 0
            return scored(gain > 0 ? Double(215 + gain) : 5, "Moving a wild can optimize set completion and future rent value.")
        case .play_to_bank:
            // Banked, a Deal Breaker is only $5. Hold it for a target, unless the hand has to shrink.
            let handLimit = state.ruleset?.maxHandAtEndTurn ?? Engine.defaultRuleset.maxHandAtEndTurn
            if let kind = Catalog.card(action.cardId ?? "", variant).actionKind, holdInHand.contains(kind),
               (Engine.player(state, actorId)?.hand.count ?? 0) <= handLimit {
                return scored(10, "This card is worth more played later than banked now.")
            }
            return scored(Double(200 + Engine.cardMoneyValue(action.cardId ?? "", variant) * 6), "Banking increases payment resilience and future spend flexibility.")
        case .play_action:
            let card = Catalog.card(action.cardId ?? "", variant)
            let actor = Engine.player(state, actorId)
            let expected = actor.flatMap { expectedCollection(state, $0, action) }
            var base = card.actionKind.map(actionKindScore) ?? 300
            if let expected {
                base = chargeScore(expected)
                // Double Rent has already been paid for: cash it in.
                if state.pending == nil && state.turn.doubleRentMultiplier > 1 && (card.actionKind == .rent || card.actionKind == .rent_wild) && expected > 0 { base += 100 }
            } else if card.actionKind == .double_rent, let actor {
                // Classic Double Rent doubles the next rent, so it is worth only what doubling adds.
                let single = bestRentInHand(state, actor, excluding: action.cardId ?? "", state.turn.doubleRentMultiplier)
                let doubled = bestRentInHand(state, actor, excluding: action.cardId ?? "", state.turn.doubleRentMultiplier * 2)
                base = doubled > single ? chargeScore(doubled) : 150
            } else if let kind = card.actionKind, let actor, let target = action.targetPlayerId, state.pending == nil {
                base += targetBonus(state, actor, kind, target)
            }
            return scored(base + (item.requiresPropertyTransfer == true ? 40 : 0), "\(card.name) is a high-leverage action in this position.")
        case .sly_deal_pick, .forced_deal_pick, .deal_breaker_pick, .no_mercy_pick:
            return scored(pickScore(state, actorId, action), "Resolving a targeted property selection can swing set control.")
        case .repay_debt:
            return scored(repayScore(action.cardId ?? "", variant), "Repaying with the card that costs least to lose.")
        case .resolve_debt_card:
            var value: Double = 540
            if action.mode == "property", let cardId = action.cardId, let color = action.color { value += placement(state, actorId, cardId, color) }
            if action.mode == "action" {
                var play = Action(.play_action, playerId: actorId)
                play.cardId = action.cardId
                play.targetPlayerId = action.targetPlayerId
                play.color = action.color
                let playScore = score(state, actorId: actorId, item: LegalAction(label: item.label, action: play)).score
                value = playScore > Double(200 + money(action.cardId ?? "", variant) * 6) ? 560 : 530
            }
            return scored(value, "Clearing a required debt step keeps the turn moving legally.")
        case .pass_turn:
            let spent = state.turn.playsUsed >= (state.ruleset?.maxPlaysPerTurn ?? Engine.defaultRuleset.maxPlaysPerTurn)
            return spent
                ? scored(210, "Play budget is spent; passing is efficient.")
                : scored(20, "Passing early can avoid overextending.")
        }
    }

    public static func rank(_ state: GameState, actorId: PlayerId, legalActions: [LegalAction]) -> [ScoredAction] {
        let cache = PotentialCache()
        // Array.prototype.sort is stable, so ties keep their legal-action order.
        return legalActions.enumerated()
            .map { (offset: $0.offset, scored: score(state, actorId: actorId, item: $0.element, cache: cache)) }
            .sorted { $0.scored.score != $1.scored.score ? $0.scored.score > $1.scored.score : $0.offset < $1.offset }
            .map(\.scored)
    }

    private static func strength(_ state: GameState, _ playerId: PlayerId) -> Int {
        guard let player = Engine.player(state, playerId) else { return 0 }
        let variant = state.resolvedVariant
        return Engine.countCompleteSets(player, variant) * 100 + Engine.totalBankValue(player, variant)
    }

    public static func choose(_ state: GameState, actorId: PlayerId, legalActions: [LegalAction]) -> ScoredAction? {
        if legalActions.isEmpty { return nil }
        let ranked = rank(state, actorId: actorId, legalActions: legalActions)
        let top = ranked[0]
        if top.action.type == .pass_turn && strength(state, actorId) < 180 {
            if let better = ranked.first(where: { $0.action.type != .pass_turn && $0.action.type != .move_wild && $0.score >= top.score }) { return better }
        }
        return top
    }
}

/// Mirrors `src/ai/rollout.ts`, the hard bot.
public enum MonteCarlo {
    /// What a card is worth kept in hand. Anything not listed is a little better than an unbanked $1.
    private static func handValue(_ player: PlayerState, _ variant: GameVariant, limit: Int) -> Double {
        let values = player.hand.map { cardId -> Double in
            let card = Catalog.card(cardId, variant)
            if card.kind == .money { return 5 }
            return switch card.actionKind {
            case .deal_breaker, .super_sly_deal: 40
            case .just_say_no: 35
            case .sly_deal: 25
            case .forced_deal: 18
            default: 7
            }
        }
        // Cards past the limit get discarded, so they are worth nothing.
        return values.sorted(by: >).prefix(limit).reduce(0, +)
    }

    /// Cards on the table: complete sets first, then how close each open pile is, then the bank by value.
    private static func boardValue(_ player: PlayerState, _ variant: GameVariant) -> Double {
        let complete = Engine.countCompleteSets(player, variant)
        var value = Double(complete * 220 + (complete >= 2 ? 80 : 0))
        for color in Engine.propertyColors {
            for set in Engine.propertySets(player, color, variant) where !Engine.isCompletePropertySet(set.entries, color, variant) {
                let pile = set.entries.filter { [.property, .wild].contains(Catalog.card($0.cardId, variant).kind) }
                let progress = min(1, Double(pile.count) / Double(color.setSize))
                // Any-color Wilds alone never make a set, so they show no progress.
                let canFinish = pile.contains { !Catalog.isEveryColorWild($0.cardId, variant) }
                value += Double(pile.count * 12) + (canFinish ? 90 * progress * progress : 0)
            }
        }
        for cardId in player.bank { value += Double(6 + 4 * Engine.cardMoneyValue(cardId, variant)) }
        return value
    }

    private static func evaluate(_ state: GameState, _ playerId: PlayerId) -> Double {
        guard let me = Engine.player(state, playerId) else { return -999 }
        let variant = state.resolvedVariant
        let limit = Engine.ruleset(state).maxHandAtEndTurn
        let best = state.players.filter { $0.id != playerId }
            .map { 0.95 * boardValue($0, variant) + Double(5 * min($0.hand.count, limit)) }.max() ?? 0
        return boardValue(me, variant) + handValue(me, variant, limit: limit) - max(0, best)
    }

    /// A deal that fits everything the player can see. The cards they can't see (other hands and
    /// the draw pile) are pooled, sorted so the real deal leaves no trace, and dealt out again.
    /// The discards are shuffled too, because the engine's reshuffle order follows from theirs.
    private static func sampleHiddenCards(_ state: GameState, viewer: PlayerId, rand: inout Engine.SeededRandom) -> GameState {
        var world = state
        let others = state.players.indices.filter { state.players[$0].id != viewer }
        var unseen = Engine.shuffle((others.flatMap { state.players[$0].hand } + state.drawPile).sorted(), rand: &rand)
        for index in others {
            let count = state.players[index].hand.count
            world.players[index].hand = Array(unseen.prefix(count))
            unseen.removeFirst(count)
        }
        world.drawPile = unseen
        world.discardPile = Engine.shuffle(state.discardPile.sorted(), rand: &rand)
        return world
    }

    private static func rolloutChoice(_ state: GameState, _ actorId: PlayerId, _ legal: [LegalAction], _ rand: inout Engine.SeededRandom) -> Action {
        if legal.count == 1 { return legal[0].action }
        let top = Array(Heuristic.rank(state, actorId: actorId, legalActions: legal).prefix(3))
        let roll = rand.next()
        // Mostly the best-ranked move, so imagined turns look like real ones, with a little variety.
        if roll < 0.9 { return top[0].action }
        if roll < 0.96 { return top[min(1, top.count - 1)].action }
        return top[min(2, top.count - 1)].action
    }

    private static func simulate(_ start: GameState, root: PlayerId, depth: Int, rand: inout Engine.SeededRandom) -> Double {
        var state = start
        for step in 0..<depth {
            let status = Engine.isGameOver(state)
            if status.done {
                return status.winnerId == root ? Double(1200 - step * 10) : Double(-1200 + step * 10)
            }
            let prompt = Engine.nextPrompt(state)
            let legal = Engine.getLegalActions(state, prompt.playerId)
            if legal.isEmpty { break }
            let result = Engine.applyAction(state, rolloutChoice(state, prompt.playerId, legal, &rand))
            if result.error != nil { break }
            state = result.state
        }
        return evaluate(state, root)
    }

    /// Moving a Wild costs no play, so a bot whose simulations keep rating it highest would
    /// never end its turn and the game would freeze. Past the limit, it has to do something else.
    private static func allowedMoves(_ state: GameState, _ legalActions: [LegalAction]) -> [LegalAction] {
        guard Heuristic.wildMovesThisTurn(state) >= Heuristic.maxWildMovesPerTurn else { return legalActions }
        let others = legalActions.filter { $0.action.type != .move_wild }
        return others.isEmpty ? legalActions : others
    }

    /// Passing with plays left wastes them when there is a card to put down that only helps from
    /// the table (money, a property, a building), when Pass Go could draw, or when the hand is over
    /// the limit and the next step is throwing a card away. The search looks too few moves ahead
    /// to see this reliably. Cards worth holding, like Deal Breaker, don't count.
    private static func withoutWastefulPass(_ state: GameState, _ actorId: PlayerId, _ legalActions: [LegalAction]) -> [LegalAction] {
        let rules = Engine.ruleset(state)
        guard state.pending == nil, state.turn.phase == .action, state.turn.playsUsed < rules.maxPlaysPerTurn else { return legalActions }
        let overLimit = (Engine.player(state, actorId)?.hand.count ?? 0) > rules.maxHandAtEndTurn
        let canDraw = !state.drawPile.isEmpty || !state.discardPile.isEmpty
        let useful = legalActions.contains { item in
            switch item.action.type {
            case .play_to_bank: overLimit || Catalog.card(item.action.cardId ?? "", state.resolvedVariant).kind == .money
            case .play_property: overLimit || !Catalog.isEveryColorWild(item.action.cardId ?? "", state.resolvedVariant)
            case .play_action: overLimit || (canDraw && (Engine.drawCount(for: item.action, in: state) ?? 0) > 0)
            default: false
            }
        }
        return useful ? legalActions.filter { $0.action.type != .pass_turn } : legalActions
    }

    /// Choices whose worth lies in which pile or card they touch, not in what happens next.
    private static let picks: Set<ActionType> = [.sly_deal_pick, .forced_deal_pick, .deal_breaker_pick, .repay_debt]

    /// Simulations only count complete sets, so they can't tell a good pile from a bad one for
    /// the same card. Keep only each card's best piles and let them judge the rest. The same
    /// goes for which card a Sly Deal, Forced Deal or Deal Breaker takes, or a debt is repaid
    /// with: only the best-scored picks are simulated.
    private static func bestPlacements(_ state: GameState, _ actorId: PlayerId, _ legalActions: [LegalAction]) -> [LegalAction] {
        if !legalActions.isEmpty && legalActions.allSatisfy({ picks.contains($0.action.type) }) {
            let ranked = Heuristic.rank(state, actorId: actorId, legalActions: legalActions)
            let keep = Set(ranked.filter { $0.score == ranked[0].score }.map(\.action))
            return legalActions.filter { keep.contains($0.action) }
        }
        var best: [String: Double] = [:]
        func score(_ item: LegalAction) -> Double { Heuristic.propertyPlacementScore(state, actorId: actorId, action: item.action) }
        for item in legalActions where item.action.type == .play_property {
            let cardId = item.action.cardId ?? ""
            let value = score(item)
            if best[cardId].map({ value > $0 }) ?? true { best[cardId] = value }
        }
        return legalActions.filter { $0.action.type != .play_property || score($0) == best[$0.action.cardId ?? ""] }
    }

    /// `timeBudget` limits how long the search runs. A Forced Deal can offer over 200 moves,
    /// so under a budget the most promising moves go first, and running out of time only
    /// drops the weakest. At least one move is always evaluated.
    public static func choose(_ state: GameState, actorId: PlayerId, legalActions: [LegalAction], simulations: Int = 16, depth: Int = 10, seed: Int? = nil, timeBudget: Duration? = nil) -> ScoredAction? {
        if legalActions.isEmpty { return nil }
        var rand = Engine.SeededRandom(seed: seed ?? state.turnCount + state.history.count + 17)
        // Nearby seeds start out nearly alike, so skip the first few numbers.
        for _ in 0..<3 { _ = rand.next() }
        // Every move is judged on the same imagined deals, made before any move is tried.
        let worlds = (0..<simulations).map { _ in
            (state: sampleHiddenCards(state, viewer: actorId, rand: &rand), seed: 1 + Int(rand.next() * 2147483645))
        }
        var best: ScoredAction?
        let clock = ContinuousClock()
        let deadline = timeBudget.map { clock.now.advanced(by: $0) }
        var candidates = bestPlacements(state, actorId, withoutWastefulPass(state, actorId, allowedMoves(state, legalActions)))
        if deadline != nil {
            let byAction = Dictionary(candidates.map { ($0.action, $0) }, uniquingKeysWith: { first, _ in first })
            candidates = Heuristic.rank(state, actorId: actorId, legalActions: candidates).compactMap { byAction[$0.action] }
        }
        for legal in candidates {
            if let deadline, best != nil, clock.now >= deadline { break }
            var total = Heuristic.choose(state, actorId: actorId, legalActions: [legal])?.score ?? 0
            var ran = 0
            var rejected = false
            for world in worlds {
                if let deadline, best != nil || ran > 0, clock.now >= deadline { break }
                let first = Engine.applyAction(world.state, legal.action)
                if first.error != nil {
                    rejected = true
                    break
                }
                var playout = Engine.SeededRandom(seed: world.seed)
                total += simulate(first.state, root: actorId, depth: depth, rand: &playout)
                ran += 1
            }
            if rejected { continue }
            // A move cut short was judged on fewer deals than the others, so it can't be compared.
            if best != nil && ran < worlds.count { break }
            let average = total / Double(ran + 1)
            if best == nil || average > best!.score {
                best = ScoredAction(action: legal.action, label: legal.label, score: average, reason: "\(ran) rollout simulations estimated this as strongest expected value.")
            }
        }
        return drawingBeforeEmptyOpeningPass(
            best ?? Heuristic.choose(state, actorId: actorId, legalActions: legalActions),
            in: state, actorId: actorId, legalActions: legalActions
        )
    }

    /// Pass Go can uncover a stronger line than an untouched early pass on an empty Classic table.
    static func drawingBeforeEmptyOpeningPass(_ decision: ScoredAction?, in state: GameState, actorId: PlayerId, legalActions: [LegalAction]) -> ScoredAction? {
        guard let decision, decision.action.type == .pass_turn, state.resolvedVariant == .classic,
              state.turnCount <= 2, state.turn.phase == .action, state.turn.playsUsed == 0,
              state.pending == nil, state.drawPile.count >= 2,
              let seat = state.players.first(where: { $0.id == actorId }), seat.bank.isEmpty,
              Engine.propertyColors.allSatisfy({ seat.properties[$0].isEmpty }),
              legalActions.contains(where: { $0.action.type == .play_property }),
              let draw = legalActions.first(where: { option in
                  guard option.action.type == .play_action, let card = option.action.cardId else { return false }
                  return Catalog.lookup(card, .classic)?.actionKind == .pass_go
              }) else { return decision }
        return ScoredAction(action: draw.action, label: draw.label, score: decision.score,
                            reason: "Draw before giving up an untouched opening turn.")
    }
}

public struct CoachHint: Hashable, Sendable {
    public var title: String
    public var summary: String
    public var topActionLabel: String
    public var topAction: Action
    public var alternatives: [String]
}

public enum Coach {
    /// Mirrors `buildCoachHint` in `src/ai/explain.ts`.
    public static func hint(_ state: GameState, playerId: PlayerId, legalActions: [LegalAction], hard: Bool = false) -> CoachHint? {
        if legalActions.isEmpty { return nil }
        let ranked = Heuristic.rank(state, actorId: playerId, legalActions: legalActions)
        let selected = hard
            ? MonteCarlo.choose(state, actorId: playerId, legalActions: legalActions, simulations: 12, depth: 9, timeBudget: .seconds(2))
            : Heuristic.choose(state, actorId: playerId, legalActions: legalActions)
        guard let selected else { return nil }
        return CoachHint(
            title: hard ? "AI Coach (Hard Search)" : "AI Coach",
            summary: selected.reason,
            topActionLabel: selected.label,
            topAction: selected.action,
            alternatives: ranked.dropFirst().prefix(2).map { "\($0.label) (\(Int($0.score.rounded())))" }
        )
    }
}
