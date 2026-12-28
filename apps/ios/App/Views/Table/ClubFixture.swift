#if DEBUG && targetEnvironment(simulator)
import DealEngine
import DealStats
import Foundation

/// Only available in a simulator using an isolated test save directory.
enum ClubFixture {
    static let enabled = ProcessInfo.processInfo.arguments.contains("-clubTablePreview")
        && UserDefaults.standard.integer(forKey: "seed") == 11
        && (UserDefaults.standard.string(forKey: "storeDirectory")?.hasPrefix("uitest-") == true)

    // Isolated simulator reconstruction of a live turn. The two any-colour Wilds
    // fill the first rival's two slots without making a protected set.
    static var slySeats: Int? {
        let count = UserDefaults.standard.integer(forKey: "slyDealPlayers")
        return enabled && (4...5).contains(count) ? count : nil
    }

    private static func slyDeal(players: Int) -> (GameState, GameLog) {
        let names = ["You", "Sterling", "Brooklyn", "Ada", "Jordan"]
        let seats = names.prefix(players).enumerated().map { index, name in
            PlayerConfig(id: "p\(index + 1)", name: name, controller: index == 0 ? .human : .bot)
        }
        var game = Engine.createGame(GameConfig(players: seats, seed: 11))
        game.turnCount = 5
        game.turn = .actionWindow
        game.turn.playsUsed = 1
        game.currentPlayerIndex = 0
        var pool = game.players.flatMap(\.hand) + game.drawPile
        func take(_ id: String) -> String {
            pool.remove(at: pool.firstIndex(of: id)!)
        }
        func put(_ index: Int, _ color: PropertyColor, _ ids: [String]) {
            game.players[index].properties[color] = ids.map { PropertyCardPlacement(cardId: take($0), assignedColor: color) }
        }
        game.players[0].hand = ["pass_go#1", "money_1#1", "sly_deal#1", "money_2#1", "forced_deal#1"].map(take)
        game.players[0].bank = [take("money_4#1")]
        put(0, .orange, ["orange_1#1"])
        put(1, .dark_blue, ["wild_all#1", "wild_all#2"])
        put(2, .red, ["red_1#1"])
        put(3, .dark_blue, ["dark_blue_1#1"])
        put(3, .yellow, ["yellow_1#1"])
        game.players[3].bank = [take("money_5#1"), take("money_3#1")]
        if players == 5 { put(4, .green, ["green_1#1"]) }
        for index in 1..<players {
            // No counter cards: the bot allows the steal, so the test can verify its recipient.
            game.players[index].hand = (0..<(index == 3 ? 6 : 4)).map { _ in
                pool.remove(at: pool.firstIndex(where: { !$0.hasPrefix("just_say_no#") })!)
            }
        }
        game.drawPile = pool
        let targets = Engine.getLegalActions(game, "p1").filter { $0.action.cardId == "sly_deal#1" }
        precondition(targets.compactMap(\.action.targetPlayerId) == seats.dropFirst().map(\.id))
        return (game, GameLog(initial: game))
    }

    // Two-player response windows, reached through the engine's own moves.
    private static var counterCase: String? { UserDefaults.standard.string(forKey: "counterCase") }

