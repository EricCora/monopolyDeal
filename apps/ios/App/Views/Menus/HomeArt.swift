import DealEngine
import DealStats
import SwiftUI

/// The same city print as the web home; one asset, no repeated background animation.
struct HomeWordmark: View {
    var accent: Color
    var compact = false
    var christmas = false
    @ScaledMetric(relativeTo: .largeTitle) private var titleBottom: CGFloat = 17

    var body: some View {
        VStack(spacing: 0) {
            Text("MONOPOLY")
                .font(.system(.caption, design: .rounded, weight: .heavy))
                .tracking(4.5)
                .padding(.leading, 4.5)
                .foregroundStyle(accent)
            Text("DEAL")
                .font(.system(.largeTitle, design: .rounded, weight: .black))
                .tracking(compact ? -1.9 : -1.4)
                .italic()
                .scaleEffect((compact ? 36.0 : 48.0) / 34, anchor: .top)
                .padding(.bottom, compact ? titleBottom / 7 : titleBottom)
                .shadow(color: Color(hex: christmas ? 0xA63447 : 0x2C9499), radius: 0, y: 3)
                .foregroundStyle(Palette.paper)
                .padding(.trailing, 2)
        }
        .padding(.bottom, 8)
        .frame(maxWidth: .infinity, minHeight: compact ? 72 : 96)
        .background(alignment: .bottom) {
            Image(christmas ? "ChristmasGarland" : "ExchangeSkyline")
                .resizable().scaledToFit().accessibilityHidden(true)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Monopoly Deal")
        .accessibilityAddTraits(.isHeader)
    }
}

/// The felt panel at the top of home. Mirrors `HomePanel.tsx` on the web.
struct HomePanelView: View {
    var panel: HomePanel
    var style: TableTheme
    var reduceMotion: Bool
    var playDeal: () -> Void
    var openStats: () -> Void
    var dailyAccessibilityValue: String? = nil
    var triedToday = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            switch panel {
            case .table(let table): HomeTableView(table: table, accent: style.accent)
            case let .deal(day, hand, targetTurns): deal(day: day, hand: hand, targetTurns: targetTurns)
            case .recap(let recap): recapView(recap)
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity)
        .background {
            if style.circuit.isChristmas, case .deal = panel {
                ChristmasScene(surface: .preview, pink: style == .christmas_pink, bottomInset: 61).clipShape(RoundedRectangle(cornerRadius: 20))
            }
        }
        .background(
            RoundedRectangle(cornerRadius: 20, style: .continuous)
                .fill(RadialGradient(
                    stops: [.init(color: style.feltColors[0], location: 0), .init(color: style.feltColors[1], location: 0.6), .init(color: style.feltColors[2], location: 1)],
                    center: UnitPoint(x: 0.5, y: 0.3), startRadius: 0, endRadius: 280
                ))
                .shadow(color: .black.opacity(0.5), radius: 14, y: 10)
        )
        .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder((style.circuit.isChristmas ? style.accent : Palette.mint).opacity(0.48), lineWidth: 1))
    }

    @ViewBuilder
    private func deal(day: String, hand: [String], targetTurns: Int) -> some View {
        HomeEyebrow(title: "Today's deal", detail: Self.dayText(day), accent: style.accent)
        Text("Your opening hand")
            .font(.system(.title3, design: .rounded, weight: .heavy))
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity)
            .accessibilityAddTraits(.isHeader)
        HomeDealtHand(cardIds: hand, reduceMotion: reduceMotion, fitsCompactWidth: dailyAccessibilityValue != nil)
            .padding(.top, style.circuit.isChristmas ? 28 : 8)
            .padding(.bottom, style.circuit.isChristmas ? 38 : 8)
        HomePanelFooter(text: "\(triedToday ? "Tried today · win" : "Win") within \(targetTurns) turns", action: "Play this hand", accent: style.accent, identifier: "home.playDeal", perform: playDeal, spokenAction: dailyAccessibilityValue.map { "Play this hand: Daily Challenge. \($0)" })
    }

    @ViewBuilder
    private func recapView(_ recap: HomeRecap) -> some View {
        HomeEyebrow(title: "Last game", detail: recap.meta, accent: style.accent)
        HStack(spacing: 14) {
            Image(systemName: "trophy.fill")
                .font(.system(size: 26, weight: .bold))
                .foregroundStyle(Palette.ink)
                .frame(width: 56, height: 56)
                .background(Circle().fill(style.accent))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 3) {
                Text(recap.headline)
                    .font(.system(.title, design: .rounded, weight: .black))
                    .foregroundStyle(.white)
                Text(recap.beat)
                    .font(.footnote)
                    .foregroundStyle(SoftWhite(0.92))
            }
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityElement(children: .combine)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 4)
        .padding(.vertical, 12)
        if !recap.sets.isEmpty {
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 3), spacing: 8) {
                ForEach(recap.sets, id: \.self) { color in
                    VStack(spacing: 6) {
                        RoundedRectangle(cornerRadius: 4)
                            .fill(color.tint)
                            .frame(maxWidth: 54)
                            .frame(height: 12)
                            .overlay(RoundedRectangle(cornerRadius: 4).strokeBorder(.white.opacity(0.55), lineWidth: 1))
                            .accessibilityHidden(true)
                        Text(color.label)
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.white)
                            .multilineTextAlignment(.center)
                    }
                    .padding(.vertical, 9)
                    .padding(.horizontal, 4)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(.black.opacity(0.28)))
                }
            }
            .padding(.bottom, 12)
        }
        HomePanelFooter(text: recap.when, action: "See stats", accent: style.accent, identifier: "home.recapStats", perform: openStats)
    }

    /// "2026-12-03" as "Thu, Dec 3".
    private static func dayText(_ day: String) -> String {
        let parts = day.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3, let date = Calendar.current.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2])) else { return day }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "EEE, MMM d"
        return formatter.string(from: date)
    }
}

