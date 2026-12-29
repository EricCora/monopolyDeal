import DealEngine

public struct CounterCopy: Equatable, Sendable {
    public var heading: String
    public var detail: String

    public init(heading: String, detail: String) {
        self.heading = heading
        self.detail = detail
    }
}

public struct ActionPreview: Equatable, Sendable {
    public var previewText: String
    public var hideRiskBadge: Bool

    public init(previewText: String, hideRiskBadge: Bool) {
        self.previewText = previewText
        self.hideRiskBadge = hideRiskBadge
    }
}

/// What a response window says. Mirrors `src/ui/table/promptCopy.ts`. A target is chosen
/// after the response, so a card or set is named only when a single pick is possible.
public enum PromptCopy {
    private typealias Held = (color: PropertyColor, cardId: String, shack: Bool)

    public static func counter(_ request: CounterRequest, game: GameState, viewerId: PlayerId) -> CounterCopy {
        let variant = game.resolvedVariant
        let card = Catalog.card(request.actionCardId, variant).name
        if !request.chain.isEmpty, viewerId == request.sourcePlayerId {
            let holds = Engine.player(game, viewerId)?.hand.contains { Catalog.card($0, variant).actionKind == .just_say_no } == true
            return CounterCopy(
                heading: "\(name(game, request.targetPlayerId)) blocked your \(card)",
                detail: "\(blocked(game, request)) \(holds ? "Answer with Just Say No, or let it stand." : "Let it stand.")"
            )
        }
        let source = name(game, request.sourcePlayerId)
        return CounterCopy(
            heading: request.chain.isEmpty ? "\(source) played \(card)" : "\(source) countered your Just Say No",
            detail: stake(game, request)
        )
    }

    /// What a steal cost the viewer, once the pick is made. Nil for every other event.
    public static func lossLine(_ game: GameState, event: GameEvent, viewerId: PlayerId?) -> String? {
        guard let details = event.details, details.kind == "property_steal", details.targetPlayerId == viewerId,
              let cards = details.cardIds, !cards.isEmpty else { return nil }
        let variant = game.resolvedVariant
        let source = name(game, details.sourcePlayerId)
        func spoken(_ id: String) -> String {
            let card = Catalog.card(id, variant)
            if card.kind == .property, let color = card.color { return "\(color.label) property" }
            return card.name
        }
        if details.mode == "forced_deal", cards.count > 1 {
            return "\(source) took your \(spoken(cards[1])) and gave you their \(spoken(cards[0]))."
        }
        if details.mode == "sly_deal" { return "\(source) took your \(spoken(cards[0]))." }
        let owner = game.players.first { $0.id == details.sourcePlayerId }
        let color = PropertyColor.allCases.first { color in
            owner?.properties[color].contains { cards.contains($0.cardId) } == true
        }
        return "\(source) took your complete \(color.map { "\($0.label) " } ?? "")set."
    }

    private static func name(_ game: GameState, _ id: PlayerId?) -> String {
        game.players.first { $0.id == id }?.name ?? "Player"
    }

    private static func joined(_ items: [String], _ last: String = "or") -> String {
        guard items.count > 1 else { return items.joined() }
        return "\(items.dropLast().joined(separator: ", ")) \(last) \(items[items.count - 1])"
    }

    /// "Pink, Red ×2": counted by color, so a long list never has to drop anything. A Shack rides along.
    private static func byColor(_ held: [Held]) -> [String] {
        PropertyColor.allCases.compactMap { color in
            let group = held.filter { $0.color == color }
            if group.isEmpty { return nil }
            let shacks = group.filter(\.shack).count
            let count = group.count > 1 ? " ×\(group.count)" : ""
            let rider = shacks == 0 ? "" : group.count == 1 ? " with its Shack" : " (\(shacks) with \(shacks == 1 ? "a Shack" : "Shacks"))"
            return "\(color.label)\(count)\(rider)"
        }
    }

    private static func oneCard(_ held: Held, _ variant: GameVariant) -> String {
        "\(held.color.label) \(Catalog.card(held.cardId, variant).kind == .wild ? "Wild" : "property")\(held.shack ? " and its Shack" : "")"
    }

    private static func takesOne(_ held: [Held], _ variant: GameVariant) -> String {
        if held.isEmpty { return "You have nothing they can take." }
        if held.count == 1 { return "Takes your \(oneCard(held[0], variant))." }
        return "Takes one of your properties: \(joined(byColor(held)))."
    }