    private static func counterWindow(_ name: String) -> (GameState, GameLog) {
        let parts = name.split(separator: "-").map(String.init)
        // "skip": nothing to answer with. "pick": the bot can't answer, so your choice is next. "hand": not played yet.
        let youAttack = ["attacker", "pick", "hand"].contains(parts.last)
        let seats = [PlayerConfig(id: "p1", name: "You", controller: .human), PlayerConfig(id: "p2", name: "House Bot", controller: .bot)]
        var game = Engine.createGame(GameConfig(players: seats, seed: 11))
        game.turnCount = 5
        game.turn = .actionWindow
        game.currentPlayerIndex = youAttack ? 0 : 1
        func put(_ index: Int, _ color: PropertyColor, _ ids: [String]) {
            game.players[index].properties[color] = ids.map { PropertyCardPlacement(cardId: $0, assignedColor: color) }
        }
        let card: String
        switch parts[0] {
        case "rent": card = "rent_red_yellow#1"
        case "forced": card = "forced_deal#1"
        case "breaker": card = "deal_breaker#1"
        case "anyrent": card = "rent_color#1"
        case "debt": card = "debt_collector#1"
        default: card = "sly_deal#1"
        }
        let attacker = youAttack ? 0 : 1, target = 1 - attacker
        put(attacker, parts[0] == "rent" ? .red : .utility, [parts[0] == "rent" ? "red_1#1" : "utility_1#1"])
        if parts[0] == "breaker" {
            put(target, .brown, ["brown_1#1", "brown_1#2"])
        } else {
            put(target, .pink, ["pink_1#1"])
            if parts[0] == "sly" { put(target, .light_blue, ["light_blue_1#1", "light_blue_1#2"]) }
        }
        game.players[attacker].hand = [card, "just_say_no#2"]
        game.players[target].hand = ["just_say_no#1", "money_1#1"]
        // "deep" spends one; without a second, a bot game would answer by itself and show no prompt.
        if parts.last == "deep" { game.players[target].hand.append("just_say_no#3") }
        if ["skip", "pick"].contains(parts.last) { game.players[target].hand = ["money_1#1"] }
        if parts[0] == "debt" {
            put(target, .brown, ["brown_1#1"])
            game.players[target].bank = ["money_4#1"]
        }
        if parts.last == "hand" {
            put(attacker, .red, ["red_1#1"])
            game.players[attacker].hand = [card]
            return (game, GameLog(initial: game))
        }
        func apply(_ action: Action) {
            let result = Engine.applyPresentedAction(game, action)
            precondition(result.error == nil, "Counter fixture: rejected move in \(name)")
            game = result.state
        }
        var play = Action(.play_action, playerId: "p\(attacker + 1)")
        play.cardId = card
        play.targetPlayerId = "p\(target + 1)"
        if parts[0] == "rent" { play.targetPlayerId = nil; play.color = .red }
        apply(play)
        func sayNo(_ seat: Int) {
            apply(Engine.getLegalActions(game, "p\(seat + 1)").first { $0.action.useJustSayNo == true }!.action)
        }
        // "attacker": the bot blocks your card. "deep": you block the bot, and it blocks back.
        if parts.last == "attacker" { sayNo(target) }
        if parts.last == "deep" { sayNo(target); sayNo(attacker) }
        return (game, GameLog(initial: game))
    }

    private static var spotlightCase: String? { UserDefaults.standard.string(forKey: "spotlightCase") }

    private static func spotlightScenario(_ name: String) -> (GameState, GameLog) {
        let seats = [
            PlayerConfig(id: "p1", name: "You", controller: .human),
            PlayerConfig(id: "p2", name: "Ada", controller: .bot),
        ]
        var game = Engine.createGame(GameConfig(players: seats, seed: 11))
        game.turnCount = 5
        game.turn = .actionWindow
        game.currentPlayerIndex = name == "human-discard" ? 0 : 1
        let pool = game.players.flatMap(\.hand) + game.drawPile
        game.players[1 - game.currentPlayerIndex].hand = ["money_3#1", "money_4#1", "orange_1#1"]
        if name.hasSuffix("-discard") {
            game.turn.endingTurn = true
            // The bot discards its cheapest card. Only Double Rent is worth $1.
            game.players[game.currentPlayerIndex].hand = [
                "money_2#1", "money_2#2", "money_2#3", "money_2#4", "money_2#5", "money_3#2", "money_3#3", "double_rent#1"
            ]
        } else {
            game.players[1].hand = ["pass_go#1"]
        }
        let held = Set(game.players.flatMap(\.hand))
        game.drawPile = pool.filter { !held.contains($0) }
        return (game, GameLog(initial: game))
    }

    // Five seats, a rival with eight set groups and a hand of eleven payable cards.
    private static var chooserCase: String? { UserDefaults.standard.string(forKey: "chooserCase") }

    /// The room a smaller iPhone gives the table, so its layout can be checked on a larger one.
    static var phoneContent: CGSize? {
        let parts = (UserDefaults.standard.string(forKey: "phoneContent") ?? "").split(separator: "x").compactMap { Int($0) }
        return enabled && parts.count == 2 ? CGSize(width: parts[0], height: parts[1]) : nil
    }

