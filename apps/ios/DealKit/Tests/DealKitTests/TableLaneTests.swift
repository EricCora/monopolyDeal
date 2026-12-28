import CoreGraphics
import Testing
import DealStats

@Suite struct TableLaneTests {
    @Test func sixOrMoreColorsUseTwoRowsWhereTheyFit() {
        // The own-sets area of an 874x402 pt iPhone: about 300 pt wide and 110 pt tall.
        for count in 6...10 {
            let layout = OwnSetsLayout(lanes: count, width: 346, height: 110)
            #expect(layout.rows == 2)
            #expect(layout.columns == (count + 1) / 2)
            #expect(layout.tileWidth >= 56)
        }
        #expect(OwnSetsLayout(lanes: 5, width: 346, height: 110).rows == 1)
        // A room bar or a shorter phone leaves one scrolling row, never narrower tiles.
        #expect(OwnSetsLayout(lanes: 10, width: 300, height: 64).rows == 1)
        #expect(OwnSetsLayout(lanes: 10, width: 300, height: 64).tileWidth == 56)
        #expect(OwnSetsLayout(lanes: 2, width: 300, height: 64).tileWidth == 80)
    }

    @Test func turnWordingFollowsPlaysAndDiscards() {
        #expect(TurnCopy.dockHeadline(playsLeft: 0, toDiscard: 0, endingTurn: false) == "No plays left")
        #expect(TurnCopy.dockHeadline(playsLeft: 1, toDiscard: 0, endingTurn: false) == nil)
        #expect(TurnCopy.dockHeadline(playsLeft: 0, toDiscard: 2, endingTurn: false) == "Discard 2")
        #expect(TurnCopy.dockHeadline(playsLeft: 2, toDiscard: 1, endingTurn: true) == "Discard 1 more")
        #expect(TurnCopy.discardStatus(toDiscard: 2, endingTurn: true, compact: true) == "Discard 2 to end turn")
        #expect(TurnCopy.discardStatus(toDiscard: 2, endingTurn: false, compact: true) == "Discard 2, then End Turn")
        #expect(TurnCopy.discardStatus(toDiscard: 1, endingTurn: true, compact: false) == "Discard 1 card to end your turn.")
        #expect(TurnCopy.discardStatus(toDiscard: 2, endingTurn: false, compact: false) == "Discard 2 cards, then end your turn.")
    }
}
