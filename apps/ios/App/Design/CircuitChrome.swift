import DealEngine
import DealStats
import SwiftUI

/// Shared surfaces for entry points, lobby actions and the table's cosmetic picker.
/// A single accented action, neutral options, and color-independent selection glyphs.
struct CircuitButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    let colors: CircuitPalette
    var primary = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(.body, design: .rounded, weight: .bold))
            .multilineTextAlignment(.leading)
            .foregroundStyle(primary ? Color(hex: 0x1B1C21) : colors.text)
            .padding(.horizontal, 14)
            .frame(maxWidth: .infinity, minHeight: 48)
            .background(primary ? colors.accent : colors.seat,
                        in: RoundedRectangle(cornerRadius: 14))
            .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(colors.text.opacity(primary ? 0 : 0.12)))
            .contentShape(RoundedRectangle(cornerRadius: 14))
            .opacity(enabled ? (configuration.isPressed ? 0.76 : 1) : 0.53)
    }
}

struct CircuitHeading: View {
    let text: String
    let tint: Color
    var body: some View {
        Text(text.uppercased())
            .font(.system(.caption, design: .rounded, weight: .heavy))
            .tracking(1.1)
            .foregroundStyle(tint)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityAddTraits(.isHeader)
    }
}

struct CircuitEntry: View {
    let title: String
    let detail: String
    let symbol: String
    let colors: CircuitPalette
    var primary = false
    var body: some View {
        HStack(spacing: 13) {
            Image(systemName: symbol)
                .font(.system(size: 21, weight: .bold))
                .foregroundStyle(primary ? Color(hex: 0x1B1C21) : colors.accent)
                .frame(width: 27).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(.system(.headline, design: .rounded, weight: .heavy))
                Text(detail).font(.subheadline.weight(.medium)).opacity(0.83)
            }
            .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            Image(systemName: primary ? "arrow.right" : "chevron.right")
                .font(.system(size: primary ? 18 : 13, weight: .heavy))
                .opacity(primary ? 1 : 0.65)
        }
        .padding(.vertical, 12)
    }
}

struct CircuitMat: View {
    var colors: CircuitPalette
    var villageInset: CGFloat? = nil
    var body: some View {
        ZStack {
            LinearGradient(colors: [colors.highlight, colors.field, colors.seat],
                           startPoint: .topLeading, endPoint: .bottomTrailing)
            Canvas { context, size in
                let step = max(5, size.width / 50)
                for x in stride(from: CGFloat.zero, through: size.width, by: step) {
                    for y in stride(from: CGFloat.zero, through: size.height, by: step) {
                        context.fill(Path(ellipseIn: CGRect(x: x, y: y, width: 1.25, height: 1.25)),
                                     with: .color(colors.text.opacity(0.12)))
                    }
                }
            }.accessibilityHidden(true)
            Capsule().stroke(colors.text.opacity(0.10), lineWidth: 1.5).padding(12)
            Capsule().stroke(colors.text.opacity(0.055), lineWidth: 8).padding(22)
            if colors.isChristmas {
                if let villageInset {
                    ChristmasScene(surface: .preview, pink: colors.pink, bottomInset: villageInset)
                } else {
                    Image(decorative: "ChristmasGarland").resizable().scaledToFit().opacity(0.18)
                        .frame(maxWidth: 126, maxHeight: 64)
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
                        .allowsHitTesting(false).accessibilityHidden(true)
                }
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: 21))
        .overlay(RoundedRectangle(cornerRadius: 21).strokeBorder(colors.text.opacity(0.13)))
    }
}

