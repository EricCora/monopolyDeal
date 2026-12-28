import CoreGraphics

/// How the viewer's own sets fit the landscape table. Six or more wrap onto a second row
/// when there's room for two full-size tiles; otherwise one row scrolls. A tile is never
/// narrower than its rent amount needs.
public struct OwnSetsLayout: Equatable, Sendable {
    public static let minimumTileWidth: CGFloat = 56
    public static let maximumTileWidth: CGFloat = 80
    /// Two 46 pt tiles, the gap between them and the room their shadows need.
    public static let twoRowHeight: CGFloat = 102
    public static let spacing: CGFloat = 4

    public var rows: Int
    public var columns: Int
    public var tileWidth: CGFloat

    public init(lanes: Int, width: CGFloat, height: CGFloat) {
        rows = lanes >= 6 && height >= Self.twoRowHeight ? 2 : 1
        columns = max(1, (lanes + rows - 1) / rows)
        let fitting = (width - Self.spacing * CGFloat(columns - 1)) / CGFloat(columns)
        tileWidth = min(Self.maximumTileWidth, max(Self.minimumTileWidth, fitting))
    }
}

/// What the turn still needs, in words. Mirrors `src/ui/table/turnCopy.ts`.
public enum TurnCopy {
    /// The action column's headline, or nil when the usual one still applies.
    public static func dockHeadline(playsLeft: Int, toDiscard: Int, endingTurn: Bool) -> String? {
        if toDiscard > 0 { return endingTurn ? "Discard \(toDiscard) more" : "Discard \(toDiscard)" }
        return playsLeft <= 0 ? "No plays left" : nil
    }

    /// After End Turn the last discard ends the turn; otherwise End Turn still has to be pressed.
    public static func discardStatus(toDiscard: Int, endingTurn: Bool, compact: Bool) -> String {
        if compact { return endingTurn ? "Discard \(toDiscard) to end turn" : "Discard \(toDiscard), then End Turn" }
        let cards = "Discard \(toDiscard) card\(toDiscard == 1 ? "" : "s")"
        return endingTurn ? "\(cards) to end your turn." : "\(cards), then end your turn."
    }
}
