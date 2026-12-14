import SwiftUI

/// A paused scene has no ticking timeline. Only the ornament layer observes
/// time, so changing a snowflake never invalidates the hand or game controls.
private struct ChristmasMotion<Content: View>: View {
    @Environment(AppModel.self) private var app: AppModel?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var phase
    @ViewBuilder var content: (Double) -> Content

    var body: some View {
        if reduceMotion || app?.preferences.reducedEffects == true || phase != .active {
            content(6)
        } else {
            TimelineView(.animation(minimumInterval: 1.0 / 24)) { tick in
                content(tick.date.timeIntervalSinceReferenceDate)
            }
        }
    }
}

/// Lamp centers are measured on the shared 1536 × 1024 source photographs.
/// The clock tower, street lamps and shop windows illuminate passing snow.
struct ChristmasScene: View {
    enum Surface { case room, table, preview, results }
    var surface: Surface
    var pink: Bool
    var bottomInset: CGFloat = 0
    @Environment(\.colorSchemeContrast) private var contrast

    private static let village = [
        CGPoint(x: 154, y: 138), CGPoint(x: 343, y: 215), CGPoint(x: 501, y: 204),
        CGPoint(x: 697, y: 178), CGPoint(x: 846, y: 144), CGPoint(x: 1032, y: 89),
        CGPoint(x: 1114, y: 173), CGPoint(x: 1305, y: 159), CGPoint(x: 1512, y: 251)
    ]
    private static let shop = [
        CGPoint(x: 88, y: 219), CGPoint(x: 324, y: 116), CGPoint(x: 516, y: 180),
        CGPoint(x: 721, y: 139), CGPoint(x: 816, y: 56), CGPoint(x: 984, y: 125),
        CGPoint(x: 1115, y: 47), CGPoint(x: 1278, y: 197), CGPoint(x: 1374, y: 234)
    ]