private struct HomeEyebrow: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    var title: String
    var detail: String
    var accent: Color

    var body: some View {
        let row = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 2)) : AnyLayout(HStackLayout(spacing: 10))
        row {
            Text(title)
                .foregroundStyle(accent)
                .accessibilityAddTraits(.isHeader)
            if !typeSize.isAccessibilitySize { Spacer(minLength: 0) }
            Text(detail)
                .foregroundStyle(.white)
        }
        .font(.caption.weight(.heavy))
        .tracking(1)
        .textCase(.uppercase)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 4)
        .padding(.bottom, 8)
    }
}

private struct HomePanelFooter: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    var text: String
    var action: String
    var accent: Color
    var identifier: String
    var perform: () -> Void
    var spokenAction: String? = nil

    var body: some View {
        let row = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 0)) : AnyLayout(HStackLayout(spacing: 10))
        VStack(spacing: 0) {
            Rectangle().fill(.white.opacity(0.14)).frame(height: 1)
            row {
                Text(text)
                    .font(.footnote)
                    .foregroundStyle(.white)
                    .padding(.top, typeSize.isAccessibilitySize ? 8 : 0)
                if !typeSize.isAccessibilitySize { Spacer(minLength: 0) }
                Button(action: perform) {
                    HStack(spacing: 5) {
                        Text(action)
                        Image(systemName: "chevron.right").imageScale(.small).accessibilityHidden(true)
                    }
                    .font(.subheadline.weight(.bold))
                    .foregroundStyle(Palette.ink)
                    .padding(.horizontal, 9)
                    .frame(minHeight: 44)
                    .background(RoundedRectangle(cornerRadius: 12).fill(Palette.mint))
                    .contentShape(Rectangle())
                }
                .buttonStyle(HomePressStyle())
                .accessibilityLabel(spokenAction ?? action)
                .accessibilityIdentifier(identifier)
            }
            .padding(.top, 5)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 4)
        }
    }
}

/// Today's opening hand, fanned. It deals in from above once, unless motion is off.
struct HomeDealtHand: View {
    var cardIds: [String]
    var reduceMotion: Bool
    var fitsCompactWidth: Bool
    @State private var dealt = false

    var body: some View {
        Group {
            if fitsCompactWidth {
                GeometryReader { geometry in
                    let spread = max(26, min(50, (geometry.size.width - 112) / 4))
                    cards(spread: spread)
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
                }
            } else {
                cards(spread: 50)
                    .frame(maxWidth: .infinity)
            }
        }
            .frame(height: 132, alignment: .top)
            .padding(.top, 4)
            .onAppear { dealt = true }
            // The card art prints its own small text, which the accessibility tree keeps even when hidden.
            // One labeled image stands in for the whole hand, so VoiceOver and the audit see only that.
            .accessibilityRepresentation {
                Image(systemName: "rectangle.portrait.on.rectangle.portrait")
                    .accessibilityLabel(cardIds.map { Engine.cardLabel($0, .classic) }.joined(separator: ", "))
            }
    }

    private func cards(spread: CGFloat) -> some View {
        ZStack(alignment: .top) {
            ForEach(Array(cardIds.enumerated()), id: \.element) { index, id in
                let from = Double(index) - Double(cardIds.count - 1) / 2
                let landed = dealt || reduceMotion
                CardView(cardId: id, variant: .classic, width: 80)
                    .shadow(color: .black.opacity(0.4), radius: 8, y: 8)
                    .scaleEffect(landed ? 1 : 0.7)
                    .rotationEffect(.degrees(landed ? from * 8 : -24), anchor: .bottom)
                    .offset(x: landed ? CGFloat(from) * spread : 0, y: landed ? from * from * 3 : -190)
                    .opacity(landed ? 1 : 0)
                    .animation(reduceMotion ? nil : .snappy(duration: 0.55).delay(Double(index) * 0.11), value: dealt)
            }
        }
    }
}

