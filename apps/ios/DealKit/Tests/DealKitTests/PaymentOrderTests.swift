import XCTest
@testable import DealEngine

/// Mirrors `src/test/payment-bank-order.test.tsx`.
final class PaymentOrderTests: XCTestCase {
    func testOrdersBankMostValuableFirstKeepingEqualCardsInBankOrder() {
        let bank = ["money_2#1", "money_3#1", "money_1#1", "money_10#1", "pass_go#1", "money_4#1", "money_1#2"]
        XCTAssertEqual(
            PaymentOrder.bankByValueDescending(bank, .classic),
            ["money_10#1", "money_4#1", "money_3#1", "money_2#1", "money_1#1", "pass_go#1", "money_1#2"]
        )
    }
}