/// Shows the same card rendering, colored properties and card back used in a game.
struct CircuitLook: View {
    var style: TableTheme
    var back: CardBackStyle
    var size: CGFloat
    var body: some View {
        ZStack {
            CircuitMat(colors: style.circuit, villageInset: 0)
            HStack(spacing: -size * 0.26) {
                CardBack(width: size).environment(\.cardBackStyle, back)
                    .rotationEffect(.degrees(-12)).offset(y: 5)
                CardView(cardId: "yellow_1#3", variant: .classic, width: size)
                    .rotationEffect(.degrees(-2)).offset(y: -3)
                CardView(cardId: "pass_go#6", variant: .classic, width: size)
                    .rotationEffect(.degrees(12)).offset(y: 5)
            }
            .shadow(color: .black.opacity(0.29), radius: 4, y: 4)
        }
        .frame(height: size * 1.4 + 45)
        // Rotated preview artwork must never cover a theme choice below it.
        .contentShape(Rectangle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Table preview. \(style.label) with \(back.label) card backs.")
    }
}

struct CircuitAppearance: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.verticalSizeClass) private var vertical
    private var colors: CircuitPalette { app.preferences.tableStyle.circuit }
    private var compact: Bool { vertical == .compact && !typeSize.isAccessibilitySize }

    var body: some View {
        let layout = compact ? AnyLayout(HStackLayout(alignment: .top, spacing: 20)) : AnyLayout(VStackLayout(spacing: 15))
        layout {
            if compact {
                livePreview.frame(width: 205)
                VStack(spacing: 14) {
                    choices
                    backs
                }
            } else {
                livePreview
                choices
                backs
            }
        }
        .frame(maxWidth: 740)
        .frame(maxWidth: .infinity)
    }

    private var livePreview: some View {
        VStack(alignment: .leading, spacing: 9) {
            CircuitHeading(text: "Your table", tint: colors.accent)
            CircuitLook(style: app.preferences.tableStyle, back: app.preferences.cardBack, size: compact ? 62 : 77)
            Text("\(app.preferences.tableStyle.label) · \(app.preferences.cardBack.label)")
                .font(.system(.subheadline, design: .rounded, weight: .bold))
                .foregroundStyle(colors.text)
        }
    }

    private var choices: some View {
        let columns = typeSize.isAccessibilitySize ? 1 : (compact ? 3 : 2)
        return LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: columns), spacing: 8) {
            ForEach(TableTheme.allCases, id: \.self) { style in
                let selected = app.preferences.tableStyle == style
                Button {
                    app.preferences.tableStyle = style
                } label: {
                    HStack(spacing: 7) {
                        RoundedRectangle(cornerRadius: 8)
                            .fill(LinearGradient(colors: style.feltColors, startPoint: .topLeading, endPoint: .bottomTrailing))
                            .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(style.accent.opacity(0.6)))
                            .overlay {
                                if selected {
                                    Image(systemName: "checkmark").font(.caption.bold()).foregroundStyle(.white)
                                } else if style.circuit.isChristmas {
                                    Image(systemName: "snowflake").font(.headline).foregroundStyle(style.accent)
                                }
                            }
                            .frame(width: 32, height: 32)
                        Text(style.label)
                            .font(.system(.footnote, design: .rounded, weight: .bold))
                            .minimumScaleFactor(0.76)
                            .lineLimit(typeSize.isAccessibilitySize ? nil : 2)
                            .foregroundStyle(selected ? colors.accent : colors.text)
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, 8)
                    .frame(maxWidth: .infinity, minHeight: 46)
                    .background(colors.seat, in: RoundedRectangle(cornerRadius: 12))
                    .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(selected ? colors.accent : colors.text.opacity(0.1), lineWidth: selected ? 2 : 1))
                }
                .buttonStyle(.plain)
                .accessibilityLabel(style.label)
                .accessibilityAddTraits(selected ? .isSelected : [])
                .accessibilityIdentifier("appearance.style.\(style.rawValue)")
            }
        }
    }

    private var backs: some View {
        VStack(spacing: 6) {
            CircuitHeading(text: "Card back", tint: colors.accent)
            HStack(spacing: 5) {
                ForEach(CardBackStyle.allCases, id: \.self) { back in
                    let selected = app.preferences.cardBack == back
                    Button { app.preferences.cardBack = back } label: {
                        CardBack(width: compact ? 34 : 45)
                            .environment(\.cardBackStyle, back)
                            .padding(4)
                            .overlay(RoundedRectangle(cornerRadius: 7).strokeBorder(selected ? colors.accent : .clear, lineWidth: 2))
                            .overlay(alignment: .topTrailing) {
                                if selected {
                                    Image(systemName: "checkmark.circle.fill").symbolRenderingMode(.palette)
                                        .foregroundStyle(colors.night, colors.accent).offset(x: 4, y: -3)
                                }
                            }
                            .frame(maxWidth: .infinity, minHeight: 48)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(back.label)
                    .accessibilityAddTraits(selected ? .isSelected : [])
                    .accessibilityIdentifier("appearance.back.\(back.rawValue)")
                }
            }
        }
    }
}
