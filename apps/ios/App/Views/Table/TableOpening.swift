import SwiftUI

/// What the felt shows while a phone turns the table sideways: face-down cards where
/// the other hands, the draw pile and your own hand are about to be.
struct TableOpening: View {
    @State private var shown = false

    var body: some View {
        GeometryReader { proxy in
            let width = min(proxy.size.width, proxy.size.height) * 0.2
            VStack {
                fan(count: 3, width: width * 0.5)
                Spacer()
                ZStack {
                    CardBack(width: width * 0.75).offset(x: 4, y: -4)
                    CardBack(width: width * 0.75)
                }
                Spacer()
                fan(count: 5, width: width)
            }
            .padding(.vertical, 16)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .opacity(shown ? 1 : 0)
        .onAppear { withAnimation(.easeOut(duration: 0.2)) { shown = true } }
        .allowsHitTesting(false)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Dealing")
        .accessibilityIdentifier("table.opening")
    }

    private func fan(count: Int, width: CGFloat) -> some View {
        HStack(spacing: -width * 0.3) {
            ForEach(0..<count, id: \.self) { index in
                let offset = Double(index) - Double(count - 1) / 2
                CardBack(width: width)
                    .rotationEffect(.degrees(offset * 5))
                    .offset(y: CGFloat(offset * offset) * 2)
            }
        }
        .shadow(radius: 8, y: 4)
    }
}
