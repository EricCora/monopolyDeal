import SwiftUI

/// Original paper-cut assets shared with the web theme. The timer owns only the
/// decoration, never the table, its accessibility tree or the game clock.
private struct ChristmasMotion<Content: View>: View {
    @Environment(AppModel.self) private var app: AppModel?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.colorSchemeContrast) private var contrast
    @Environment(\.scenePhase) private var phase
    @ViewBuilder var content: (Double) -> Content

    var body: some View {
        let still = reduceMotion || app?.preferences.reducedEffects == true || contrast == .increased || phase != .active
        Group {
            if still {
                // Park the express and light the tree even on a motionless table.
                content(6)
            } else {
                TimelineView(.animation(minimumInterval: 1.0 / 20)) { tick in
                    content(tick.date.timeIntervalSinceReferenceDate)
                }
            }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

/// A small loop of the gift train; the skyline itself never redraws.
struct ChristmasVillage: View {
    var body: some View {
        Image("ChristmasVillage")
            .resizable().scaledToFit()
            .overlay {
                GeometryReader { geo in
                    let size = geo.size
                    ChristmasMotion { time in
                        let phase = time.truncatingRemainder(dividingBy: 18) / 18
                        let width = size.width * 0.26
                        Image("ChristmasExpress")
                            .resizable().scaledToFit()
                            .frame(width: width)
                            .position(x: (size.width + width) * phase - width / 2,
                                      y: size.height * 0.859)
                    }
                }
            }
            .clipped()
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

/// Two speeds of fine snowfall, plus a slow string of warm bulbs. In a match
/// only the outer margins animate, well away from plays, rent and the hand.
struct ChristmasSky: View {
    @Environment(\.colorSchemeContrast) private var contrast
    var playing: Bool
    var body: some View {
        if contrast != .increased {
            ChristmasMotion { time in
                Canvas { context, size in
                    guard size.width > 0, size.height > 0 else { return }
                    let count = playing ? 18 : min(92, Int(size.width * size.height / 5200))
                    for index in 0..<count {
                        let seed = Double(index)
                        let lane = (seed * 0.61803 + 0.28).truncatingRemainder(dividingBy: 1)
                        let beat = (seed * 0.3819 + time / (index.isMultiple(of: 3) ? 18 : 30))
                            .truncatingRemainder(dividingBy: 1)
                        let x = playing
                            ? (index.isMultiple(of: 2) ? lane * 28 : size.width - lane * 28)
                            : lane * size.width + 7 * sin(time * 0.64 + seed)
                        let y = beat * size.height
                        let radius: Double = index.isMultiple(of: 3) ? 1.7 : 0.9
                        let shape = CGRect(x: x, y: y, width: radius * 2, height: radius * 2)
                        context.fill(Path(ellipseIn: shape), with: .color(.white.opacity(playing ? 0.4 : 0.54)))
                    }
                    let bulbs = max(8, Int(size.width / 27))
                    for index in 0...bulbs {
                        let u = Double(index) / Double(bulbs)
                        let x = u * size.width
                        let y = playing ? 3.0 : 4 + 13 * abs(sin(u * .pi * 3))
                        let glow = 0.72 + 0.27 * sin(1.15 * time + Double(index) * 1.17)
                        let light = Color(hex: [0xFFCF65, 0xFF8270, 0xFFF0C0, 0x89E4C1][index % 4])
                        let halo = CGRect(x: x - 6, y: y - 6, width: 12, height: 12)
                        let point = CGRect(x: x - 2, y: y - 2, width: 4, height: 4)
                        context.fill(Path(ellipseIn: halo), with: .color(light.opacity(0.14 * glow)))
                        context.fill(Path(ellipseIn: point), with: .color(light.opacity(glow)))
                    }
                }
            }
        }
    }
}

/// The village appears at full brightness only behind the preview cards, not
/// behind text, rows of player holdings or controls in the multiplayer lobby.
struct ChristmasMat: View {
    @Environment(\.colorSchemeContrast) private var contrast
    let bottomInset: CGFloat
    var pink = false

    var body: some View {
        ZStack(alignment: .bottom) {
            LinearGradient(colors: (pink ? [0x3D183C, 0x733758, 0x49213E] : [0x092C37, 0x16504B, 0x0E3832]).map { Color(hex: $0) },
                           startPoint: .top, endPoint: .bottom)
            if contrast != .increased {
                ChristmasVillage()
                    .padding(.bottom, bottomInset)
            }
        }
        .overlay {
            RoundedRectangle(cornerRadius: 17)
                .strokeBorder(Color(hex: 0xFCDB91).opacity(0.45), style: StrokeStyle(lineWidth: 1, dash: [3, 4]))
                .padding(5)
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}