    private static func chooser(_ name: String) -> (GameState, GameLog) {
        let names = ["You", "Sterling", "Brooklyn", "Ada", "Jordan"]
        let seats = names.enumerated().map { index, name in
            PlayerConfig(id: "p\(index + 1)", name: name, controller: index == 0 ? .human : .bot)
        }
        var game = Engine.createGame(GameConfig(players: seats, seed: 11))
        game.turnCount = 5
        game.turn = .actionWindow
        var pool = game.players.flatMap(\.hand) + game.drawPile
        func take(_ id: String) -> String { pool.remove(at: pool.firstIndex(of: id)!) }
        func put(_ index: Int, _ color: PropertyColor, _ ids: [String]) {
            game.players[index].properties[color] = ids.map { PropertyCardPlacement(cardId: take($0), assignedColor: color) }
        }
        let attacker = name == "payment" ? 1 : 0
        let card = take(name == "payment" ? "debt_collector#1" : name == "forced" ? "forced_deal#1" : "sly_deal#1")
        put(0, .railroad, ["railroad_1#4"])
        put(0, .brown, ["brown_1#2"])
        put(0, .pink, ["pink_1#2"])
        put(0, .red, ["red_1#2"])
        put(0, .utility, ["utility_1#1"])
        game.players[0].bank = ["money_1#1", "money_1#2", "money_1#3", "money_2#1", "money_2#2", "money_3#1"].map(take)
        for (color, id) in [(PropertyColor.brown, "brown_1#1"), (.light_blue, "light_blue_1#1"), (.pink, "pink_1#1"), (.orange, "orange_1#1"),
                            (.red, "red_1#1"), (.yellow, "yellow_1#1"), (.green, "green_1#1")] {
            put(1, color, [id])
        }
        put(1, .railroad, ["railroad_1#1", "railroad_1#2", "railroad_1#3"])
        // Just Say No stays out of every hand, so the action goes straight to the choice.
        for index in 0..<seats.count {
            game.players[index].hand = (0..<3).map { _ in pool.remove(at: pool.firstIndex(where: { !$0.hasPrefix("just_say_no#") })!) }
        }
        game.players[attacker].hand.append(card)
        game.currentPlayerIndex = attacker
        game.drawPile = pool
        func apply(_ action: Action) {
            let result = Engine.applyPresentedAction(game, action)
            precondition(result.error == nil, "Chooser fixture: rejected move in \(name)")
            game = result.state
        }
        var play = Action(.play_action, playerId: "p\(attacker + 1)")
        play.cardId = card
        play.targetPlayerId = attacker == 0 ? "p2" : "p1"
        apply(play)
        var accept = Action(.counter_response, playerId: play.targetPlayerId!)
        accept.useJustSayNo = false
        apply(accept)
        return (game, GameLog(initial: game))
    }

    static func replay() -> (GameState, GameLog) {
        if let name = chooserCase { return chooser(name) }

        if let name = TableLaneFixture.name { return TableLaneFixture.make(name) }
        if let name = spotlightCase { return spotlightScenario(name) }
        if let name = counterCase { return counterWindow(name) }
        if let seats = slySeats { return slyDeal(players: seats) }
        // Five-seat Classic. Replay legal picks from the web seed-11 trace, not a manufactured board.
        let names = ["You", "Riley", "Morgan", "Avery", "Jordan"]
        let seats = names.enumerated().map { index, name in
            PlayerConfig(id: "p\(index + 1)", name: name, controller: index == 0 ? .human : .bot)
        }
        var table = Engine.createGame(GameConfig(players: seats, seed: 11))
        var replay = GameLog(initial: table)
        let picks = [0, 1, 1, 7, 0, 0, 4, 6, 0, 0, 3, 9, 0, 6, 2, 8, 0, 2, 2, 6, 0, 7, 0, 11, 0, 5, 5, 7, 0, 3, 2, 19, 0, 9, 3, 10, 0, 3, 3, 6, 0, 14, 11, 13, 0, 19, 1, 22, 0, 18, 18, 19, 0, 10, 9, 10, 0, 8, 0, 8, 0, 11, 11, 13, 0, 2, 1, 26, 0, 19, 18, 28, 0, 11, 9, 11, 0, 6, 2, 12, 0, 12, 0, 13, 0, 18, 0, 27, 0, 18, 7, 29, 0, 2, 8, 11, 0, 12, 10, 13, 0, 11, 4, 17, 0, 8, 0, 24, 0, 19, 19, 29, 0, 9, 9, 11, 0, 1, 1, 21, 0, 17, 4, 13, 0, 14, 12, 23, 0, 2, 2, 24, 0, 9, 9, 11, 0, 18, 13, 24, 0]
        for (step, pick) in picks.enumerated() {
            let player = table.players[table.currentPlayerIndex].id
            let legal = Engine.getLegalActions(table, player)
            precondition(legal.indices.contains(pick), "Club fixture: illegal pick at \(step)")
            let action = legal[pick].action
            let next = Engine.applyPresentedAction(table, action)
            precondition(next.error == nil, "Club fixture: rejected move at \(step)")
            replay.actions.append(action)
            table = next.state
        }
        precondition(table.turnCount == 36 && table.currentPlayerIndex == 0 && table.pending == nil)
        precondition(table.drawPile.count == 9 && table.players.allSatisfy { Engine.countCompleteSets($0, .classic) == 1 })
        precondition(table.players[0].hand == ["its_my_birthday#1", "pass_go#6", "house#2", "rent_color#1", "double_rent#1", "yellow_1#3", "rent_red_yellow#1"])
        return (table, replay)
    }
}
#endif
