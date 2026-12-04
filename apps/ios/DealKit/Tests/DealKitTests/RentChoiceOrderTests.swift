import XCTest
@testable import DealEngine

/// Mirrors `src/test/rent-and-log.test.ts`.
final class RentChoiceOrderTests: XCTestCase {
    func testListsRentsMostFirstAndKeepsOtherOptionsInPlace() {
        // Bank, then rents of $1, $3, $1, $4.
        let slots = RentChoiceOrder.arrange([nil, 1, 3, 1, 4])
        XCTAssertEqual(slots.map(\.index), [0, 4, 2, 1, 3])
        XCTAssertEqual(slots.map(\.rent), [nil, 4, 3, 1, 1])
    }

    func testKeepsTheBigPlayBadgeOnlyOnTheTopEarner() {
        // The reported chooser: Dark Blue $11, Yellow $4, Green $4.
        let slots = RentChoiceOrder.arrange([nil, 4, 11, 4])
        XCTAssertEqual(slots.map(\.hidesRiskBadge), [false, false, true, true])
    }

    func testKeepsTheBadgeOnEveryRentTiedForTheMost() {
        let slots = RentChoiceOrder.arrange([1, 1])
        XCTAssertEqual(slots.map(\.hidesRiskBadge), [false, false])
    }
}
