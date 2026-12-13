import DealEngine
import DealStats
import SwiftUI

/// A list of the viewer's choices, not a second replay scrubber.
struct PracticePicker: View {
    @Environment(AppModel.self) private var app
    let choices: [PracticeDecision]
    let originalWin: Bool
    let selected: PracticeDecision
    let select: (PracticeDecision) -> Void
    let close: () -> Void
    let play: () -> Void
    private var palette: CircuitPalette { app.preferences.tableStyle.circuit }

    var body: some View {
        GeometryReader { proxy in
            let wide = proxy.size.width > 535
            VStack(spacing: 10) {
                HStack(spacing: 12) {
                    Image(systemName: "arrow.triangle.branch").foregroundStyle(palette.accent)
                    Text("Play It Again")
                        .font(.system(.title2, design: .rounded, weight: .black))
                    Spacer()
                    Button(action: close) {
                        Image(systemName: "xmark").font(.headline)
                            .frame(width: 44, height: 44).background(palette.seat, in: Circle())
                    }
                    .accessibilityLabel("Back to replay")
                    .accessibilityIdentifier("practice.dismiss")
                }
                let layout = wide ? AnyLayout(HStackLayout(spacing: 18)) : AnyLayout(VStackLayout(spacing: 12))
                layout {
                    timeline
                    preview
                        .frame(maxWidth: wide ? proxy.size.width * 0.49 : .infinity)
                        .frame(maxHeight: wide ? .infinity : max(236, proxy.size.height * 0.44))
                }
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 12)
            .frame(maxWidth: 960, maxHeight: 620)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .foregroundStyle(palette.text)
        .background(LinearGradient(colors: [palette.background, palette.night],
                                   startPoint: .topLeading, endPoint: .bottomTrailing).ignoresSafeArea())
        .accessibilityAddTraits(.isModal)
        .accessibilityAction(.escape, close)
    }

    private var timeline: some View {
        ScrollViewReader { reader in
            ScrollView {
                LazyVStack(spacing: 5) {
                    ForEach(choices) { choice in
                        let active = choice.id == selected.id
                        Button { select(choice) } label: {
                            HStack(spacing: 10) {
                                Text("T\(choice.turn)")
                                    .font(.system(size: 12, weight: .black, design: .rounded))
                                    .monospacedDigit()
                                    .frame(width: 34)
                                    .foregroundStyle(active ? palette.night : palette.secondary)
                                Image(systemName: choice.symbol)
                                    .frame(width: 20).font(.subheadline.bold())
                                Text(choice.title)
                                    .font(.subheadline.weight(.bold))
                                    .lineLimit(2).minimumScaleFactor(0.83)
                                Spacer(minLength: 0)
                                if active { Image(systemName: "checkmark.circle.fill") }
                            }
                            .padding(.horizontal, 10).padding(.vertical, 4).frame(minHeight: 46)
                            .foregroundStyle(active ? palette.night : palette.text)
                            .background(active ? palette.accent : palette.seat, in: RoundedRectangle(cornerRadius: 13))
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(choice.label)
                        .accessibilityAddTraits(active ? .isSelected : [])
                        .accessibilityIdentifier("practice.decision.\(choice.id)")
                        .id(choice.id)
                    }
                }
                .padding(.trailing, 6)
            }
            .onAppear { reader.scrollTo(selected.id, anchor: .center) }
        }
    }

    private var preview: some View {
        VStack(alignment: .leading, spacing: 9) {
            ScrollView {
                VStack(alignment: .leading, spacing: 7) {
                    Label("TURN \(selected.turn)  /  MOVE \(selected.id + 1)", systemImage: selected.symbol)
                        .font(.system(size: 12, weight: .heavy, design: .rounded))
                        .tracking(0.7).foregroundStyle(palette.accent)
                    Text(selected.title)
                        .font(.system(.title2, design: .rounded, weight: .black))
                        .accessibilityIdentifier("practice.title")
                    Text(selected.detail).font(.subheadline.weight(.medium))
                    Text("Practice only. Your original \(originalWin ? "win" : "loss") and stats stay the same.")
                        .font(.footnote).foregroundStyle(palette.secondary)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }.id(selected.id)
            Button("Try another move", systemImage: "arrow.triangle.branch", action: play)
                .buttonStyle(PrimaryButtonStyle(tint: palette.accent))
                .accessibilityIdentifier("practice.start")
        }
        .padding(16)
        .background(LinearGradient(colors: [palette.highlight, palette.field], startPoint: .topLeading, endPoint: .bottomTrailing), in: RoundedRectangle(cornerRadius: 21))
        .overlay(RoundedRectangle(cornerRadius: 21).strokeBorder(palette.accent.opacity(0.35)))
    }
}

private extension PracticeDecision {
    var symbol: String {
        switch kind {
        case .draw: "rectangle.stack"
        case .payment: "banknote"
        case .response: "hand.raised"
        case .debt: "dollarsign.circle"
        case .main: "rectangle.portrait.on.rectangle.portrait"
        case .discard: "rectangle.stack.badge.minus"
        case .selection: "scope"
        }
    }
}
