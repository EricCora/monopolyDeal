import DealStats
import SwiftUI

/// The viewer's (or an inspected rival's) sets. Six or more wrap onto a second row where
/// there's room, and a faded edge says more are hidden. See `OwnSetsLayout`.
struct OwnSetsRail<Item: Identifiable, Tile: View>: View {
    var items: [Item]
    var emptyText: String
    var emptyColor: Color
    /// The item, the tile width and whether two rows call for a shorter tile.
    @ViewBuilder var tile: (Item, CGFloat, Bool) -> Tile

    private struct Hidden: Equatable {
        var leading = false
        var trailing = false
    }
    @State private var hidden = Hidden()

    var body: some View {
        GeometryReader { geo in
            let layout = OwnSetsLayout(lanes: items.count, width: geo.size.width, height: geo.size.height)
            ScrollView(.horizontal) {
                VStack(alignment: .leading, spacing: OwnSetsLayout.spacing) {
                    ForEach(0..<layout.rows, id: \.self) { row in
                        HStack(spacing: OwnSetsLayout.spacing) {
                            ForEach(items.dropFirst(row * layout.columns).prefix(layout.columns)) { item in
                                tile(item, layout.tileWidth, layout.rows == 2)
                            }
                        }
                    }
                }
                .padding(.vertical, 3)
                .frame(height: geo.size.height)
            }
            .scrollIndicators(.hidden)
            .scrollBounceBehavior(.basedOnSize)
            .onScrollGeometryChange(for: Hidden.self) { scroll in
                Hidden(leading: scroll.contentOffset.x > 2,
                       trailing: scroll.contentSize.width - scroll.containerSize.width - scroll.contentOffset.x > 2)
            } action: { _, now in hidden = now }
            .mask {
                HStack(spacing: 0) {
                    fade(hidden.leading, from: .leading)
                    Color.black
                    fade(hidden.trailing, from: .trailing)
                }
            }
            .accessibilityIdentifier("circuit.deeds")
            .overlay {
                if items.isEmpty {
                    Text(emptyText).font(.footnote.weight(.semibold)).foregroundStyle(emptyColor)
                }
            }
        }
        .frame(minHeight: 56, maxHeight: items.count >= 6 ? OwnSetsLayout.twoRowHeight + 8 : 64)
    }

    private func fade(_ on: Bool, from edge: UnitPoint) -> some View {
        LinearGradient(colors: [on ? .clear : .black, .black], startPoint: edge,
                       endPoint: edge == .leading ? .trailing : .leading)
            .frame(width: 26)
    }
}
