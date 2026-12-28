import DealEngine
import DealStats
import Testing

@Suite struct CardTravelPlanTests {
    private func table() -> GameState {
        var game = Engine.createGame(GameConfig(players: [
            PlayerConfig(id: "p1", name: "You", controller: .human),
            PlayerConfig(id: "p2", name: "Ada", controller: .bot),
        ], seed: 3))
        game.players[0].hand = ["money_1#1", "brown_1#1"]
        game.players[1].bank = ["money_2#1", "money_2#2", "money_1#2"]
        game.drawPile = ["money_3#1", "money_3#2"]
        game.discardPile = []
        game.updatedAt = 100
        return game
    }

    private func next(_ game: GameState, _ change: (inout GameState) -> Void) -> GameState {
        var copy = game
        change(&copy)
        copy.updatedAt += 1
        return copy
    }

    @Test func aPlayTravelsFromTheHandAndAnUndoBringsItBack() {
        let before = table()
        let after = next(before) {
            $0.players[0].hand = ["brown_1#1"]
            $0.players[0].bank = ["money_1#1"]
        }
        let play = CardTravelPlan.moves(before: before, after: after, viewer: "p1")
        #expect(play == [CardMove(cardId: "money_1#1", from: .hand("p1"), to: .bank("p1"))])
        let undone = CardTravelPlan.moves(before: after, after: before, viewer: "p1")
        #expect(undone == [CardMove(cardId: "money_1#1", from: .bank("p1"), to: .hand("p1"))])
    }

    @Test func paymentCardsLeaveEightyMillisecondsApart() {
        let before = table()
        let after = next(before) {
            $0.players[0].bank = $0.players[1].bank
            $0.players[1].bank = []
        }
        let moves = CardTravelPlan.moves(before: before, after: after, viewer: "p1")
        #expect(moves.map(\.delay) == [0, 0.08, 0.16])
        #expect(moves.allSatisfy { $0.from == .bank("p2") && $0.to == .bank("p1") })
    }

    @Test func drawsReshufflesAndAnUnchangedStateStayPut() {
        let before = table()
        #expect(CardTravelPlan.moves(before: before, after: before, viewer: "p1").isEmpty)
        let drawn = next(before) {
            $0.players[0].hand += [$0.drawPile.removeFirst()]
        }
        #expect(CardTravelPlan.moves(before: before, after: drawn, viewer: "p1").isEmpty)
        var newGame = drawn
        newGame.createdAt += 1
        #expect(CardTravelPlan.moves(before: before, after: newGame, viewer: "p1").isEmpty)
    }

    @Test func aCardNobodyCouldSeeComesFromItsOwnersHand() {
        var before = table()
        before.players[1].hand = []
        let after = next(before) { $0.players[1].bank.append("money_5#1") }
        #expect(CardTravelPlan.moves(before: before, after: after, viewer: "p1")
            == [CardMove(cardId: "money_5#1", from: .hand("p2"), to: .bank("p2"))])
    }
}
