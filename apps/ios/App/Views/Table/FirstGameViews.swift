import DealEngine
import DealStats
import SwiftUI

/// Home's one-time offer to someone who has never played here.
struct FirstGameOfferCard: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        let colors = app.preferences.tableStyle.circuit
        VStack(alignment: .leading, spacing: 8) {
            Text("New to Monopoly Deal? Play an easy game with short tips.")
                .font(.system(.subheadline, design: .rounded, weight: .bold))
                .foregroundStyle(colors.text)
                .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 10) {
                Button("Guided first game") { app.startFirstGame() }
                    .buttonStyle(.borderedProminent)
                    .tint(colors.accent)
                    .foregroundStyle(colors.night)
                    .accessibilityIdentifier("walkthrough.start")
                Button("Not now") { app.dismissFirstGame() }
                    .buttonStyle(.bordered)
                    .tint(colors.text)
                    .accessibilityIdentifier("walkthrough.dismiss")
            }
            .font(.subheadline.weight(.bold))
            .controlSize(.large)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(colors.seat, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }
}

/// One tip at a time over the practice table. A tip is spent once the player dismisses it or
/// moves past its moment.
struct FirstGameTipBanner: View {
    @Environment(AppModel.self) private var app
    var match: LocalMatch
    @State private var seen: Set<FirstGameTip> = []
    /// The tip whose strip is clear. The table slides down first, then the tip shows.
    @State private var shown: FirstGameTip?

    private var moment: FirstGameTip? {
        match.game.flatMap { FirstGameTip.at($0, viewerId: "p1", seen: seen) }
    }

    var body: some View {
        let tip = moment
        VStack {
            if let tip {
                HStack(spacing: 10) {
                    Text(tip.text)
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("walkthrough.tip")
                    Button("Got it") { seen.insert(tip) }
                        .buttonStyle(.borderedProminent)
                        .accessibilityIdentifier("walkthrough.gotIt")
                    Button("Stop tips") { app.firstGameTips = false }
                        .buttonStyle(.bordered)
                        .accessibilityIdentifier("walkthrough.stop")
                }
                .controlSize(.large)
                .font(.footnote.weight(.bold))
                .lineLimit(4)
                .dynamicTypeSize(...DynamicTypeSize.xxLarge)
                .padding(10)
                .frame(maxWidth: 620)
                .glassPanel(cornerRadius: 18, tint: Color.black.opacity(0.6))
                .padding(.horizontal, 10)
                .accessibilityElement(children: .contain)
                .opacity(shown == tip ? 1 : 0)
                .allowsHitTesting(shown == tip)
                .accessibilityHidden(shown != tip)
                .task {
                    shown = nil
                    try? await Task.sleep(for: .milliseconds(400))
                    guard !Task.isCancelled else { return }
                    withAnimation(.easeOut(duration: 0.15)) { shown = tip }
                    AccessibilityNotification.Announcement(tip.text).post()
                }
                .id(tip)
            }
        }
        .onChange(of: moment) { previous, _ in
            // An attack can be answered for the player before it can be read, so only Got it spends that tip.
            if let previous, previous != .charged { seen.insert(previous) }
            if seen.count == FirstGameTip.allCases.count { app.firstGameTips = false }
        }
    }
}
