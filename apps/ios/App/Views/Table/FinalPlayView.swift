import DealOnline
import SwiftUI

struct FinalPlayShareLink: View {
    let url: URL

    var body: some View {
        ShareLink(item: url, preview: SharePreview("Watch the final play")) {
            Label("Share replay", systemImage: "square.and.arrow.up")
        }
        .buttonStyle(SecondaryButtonStyle())
    }
}

struct FinalPlayView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(AppModel.self) private var app
    var replay: FinalPlay
    var leadIn: [String] = []
    var rematchTitle = "Rematch"
    var onRematch: (() -> Void)?
    @State private var step = 0
    @State private var playing = true

    private var transfer: Int { replay.counters + 1 }
    private var transferred: Bool { step >= transfer }
    private var finished: Bool { step > transfer }
    private var isCounter: Bool { step > 0 && step < transfer }

    private var caption: String {
        if finished { return "\(replay.winner) wins!" }
        if transferred { return "\(replay.winner) takes the \(replay.color.label) set." }
        if isCounter { return "\(step.isMultiple(of: 2) ? replay.winner : replay.rival) plays Just Say No." }
        return "\(replay.winner) plays Deal Breaker on \(replay.rival)."
    }

    var body: some View {
        ZStack {
            TableBackground(style: app.preferences.tableStyle)
            ScrollView {
                VStack(spacing: 16) {
                    HStack {
                        Text("Final play").font(.title.bold()).accessibilityAddTraits(.isHeader)
                        Spacer()
                        Button("Close") { dismiss() }.buttonStyle(SecondaryButtonStyle())
                    }
                    if !leadIn.isEmpty {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("Earlier this turn").font(.caption.bold()).foregroundStyle(Palette.gold)
                            ForEach(leadIn.indices, id: \.self) { index in
                                Text(leadIn[index]).font(.subheadline).foregroundStyle(.white)
                            }
                        }
                        .padding(12).frame(maxWidth: .infinity, alignment: .leading).glassPanel()
                    }
                    Text(caption).font(.headline).foregroundStyle(Palette.gold)
                    Group {
                        if transferred {
                            Text("\(replay.winningSets) complete sets").font(.headline)
                        } else {
                            CardView(cardId: isCounter ? "just_say_no" : "deal_breaker", variant: replay.variant, width: 64)
                                .accessibilityHidden(true)
                                .id(step)
                                .transition(reduceMotion || app.preferences.reducedEffects ? .identity : .scale(scale: 0.85).combined(with: .opacity))
                        }
                    }
                    .frame(height: 96)
                    HStack(alignment: .top, spacing: 8) {
                        seat(replay.rival, ownsSet: !transferred, message: "Set stolen")
                        seat(replay.winner, ownsSet: transferred, message: "\(replay.winningSets - 1) complete sets")
                    }
                    Button(finished ? "Play again" : playing ? "Pause" : "Resume") {
                        if finished {
                            step = 0
                            playing = true
                        } else {
                            playing.toggle()
                        }
                    }
                    .buttonStyle(SecondaryButtonStyle())
                    if let url = replay.shareURL { FinalPlayShareLink(url: url) }
                    if let onRematch {
                        Button(rematchTitle) {
                            dismiss()
                            onRematch()
                        }
                        .buttonStyle(PrimaryButtonStyle())
                    }
                }
                .foregroundStyle(.white)
                .padding(20)
                .frame(maxWidth: 620)
                .frame(maxWidth: .infinity)
            }
        }
        .animation(reduceMotion || app.preferences.reducedEffects ? nil : .easeOut(duration: 0.25), value: step)
        .task(id: playing ? step : -1) {
            guard playing, !finished else { return }
            do {
                try await Task.sleep(for: .milliseconds(transferred ? 1450 : 1650))
                try Task.checkCancellation()
                step += 1
            } catch is CancellationError {
                // Pausing or dismissing cancels the scheduled step.
            } catch {}
        }
    }

    private func seat(_ name: String, ownsSet: Bool, message: String) -> some View {
        VStack(spacing: 8) {
            Text(name).font(.headline)
            if ownsSet {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 41), spacing: 3)], spacing: 3) {
                    ForEach(replay.cards.indices, id: \.self) { index in
                        CardView(cardId: replay.cards[index], variant: replay.variant, width: 41, assignedColor: replay.color)
                    }
                }
                .accessibilityLabel("\(replay.color.label) set")
            } else {
                Text(message).font(.subheadline).foregroundStyle(SoftWhite(0.8))
            }
        }
        .frame(maxWidth: .infinity, minHeight: 112, alignment: .top)
        .padding(10)
        .glassPanel()
    }
}