    private static func movable(_ player: PlayerState, _ variant: GameVariant) -> [Held] {
        Engine.movablePropertyCards(player, variant).map { ($0.color, $0.cardId, false) }
    }

    private static func tableProperties(_ player: PlayerState, _ variant: GameVariant) -> [Held] {
        PropertyColor.allCases.flatMap { color in
            player.properties[color].compactMap { entry -> Held? in
                let kind = Catalog.card(entry.cardId, variant).kind
                guard kind == .property || kind == .wild else { return nil }
                let shack = player.properties[color].contains { $0.attachedToCardId == entry.cardId && $0.setId == entry.setId }
                return (color, entry.cardId, shack)
            }
        }
    }

    /// What a payment can really cost: cards on the table, plus a No Mercy debt chip for the rest.
    private static func paymentSplit(_ game: GameState, _ payment: PaymentRequest, _ payer: PlayerState) -> (paid: Int, debt: Int) {
        let variant = game.resolvedVariant
        let paid = min(payment.amount, Engine.totalPayableValue(payer, variant))
        let chipFree = (payer.debtChipsRemaining ?? 3) > 0 && (payer.debts ?? []).count < 3
        return (paid, variant == .no_mercy && chipFree ? payment.amount - paid : 0)
    }

    private static func paymentStake(_ game: GameState, _ payment: PaymentRequest, payer: PlayerState) -> String {
        let (paid, debt) = paymentSplit(game, payment, payer)
        let reason = payment.reason.replacingOccurrences(of: "_", with: " ")
        if paid == payment.amount { return "\(reason): pay $\(paid) unless you stop it." }
        if debt > 0 {
            return paid == 0 ? "\(reason): owe $\(debt) as a debt, unless you stop it."
                : "\(reason): pay $\(paid), all you have, and owe $\(debt) as a debt, unless you stop it."
        }
        if paid > 0 { return "\(reason): pay $\(paid), all you have of the $\(payment.amount), unless you stop it." }
        let cards = payableCards(game, payer)
        return cards == 0 ? "\(reason): you have nothing to pay the $\(payment.amount) with."
            : "\(reason): your $0 \(cards == 1 ? "card still goes" : "cards still go") toward the $\(payment.amount), unless you stop it."
    }

    /// A status line short enough never to truncate. The engine's prompt stays as it is, for replays and rooms.
    public static func selectionHeadline(_ pending: PendingInteraction?) -> String? {
        switch pending {
        case .slyDeal: "Steal a property"
        case .forcedDeal: "Swap properties"
        case .dealBreaker: "Steal a set"
        case .rent: "Choose who pays"
        case .debtCard: "Use the debt card"
        case .noMercy(let request):
            switch request.step {
            case "heist_pick": "Take a Bank card"
            case "market_crash_pick": "Take a property"
            case "tough_luck_choice": "Pick a card type"
            default: request.step?.hasSuffix("_distribute") == true ? "Choose who gets it" : "Resolve the card"
            }
        case .counter, .payment, nil: nil
        }
    }

    /// Only a rent target is picked before anything else can happen, so only that play can be taken back.
    public static func canCancelPick(_ pending: PendingInteraction?, canUndo: Bool) -> Bool {
        guard case .rent = pending else { return false }
        return canUndo
    }