    var body: some View {
        if contrast != .increased {
            GeometryReader { geo in
                let size = geo.size
                let sceneHeight = min(size.height, size.width * 2 / 3)
                ZStack(alignment: .top) {
                    if surface != .room {
                        Color(hex: pink ? 0x300C20 : 0x03221C)
                        Image(decorative: pink ? "ChristmasCandyVillage" : "ChristmasWinterVillage")
                            .resizable()
                            .frame(width: size.width, height: sceneHeight)
                            .mask(LinearGradient(stops: [
                                .init(color: .black, location: 0.80),
                                .init(color: sceneHeight < size.height ? .clear : .black, location: 1)
                            ], startPoint: .top, endPoint: .bottom))
                    }
                    ChristmasMotion { time in
                        Canvas { context, bounds in
                            draw(&context, size: bounds, height: sceneHeight, time: time)
                        }
                    }
                    if surface == .table || surface == .results {
                        Color.black.opacity(surface == .table ? 0.40 : 0.55)
                    } else if surface == .preview && bottomInset > 0 {
                        LinearGradient(stops: [
                            .init(color: .black.opacity(0.68), location: 0),
                            .init(color: .clear, location: 0.24),
                            .init(color: .clear, location: 0.80),
                            .init(color: .black.opacity(0.52), location: 1)
                        ], startPoint: .top, endPoint: .bottom)
                    }
                }
                .frame(width: size.width, height: size.height)
                .clipped()
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
    }

    private func draw(_ context: inout GraphicsContext, size: CGSize, height: CGFloat, time: Double) {
        guard size.width > 0, size.height > 0 else { return }
        let w = size.width
        let h = size.height
        let lights = surface == .room ? [] : (pink ? Self.shop : Self.village)
        let radius = min(100, w * 0.12)
        let amber = Color(hex: pink ? 0xFFAE93 : 0xFFB350)
        context.blendMode = .screen
        for (i, lamp) in lights.enumerated() {
            let x = w * lamp.x / 1536
            let y = height * lamp.y / 1024
            let pulse = 0.23 + 0.13 * sin(time * 1.7 + Double(i) * 4.2) + 0.04 * cos(time * 3.2 + Double(i))
            glow(&context, x, y, radius, amber, pulse)
            glow(&context, x, y, radius * 0.24, .yellow, pulse)
        }
        var headlamp: CGPoint?
        if surface == .preview || surface == .results || (pink && surface == .table) {
            if pink {
                // Small flecks of foil rise from the open present and lose speed.
                for i in 0..<16 {
                    let u = (time * 0.47 + Double(i) / 16).truncatingRemainder(dividingBy: 1)
                    let x = w * (0.895 + sin(Double(i) * 7.1 + u) * u * 0.12)
                    let y = height * (0.23 - u * (2 - u) * 0.22)
                    glow(&context, x, y, 2 + 3 * sin(u * .pi), amber, sin(u * .pi))
                    glow(&context, x, y, 1.5, .white, sin(u * .pi))
                }
            } else {
                headlamp = train(&context, size: size, time: time)
            }
        }
        let count = min(180, Int(w * h / (surface == .room ? 4400 : 1450)) + 32)
        var random = SplitMix(seed: 1225)
        for _ in 0..<count {
            let z = Double(random.next())
            let depth = z * z
            let phase = Double(random.next()) * 2 * Double.pi
            let speed = 16 + depth * 52 + 15 * Double(random.next())
            let y = (random.next() * (h + 20) + speed * time).truncatingRemainder(dividingBy: h + 20) - 10
            let drift = 8 * sin(time * 0.76 + phase) + depth * 14 * sin(time + y * 0.005)
            let x = random.next() * w + drift
            let edge = abs(x / w - 0.5) * 2
            let air = surface == .room ? 0.72 : min(1, max(0, 1.32 - y / (height * 0.77)))
            let exposure = max(air, min(1, max(0, edge - 0.72) * 4))
            guard exposure > 0 else { continue }
            var light = 0.0
            for lamp in lights {
                let dx = x - lamp.x * w / 1536
                let dy = y - lamp.y * height / 1024
                light = max(light, 1 - (dx * dx + dy * dy) / (radius * radius))
            }
            if let point = headlamp, x > point.x, x < point.x + 60, abs(y - point.y) < 12 {
                light = 1
            }
            let r = 1.5 + depth * 1.8 + pow(depth, 6) * 4
            let opacity = exposure * (0.92 - depth * 0.42 + light * 0.45)
            glow(&context, x, y, r, light > 0.26 ? Color(hex: 0xFFE1AB) : Color(hex: 0xE5F2FF), min(1, opacity))
        }
    }

    private func train(_ context: inout GraphicsContext, size: CGSize, time: Double) -> CGPoint {
        let w = min(size.width * 0.41, (size.height - bottomInset) * 0.75, 185)
        let phase = time.truncatingRemainder(dividingBy: 15) / 15
        let x = (size.width + w + 100) * phase - w - 70
        let rail = size.height - bottomInset - 4
        let lamp = CGPoint(x: x + w * 0.956, y: rail - w * 0.16)
        let brass = Color(hex: 0xFFC26C)
        context.blendMode = .normal
        for offset in [0.0, 2.5] {
            context.fill(Path(CGRect(x: 0, y: rail + offset, width: size.width, height: 0.8)),
                         with: .color(brass.opacity(0.65)))
        }
        context.draw(Image(decorative: "ChristmasEngine"),
                     in: CGRect(x: x, y: rail - w * 0.296, width: w, height: w / 3))
        context.blendMode = .screen
        glow(&context, lamp.x, lamp.y, w * 0.15, brass, 0.8)
        glow(&context, lamp.x + w * 0.22, rail, w * 0.23, brass, 0.28)
        for i in 0..<9 {
            let age = (time * 0.75 + Double(i) / 9).truncatingRemainder(dividingBy: 1)
            let trail = x + w * (0.884 - 0.39 * age + 0.035 * sin(age * 8 + time * 3))
            glow(&context, trail, rail - w * (0.25 + 0.26 * age), w * (0.025 + 0.09 * age), .white, 0.46 * (1 - age))
        }
        return lamp
    }

    private func glow(_ context: inout GraphicsContext, _ x: Double, _ y: Double, _ r: Double, _ color: Color, _ power: Double) {
        guard r > 0 else { return }
        let bounds = CGRect(x: x - r, y: y - r, width: 2 * r, height: 2 * r)
        let gradient = Gradient(colors: [color.opacity(power), color.opacity(power * 0.42), color.opacity(0)])
        context.fill(Path(bounds), with: .radialGradient(gradient, center: CGPoint(x: x, y: y), startRadius: 0, endRadius: r))
    }
}

/// A single band of warm light travels behind the table during the public
/// set completion or transfer cue. It never extends the cue's lifetime.
struct ChristmasWindows: View {
    @Environment(\.colorSchemeContrast) private var contrast
    @State private var passed = false

    var body: some View {
        if contrast != .increased {
            GeometryReader { geo in
                let size = geo.size
                let height = min(size.height * 0.44, size.width * 0.31)
                EllipticalGradient(colors: [Color(hex: 0xFFF4CA).opacity(0.54), Color.orange.opacity(0.20), .clear])
                    .frame(width: size.width * 0.60, height: height)
                    .position(x: size.width * (passed ? 1.3 : -0.3), y: height / 2)
                    .blendMode(.screen)
            }
            .clipped()
            .ignoresSafeArea()
            .allowsHitTesting(false)
            .accessibilityHidden(true)
            .onAppear { withAnimation(.easeInOut(duration: 1.15)) { passed = true } }
        }
    }
}

/// Both images occupy the same square. Crossfade only the lit glass when
/// the public score changes, including when a completed set is taken away.
struct ChristmasScore: View {
    let count: Int
    let goal: Int
    var size: CGFloat = 16
    @Environment(AppModel.self) private var app: AppModel?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        HStack(spacing: 0) {
            ForEach(0..<max(1, goal), id: \.self) { index in
                let lit = index < count
                ZStack {
                    glass(lit: false).opacity(lit ? 0 : 0.47)
                    glass(lit: true)
                        .shadow(color: .orange, radius: size * 0.28)
                        .opacity(lit ? 1 : 0)
                }
                .animation(reduceMotion || app?.preferences.reducedEffects == true ? nil : .easeOut(duration: 0.4), value: lit)
            }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    private func glass(lit: Bool) -> some View {
        Image(decorative: "ChristmasGlass")
            .resizable().frame(width: 2 * size, height: size)
            .frame(width: size, height: size, alignment: lit ? .trailing : .leading)
            .clipped()
    }
}
