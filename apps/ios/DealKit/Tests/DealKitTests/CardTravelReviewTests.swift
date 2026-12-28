import DealEngine
import DealStats
import Testing

/// Travel drawn from the real engine: what may be shown, and where it lands.
@Suite struct CardTravelReviewTests {
    private func game(_ variant: GameVariant = .classic, seed: Int = 3) -> GameState {
        Engine.createGame(GameConfig(players: [
            PlayerConfig(id: "p1", name: "You", controller: .human),
            PlayerConfig(id: "p2", name: "Ada", controller: .bot),
            PlayerConfig(id: "p3", name: "Riley", controller: .bot),
        ], seed: seed, variant: variant))
    }

    @Test func aBotsDrawThroughAReshuffleShowsNoFace() {
        var before = game()
        before.currentPlayerIndex = 1
        before.discardPile = before.drawPile
        before.drawPile = []
        let result = Engine.applyAction(before, Action(.draw_cards, playerId: "p2"))
        #expect(result.error == nil)
        let drawn = Set(result.state.players[1].hand).subtracting(before.players[1].hand)
        #expect(!drawn.isEmpty)
        let shown = CardTravelPlan.moves(before: before, after: result.state, viewer: "p1").map(\.cardId)
        #expect(drawn.isDisjoint(with: shown))
    }

    @Test(arguments: [GameVariant.classic, .no_mercy])
    func nothingFliesIntoARivalsHand(_ variant: GameVariant) {
        var wanted: Set<String> = ["pass_go", "reshuffle"]
        if variant == .no_mercy { wanted.formUnion(["tough_luck", "unfair_trade", "repay_debt", "resolve_debt_card"]) }
        var seen = Set<String>()
        var leaks: [String] = []
        var seed = 1
        while seed < 300 && !wanted.isSubset(of: seen) {
            var random = FuzzRandom(seed: seed)
            var state = game(variant, seed: seed)
            for _ in 0..<1500 where !Engine.isGameOver(state).done {
                let options = state.players.flatMap { Engine.getLegalActions(state, $0.id) }
                if options.isEmpty { break }
                let preferred = options.filter { $0.action.type != .pass_turn && $0.action.type != .move_wild }
                let pool = !preferred.isEmpty && random.next() < 0.9 ? preferred : options
                let action = pool[Int(random.next() * Double(pool.count))].action
                let next = Engine.applyAction(state, action).state
                for key in wanted where action.cardId?.hasPrefix(key) == true || "\(action.type)" == key { seen.insert(key) }
                if next.drawPile.count > state.drawPile.count + 2 { seen.insert("reshuffle") }
                for viewer in ["p1", "p2", "p3"] {
                    for move in CardTravelPlan.moves(before: state, after: next, viewer: viewer) {
                        if case .hand(let owner) = move.to, owner != viewer, leaks.count < 5 {
                            leaks.append("seed \(seed) \(action.type): \(move.cardId) from \(move.from) into \(owner), seen by \(viewer)")
                        }
                    }
                }
                state = next
            }
            seed += 1
        }
        #expect(wanted.subtracting(seen).isEmpty)
        #expect(leaks.isEmpty, "\(leaks)")
    }

    @Test func twoSetsOfOneColorHaveTheirOwnLandingSpots() {
        var state = game()
        state.players[0].properties[.brown] = ["brown_1#1", "brown_1#2", "wild_brown_light_blue#1"]
            .map { PropertyCardPlacement(cardId: $0, assignedColor: .brown) }
        let spots = ["brown_1#1", "wild_brown_light_blue#1"].map {
            CardTravelPlan.spot(.set("p1", .brown), cardId: $0, in: state, viewer: "p1")
        }
        #expect(spots[0] != spots[1], "\(spots)")
        let lanes = Engine.propertySets(state.players[0], .brown, .classic).map { "set:p1:brown-\($0.setId)" }
        #expect(lanes.count == 2 && spots == lanes, "\(spots) \(lanes)")
    }
}
