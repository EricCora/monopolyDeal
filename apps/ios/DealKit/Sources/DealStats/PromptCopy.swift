import DealEngine

public struct CounterCopy: Equatable, Sendable {
    public var heading: String
    public var detail: String

    public init(heading: String, detail: String) {
        self.heading = heading
        self.detail = detail
    }
}

/// What a response window says. Mirrors `src/ui/table/promptCopy.ts`. A target is chosen
/// after the response, so a card or set is named only when a single pick is possible.
public enum PromptCopy {
    private typealias Held = (color: PropertyColor, cardId: String)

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

    /// "Pink, Red ×2": counted by color, so a long list never has to drop anything.
    private static func byColor(_ colors: [PropertyColor]) -> [String] {
        PropertyColor.allCases.compactMap { color in
            let count = colors.filter { $0 == color }.count
            return count == 0 ? nil : "\(color.label)\(count > 1 ? " ×\(count)" : "")"
        }
    }

    private static func oneCard(_ held: Held, _ variant: GameVariant) -> String {
        "\(held.color.label) \(Catalog.card(held.cardId, variant).kind == .wild ? "Wild" : "property")"
    }

    private static func takesOne(_ held: [Held], _ variant: GameVariant) -> String {
        if held.isEmpty { return "You have nothing they can take." }
        if held.count == 1 { return "Takes your \(oneCard(held[0], variant))." }
        return "Takes one of your properties: \(joined(byColor(held.map(\.color))))."
    }

    private static func movable(_ player: PlayerState, _ variant: GameVariant) -> [Held] {
        Engine.movablePropertyCards(player, variant).map { ($0.color, $0.cardId) }
    }

    private static func tableProperties(_ player: PlayerState, _ variant: GameVariant) -> [Held] {
        PropertyColor.allCases.flatMap { color in
            player.properties[color].compactMap { entry -> Held? in
                let kind = Catalog.card(entry.cardId, variant).kind
                return kind == .property || kind == .wild ? (color, entry.cardId) : nil
            }
        }
    }

    private static func blocked(_ game: GameState, _ request: CounterRequest) -> String {
        switch request.effect {
        case .payment(let payment): "You won't collect $\(payment.amount)."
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
            return "\(payment.reason): pay $\(payment.amount) unless you stop it.".replacingOccurrences(of: "_", with: " ")
        case .slyDeal:
            return takesOne(movable(target, variant), variant)
        case .forcedDeal:
            let mine = movable(target, variant), theirs = movable(source, variant)
            if mine.isEmpty || theirs.isEmpty { return "Nothing can be swapped." }
            let give = mine.count == 1 ? "your \(mine[0].color.label)" : "one of yours (\(joined(byColor(mine.map(\.color)))))"
            let get = theirs.count == 1 ? "their \(theirs[0].color.label)" : "one of theirs (\(joined(byColor(theirs.map(\.color)))))"
            return "Swaps \(give) for \(get)."
        case .dealBreaker:
            let complete = PropertyColor.allCases.flatMap { color in
                Engine.propertySets(target, color, variant)
                    .filter { Engine.isCompletePropertySet($0.entries, color, variant) }
                    .map { _ in color }
            }
            if complete.count == 1 { return "Takes your complete \(complete[0].label) set." }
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
            return "Takes all of these: \(joined(byColor(matches.map(\.color)), "and"))."
        case "repossession":
            return "You keep one property; the rest go to other players."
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