    /// Concrete preview text for targeted actions, suppressing the "Big play" badge when
    /// a Debt Collector can collect nothing ($0 and no No Mercy debt chip).
    public static func actionPreview(_ legal: LegalAction, game: GameState) -> ActionPreview? {
        let action = legal.action
        guard action.type == .play_action,
              let cardId = action.cardId,
              let targetId = action.targetPlayerId,
              let target = Engine.player(game, targetId) else { return nil }
        let variant = game.resolvedVariant
        let kind = Catalog.card(cardId, variant).actionKind
        switch kind {
        case .debt_collector, .yoink:
            let demand = kind == .yoink ? 10 : 5
            let payable = Engine.totalPayableValue(target, variant)
            let paid = min(demand, payable)
            let chipFree = (target.debtChipsRemaining ?? 3) > 0 && (target.debts ?? []).count < 3
            let debt = variant == .no_mercy && chipFree ? demand - paid : 0
            let cards = payableCards(game, target)
            if paid >= demand {
                return ActionPreview(previewText: "Collects $\(demand) from \(target.name).", hideRiskBadge: false)
            }
            if debt > 0 {
                return ActionPreview(
                    previewText: paid == 0
                        ? "Gives \(target.name) a $\(debt) debt chip."
                        : "Collects $\(paid) and gives a $\(debt) debt chip.",
                    hideRiskBadge: false
                )
            }
            if paid > 0 {
                return ActionPreview(
                    previewText: "Collects up to $\(paid) of $\(demand) (all they have).",
                    hideRiskBadge: false
                )
            }
            if cards > 0 {
                return ActionPreview(
                    previewText: "Collects their $0 \(cards == 1 ? "card" : "cards") (worth $0).",
                    hideRiskBadge: true
                )
            }
            return ActionPreview(previewText: "They have nothing to pay with ($0).", hideRiskBadge: true)
        case .sly_deal:
            let movable = Engine.movablePropertyCards(target, variant).map { ($0.color, $0.cardId, false) as Held }
            if movable.count == 1 {
                return ActionPreview(previewText: "Steals \(target.name)'s \(oneCard(movable[0], variant)).", hideRiskBadge: false)
            }
            return ActionPreview(previewText: "Steals 1 of \(target.name)'s \(movable.count) eligible properties.", hideRiskBadge: false)
        case .deal_breaker:
            let complete = PropertyColor.allCases.flatMap { color -> [Held] in
                Engine.propertySets(target, color, variant)
                    .filter { Engine.isCompletePropertySet($0.entries, color, variant) }
                    .map { (color, $0.entries.first?.cardId ?? "", false) as Held }
            }
            if complete.count == 1 {
                return ActionPreview(previewText: "Steals \(target.name)'s complete \(complete[0].color.label) set.", hideRiskBadge: false)
            }
            return ActionPreview(previewText: "Steals 1 of \(target.name)'s complete sets (\(joined(byColor(complete)))).", hideRiskBadge: false)
        case .forced_deal:
            let theirs = movable(target, variant)
            if theirs.isEmpty { return nil }
            return ActionPreview(previewText: "Swaps 1 of yours for \(target.name)'s \(joined(byColor(theirs))).", hideRiskBadge: false)
        default:
            return nil
        }
    }

    /// Public-only pass-the-device detail line. Never reads any player's private hand.
    public static func handoffDetail(_ game: GameState, prompt: TurnPrompt) -> String {
        let turn = game.turnCount
        let variant = game.resolvedVariant
        switch prompt.kind {
        case .draw:
            return "Turn \(turn): draw to start your turn."
        case .main:
            let remaining = max(0, Engine.ruleset(game).maxPlaysPerTurn - game.turn.playsUsed)
            if remaining <= 0 { return "Turn \(turn): no plays left. End your turn." }
            return "Turn \(turn): \(remaining) \(remaining == 1 ? "play" : "plays") left."
        case .payment:
            if case .payment(let request)? = game.pending {
                let reason = request.reason.replacingOccurrences(of: "_", with: " ")
                return "Turn \(turn): owe $\(request.amount) for \(reason)."
            }
            return "Turn \(turn): a payment is due."
        case .response:
            if case .counter(let request)? = game.pending {
                let card = Catalog.card(request.actionCardId, variant).name
                if !request.chain.isEmpty, prompt.playerId == request.sourcePlayerId {
                    return "Turn \(turn): \(name(game, request.targetPlayerId)) blocked your \(card)."
                }
                return "Turn \(turn): \(name(game, request.sourcePlayerId)) played \(card)."
            }
            return "Turn \(turn): respond to an action."
        case .selection:
            if let headline = selectionHeadline(game.pending) {
                return "Turn \(turn): \(headline)."
            }
            return "Turn \(turn): a choice is waiting."
        case .discard:
            let limit = Engine.ruleset(game).maxHandAtEndTurn
            let count = Engine.player(game, prompt.playerId)?.hand.count ?? 0
            let over = max(0, count - limit)
            if over > 0 {
                return "Turn \(turn): discard \(over) \(over == 1 ? "card" : "cards") to end your turn."
            }
            return "Turn \(turn): discard to end the turn."
        case .debt:
            return "Turn \(turn): repay a debt."
        }
    }

    /// Cards that must go over even when together they are worth nothing, such as a Classic rainbow Wild.
    private static func payableCards(_ game: GameState, _ payer: PlayerState) -> Int {
        let variant = game.resolvedVariant
        return (payer.bank + Engine.propertyColors.flatMap { payer.properties[$0].map(\.cardId) })
            .filter { !(variant == .no_mercy && Catalog.isEveryColorWild($0, variant)) }.count
    }

