import Foundation

/// Display order for the payment sheet. Mirrors `src/ui/table/paymentOrder.ts`.
public enum PaymentOrder {
    /// A Bank card's worth when paying: its money value, which for money cards is its face value.
    public static func bankCardValue(_ cardId: String, _ variant: GameVariant) -> Int {
        let card = Catalog.card(cardId, variant)
        return card.moneyValue ?? card.value
    }

    /// Bank cards most valuable first. Cards of equal value keep their Bank order.
    public static func bankByValueDescending(_ cardIds: [String], _ variant: GameVariant) -> [String] {
        cardIds.enumerated()
            .map { (index: $0.offset, cardId: $0.element, value: bankCardValue($0.element, variant)) }
            .sorted { $0.value != $1.value ? $0.value > $1.value : $0.index < $1.index }
            .map(\.cardId)
    }
}
