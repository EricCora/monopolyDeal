import SwiftUI

extension ReorderDifference where CollectionID == ReorderableSingleCollectionIdentifier, ItemID: Hashable {
    /// The ids in their new order once this drag lands.
    func reordered(_ ids: [ItemID]) -> [ItemID] {
        let moving = Set(sources)
        guard !moving.isEmpty else { return ids }
        let moved = ids.filter { moving.contains($0) }
        var rest = ids.filter { !moving.contains($0) }
        switch destination.position {
        case .before(let id):
            rest.insert(contentsOf: moved, at: rest.firstIndex(of: id) ?? rest.endIndex)
        case .end:
            rest.append(contentsOf: moved)
        }
        return rest
    }
}

/// Shows the order the host just dropped until the table catches up with it.
func turnOrderShown<Seat: Identifiable>(_ seats: [Seat], pending: [Seat.ID]?) -> [Seat] {
    guard let pending, pending.count == seats.count else { return seats }
    let byId = Dictionary(seats.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
    let ordered = pending.compactMap { byId[$0] }
    return ordered.count == seats.count ? ordered : seats
}

/// The ids with the one at `index` moved `step` places (-1 earlier, 1 later), or nil at either end.
func movingSeat<ID: Equatable>(_ ids: [ID], at index: Int, by step: Int) -> [ID]? {
    let target = index + step
    guard ids.indices.contains(index), ids.indices.contains(target) else { return nil }
    var next = ids
    next.swapAt(index, target)
    return next
}

/// "1st", "2nd", "3rd": a seat's place in the turn order, as VoiceOver reads it.
func turnOrdinal(_ position: Int) -> String {
    let formatter = NumberFormatter()
    formatter.numberStyle = .ordinal
    return formatter.string(from: NSNumber(value: position)) ?? "\(position)"
}

/// A seat's place in the turn order, before its name. The first seat, who plays first, is gold.
struct TurnPosition: View {
    var position: Int

    var body: some View {
        Text("\(position)")
            .font(.caption.weight(.heavy).monospacedDigit())
            .foregroundStyle(position == 1 ? AnyShapeStyle(Color.black.opacity(0.8)) : AnyShapeStyle(SoftWhite(0.85)))
            .frame(width: 22, height: 22)
            .background(Circle().fill(position == 1 ? Palette.gold : Color.white.opacity(0.14)))
            .accessibilityHidden(true)
    }
}

/// The grip on a row the host can drag: the standard sign that rows reorder.
struct ReorderGrip: View {
    var body: some View {
        Image(systemName: "line.3.horizontal")
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(SoftWhite(0.45))
            .accessibilityHidden(true)
    }
}

extension View {
    /// The row's place for VoiceOver, and, for the host, Move Earlier and Move Later actions:
    /// the same change as a drag, without the gesture.
    func turnOrderAccessibility<ID: Equatable>(position: Int, ids: [ID], reorder: (([ID]) -> Void)?) -> some View {
        self
            .accessibilityValue(turnOrdinal(position))
            .accessibilityHint(reorder == nil ? "" : "Hold and drag to change the turn order.")
            .accessibilityActions {
                if let reorder {
                    if let earlier = movingSeat(ids, at: position - 1, by: -1) { Button("Move Earlier") { reorder(earlier) } }
                    if let later = movingSeat(ids, at: position - 1, by: 1) { Button("Move Later") { reorder(later) } }
                }
            }
    }
}