    private static func blockedPayment(_ game: GameState, _ payment: PaymentRequest, payerId: PlayerId) -> String {
        guard let payer = Engine.player(game, payerId) else { return "You won't collect $\(payment.amount)." }
        let (paid, debt) = paymentSplit(game, payment, payer)
        // With more than two seats others may still pay, or already have.
        let from = game.players.count > 2 ? " from \(payer.name)" : ""
        if paid == 0 && debt > 0 { return "You won't collect a $\(debt) debt\(from)." }
        let cards = payableCards(game, payer)
        if paid == 0 { return cards == 0 ? "\(payer.name) had nothing to pay with." : "You won't get \(payer.name)'s $0 \(cards == 1 ? "card" : "cards")." }
        return debt > 0 ? "You won't collect $\(paid) now or a $\(debt) debt\(from)." : "You won't collect $\(paid)\(from)."
    }

    private static func blocked(_ game: GameState, _ request: CounterRequest) -> String {
        switch request.effect {
        case .payment(let payment): blockedPayment(game, payment, payerId: request.targetPlayerId)
        case .slyDeal: "You won't take a property."
        case .forcedDeal: "Nothing gets swapped."
        case .dealBreaker: "You won't take a set."
        default: "It won't affect \(name(game, request.targetPlayerId))."
        }
    }

    /// What the target stands to lose.
    private static func stake(_ game: GameState, _ request: CounterRequest) -> String {
        let variant = game.resolvedVariant
        guard let source = Engine.player(game, request.sourcePlayerId),
              let target = Engine.player(game, request.targetPlayerId) else { return "" }
        switch request.effect {
        case .payment(let payment):
            return paymentStake(game, payment, payer: target)
        case .slyDeal:
            return takesOne(movable(target, variant), variant)
        case .forcedDeal:
            let mine = movable(target, variant), theirs = movable(source, variant)
            if mine.isEmpty || theirs.isEmpty { return "Nothing can be swapped." }
            let give = mine.count == 1 ? "your \(mine[0].color.label)" : "one of yours (\(joined(byColor(mine))))"
            let get = theirs.count == 1 ? "their \(theirs[0].color.label)" : "one of theirs (\(joined(byColor(theirs))))"
            return "Swaps \(give) for \(get)."
        case .dealBreaker:
            let complete = PropertyColor.allCases.flatMap { color -> [Held] in
                Engine.propertySets(target, color, variant)
                    .filter { Engine.isCompletePropertySet($0.entries, color, variant) }
                    .map { (color, $0.entries.first?.cardId ?? "", false) as Held }
            }
            if complete.count == 1 { return "Takes your complete \(complete[0].color.label) set." }
            return "Takes one complete set: \(joined(byColor(complete)))."
        case .noMercy(let effect):
            return noMercyStake(request, effect: effect.effect, color: effect.color, source: source, target: target, variant: variant)
        case .rent:
            return "They'll choose who pays rent."
        }
    }

    private static func noMercyStake(_ request: CounterRequest, effect: String, color: PropertyColor?, source: PlayerState, target: PlayerState, variant: GameVariant) -> String {
        func worth(_ ids: [String]) -> Int { ids.reduce(0) { $0 + Engine.cardMoneyValue($1, variant) } }
        switch effect {
        case "heist":
            return target.bank.count == 1 ? "Takes your $\(worth(target.bank)) card." : "Takes one of your Bank cards."
        case "market_crash":
            return takesOne(tableProperties(target, variant), variant)
        case "super_sly_deal":
            let matches = tableProperties(target, variant).filter { held in
                let card = Catalog.card(held.cardId, variant)
                return color.map { card.color == $0 || card.colors.contains($0) } == true
            }
            if matches.count == 1 { return "Takes your \(oneCard(matches[0], variant))." }
            return "Takes all of these: \(joined(byColor(matches), "and"))."
        case "repossession":
            let held = tableProperties(target, variant).count
            if held == 0 { return "Nothing is taken: you have no properties." }
            return held == 1 ? "Nothing is taken: you keep your only property." : "You keep one property; the rest go to other players."
        case "tax_collector":
            return target.bank.count > 1 ? "You keep one Bank card; the rest go to other players." : "You have only one Bank card or none, so you keep it."
        case "tough_luck":
            return "Takes one card type from your hand."
        case "forced_debt":
            return "Gives you a debt chip."
        case "unfair_trade":
            return source.bank.isEmpty ? "They have no Bank, so nothing changes." : "Swaps your $\(worth(target.bank)) Bank for their $\(worth(source.bank)) Bank."
        default:
            return "\(Catalog.card(request.actionCardId, variant).name) will affect you."
        }
    }
}
