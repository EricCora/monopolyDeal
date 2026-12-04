import Foundation

/// Order of a rent card's choices in the chooser. Mirrors `src/ui/table/rentChoices.ts`.
public enum RentChoiceOrder {
    public struct Slot: Equatable {
        /// Which of the original options goes here.
        public let index: Int
        /// What it earns, or nil when it isn't a rent charge.
        public let rent: Int?
        /// True for a rent charge that earns less than another, so it doesn't get the "Big play" badge.
        public let hidesRiskBadge: Bool
    }

    /// `rents[i]` is what option `i` would earn, or nil when it isn't a rent charge.
    /// Rent charges are listed most first in the places rent charges held; other options keep their place.
    /// Only the charges that earn the most keep the "Big play" badge.
    public static func arrange(_ rents: [Int?]) -> [Slot] {
        let ranked = rents.enumerated()
            .compactMap { index, rent in rent.map { (index: index, rent: $0) } }
            .sorted { $0.rent != $1.rent ? $0.rent > $1.rent : $0.index < $1.index }
        let top = ranked.first?.rent ?? 0
        var next = 0
        return rents.enumerated().map { index, rent in
            guard rent != nil else { return Slot(index: index, rent: nil, hidesRiskBadge: false) }
            let placed = ranked[next]
            next += 1
            return Slot(index: placed.index, rent: placed.rent, hidesRiskBadge: placed.rent < top)
        }
    }
}