/// One row per seat. Four or five seats take one line each, when it fits.
private struct HomeTableView: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    var table: HomeTable
    var accent: Color

    private var tight: Bool { table.seats.count > 3 }

    var body: some View {
        HomeEyebrow(title: "Your table", detail: table.headline, accent: accent)
        VStack(spacing: tight ? 4 : 6) {
            ForEach(table.seats) { seat in
                row(seat)
                    .padding(.horizontal, 10)
                    .padding(.vertical, tight ? 4 : 6)
                    .frame(maxWidth: .infinity, minHeight: tight ? 32 : 46)
                    .background(RoundedRectangle(cornerRadius: tight ? 10 : 12, style: .continuous).fill(.black.opacity(0.28)))
                    .overlay(RoundedRectangle(cornerRadius: tight ? 10 : 12, style: .continuous).strokeBorder(seat.isTurn ? accent : .clear, lineWidth: 1.5))
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(spoken(seat))
                    .accessibilityAddTraits(seat.isTurn ? .isSelected : [])
                    .accessibilityIdentifier("home.seat")
            }
        }
    }

    @ViewBuilder
    private func row(_ seat: HomeSeat) -> some View {
        if typeSize.isAccessibilitySize {
            VStack(alignment: .leading, spacing: 6) {
                name(seat)
                numbers(seat)
                HStack(spacing: 10) {
                    piles(seat)
                    stars(seat)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            HStack(spacing: 10) {
                if tight {
                    ViewThatFits(in: .horizontal) {
                        HStack(alignment: .firstTextBaseline, spacing: 7) {
                            name(seat).lineLimit(1)
                            numbers(seat).lineLimit(1)
                        }
                        stacked(seat)
                    }
                } else {
                    stacked(seat)
                }
                Spacer(minLength: 0)
                piles(seat)
                stars(seat)
            }
        }
    }

    private func stacked(_ seat: HomeSeat) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            name(seat)
            numbers(seat)
        }
        .fixedSize(horizontal: false, vertical: true)
    }

    private func name(_ seat: HomeSeat) -> some View {
        Text(seat.name)
            .font((tight ? Font.footnote : .subheadline).weight(.bold))
            .foregroundStyle(.white)
    }

    private func numbers(_ seat: HomeSeat) -> some View {
        Text("\(handText(seat.handCount)) · $\(seat.bank) bank")
            .font(tight ? .caption2 : .caption)
            .foregroundStyle(SoftWhite(0.92))
    }

    private func piles(_ seat: HomeSeat) -> some View {
        // Up to ten colors: a second row keeps the name its room.
        let rows = stride(from: 0, to: seat.colors.count, by: 6).map { Array(seat.colors[$0..<min($0 + 6, seat.colors.count)]) }
        return VStack(alignment: .trailing, spacing: 3) {
            ForEach(rows, id: \.self) { colors in
                HStack(spacing: 3) {
                    ForEach(colors, id: \.self) { color in
                        RoundedRectangle(cornerRadius: 3)
                            .fill(color.tint)
                            .frame(width: tight ? 9 : 12, height: tight ? 14 : 18)
                            .overlay(RoundedRectangle(cornerRadius: 3).strokeBorder(.white.opacity(0.55), lineWidth: 1))
                    }
                }
            }
        }
    }

    private func stars(_ seat: HomeSeat) -> some View {
        HStack(spacing: 2) {
            ForEach(0..<table.setsToWin, id: \.self) { index in
                Image(systemName: index < seat.completeSets ? "star.fill" : "star")
            }
        }
        .font(.caption)
        .foregroundStyle(accent)
    }

    private func handText(_ count: Int) -> String { "\(count) \(count == 1 ? "card" : "cards")" }

    private func spoken(_ seat: HomeSeat) -> String {
        let colors = seat.colors.isEmpty ? "" : ", properties in \(seat.colors.map(\.label).joined(separator: ", "))"
        return "\(seat.name): \(handText(seat.handCount)), $\(seat.bank) bank\(colors), \(seat.completeSets) of \(table.setsToWin) sets"
    }
}

/// A row of the home list: icon, title, one line of detail, then a chevron.
struct HomeRow: View {
    var title: String
    var detail: String
    var icon: String
    var accent: Color
    var badge: String?

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: icon)
                .font(.system(size: 17, weight: .semibold))
                .foregroundStyle(Palette.mint)
                .frame(width: 36, height: 36)
                .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Palette.mint.opacity(0.14)))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(.system(.callout, design: .rounded, weight: .heavy))
                    .foregroundStyle(.white)
                Text(detail)
                    .font(.footnote)
                    .foregroundStyle(.white)
            }
            .multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            if let badge {
                Text(badge)
                    .font(.caption.weight(.heavy))
                    .textCase(.uppercase)
                    .foregroundStyle(Palette.ink)
                    .padding(.horizontal, 7)
                    .padding(.vertical, 3)
                    .background(Capsule().fill(accent))
            }
            Image(systemName: "chevron.right")
                .font(.footnote.weight(.bold))
                .foregroundStyle(SoftWhite(0.5))
                .accessibilityHidden(true)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity, minHeight: 60)
        .contentShape(Rectangle())
    }
}

/// Scales a button down a touch while pressed, without changing how it looks.
struct HomePressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(.snappy(duration: 0.16), value: configuration.isPressed)
    }
}
