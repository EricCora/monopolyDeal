import AudioToolbox
import SwiftUI
import UIKit

/// Haptics and short system sounds, each gated by a setting.
@MainActor
enum Feedback {
    enum Tone { case tap, success, error, turn, win, set, steal, undo, loss, bot, block, pay }

    static func play(_ tone: Tone, haptics: Bool, sound: Bool) {
        if haptics {
            switch tone {
            case .block: UIImpactFeedbackGenerator(style: .rigid).impactOccurred(intensity: 1)
            case .pay: UISelectionFeedbackGenerator().selectionChanged()
            case .tap: UIImpactFeedbackGenerator(style: .light).impactOccurred()
            case .success: UIImpactFeedbackGenerator(style: .medium).impactOccurred()
            case .error: UINotificationFeedbackGenerator().notificationOccurred(.error)
            case .turn: UINotificationFeedbackGenerator().notificationOccurred(.warning)
            case .win: UINotificationFeedbackGenerator().notificationOccurred(.success)
            case .set: UIImpactFeedbackGenerator(style: .rigid).impactOccurred()
            case .steal: UIImpactFeedbackGenerator(style: .heavy).impactOccurred()
            case .undo: UIImpactFeedbackGenerator(style: .soft).impactOccurred(intensity: 0.7)
            case .loss:
                // Two soft taps, the second fainter, unlike any single tap in play.
                let generator = UIImpactFeedbackGenerator(style: .soft)
                generator.impactOccurred(intensity: 1)
                Task {
                    try? await Task.sleep(for: .milliseconds(220))
                    generator.impactOccurred(intensity: 0.5)
                }
            // A bot's routine move is heard faintly and not felt.
            case .bot: break
            }
        }
        if sound {
            switch tone {
            case .block: AudioServicesPlaySystemSound(1057)
            case .pay: AudioServicesPlaySystemSound(1103)
            case .tap: AudioServicesPlaySystemSound(1104)
            case .success: AudioServicesPlaySystemSound(1105)
            case .error: AudioServicesPlaySystemSound(1053)
            case .turn: AudioServicesPlaySystemSound(1113)
            case .win: AudioServicesPlaySystemSound(1025)
            case .set: AudioServicesPlaySystemSound(1114)
            case .steal: AudioServicesPlaySystemSound(1155)
            case .undo: AudioServicesPlaySystemSound(1156)
            case .loss: AudioServicesPlaySystemSound(1024)
            case .bot: AudioServicesPlaySystemSound(1104)
            }
        }
    }
}

/// Falling confetti, drawn on one canvas so hundreds of pieces stay smooth.
struct ConfettiView: View {
    var colors: [Color] = [Palette.gold, Palette.danger, Palette.success, .cyan, .pink, .orange]
    private let start = Date.now
    private let pieces = 160

    var body: some View {
        TimelineView(.animation) { timeline in
            Canvas { context, size in
                let elapsed = timeline.date.timeIntervalSince(start)
                var random = SplitMix(seed: 7)
                for index in 0..<pieces {
                    let x = random.next()
                    let speed = 0.7 + random.next() * 0.7
                    let delay = random.next() * 2.5
                    let sway = random.next() * 44 + 12
                    let phase = random.next() * .pi * 2
                    let spin = random.next() * 8 + 3
                    let time = elapsed - Double(delay)
                    if time < 0 { continue }
                    let fall = (CGFloat(time) * 190 * speed)
                    let y = fall.truncatingRemainder(dividingBy: size.height + 60) - 30
                    let wobble = sin(CGFloat(time) * 2.4 + phase) * sway
                    var piece = context
                    piece.translateBy(x: x * size.width + wobble, y: y)
                    piece.rotate(by: .radians(Double(time) * Double(spin)))
                    let squash = abs(cos(CGFloat(time) * spin))
                    let rect = CGRect(x: -4, y: -6 * squash, width: 8, height: 12 * squash)
                    piece.fill(Path(rect), with: .color(colors[index % colors.count]))
                }
            }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

/// A brief horizontal shake, for a card that can't be played.
struct ShakeEffect: GeometryEffect {
    var travel: CGFloat = 7
    var animatableData: CGFloat

    func effectValue(size: CGSize) -> ProjectionTransform {
        ProjectionTransform(CGAffineTransform(translationX: travel * sin(animatableData * .pi * 4), y: 0))
    }
}

/// A short gold burst of sparks, drawn on one canvas. It plays once and leaves nothing behind.
struct GoldBurst: View {
    private let start = Date.now
    private let sparks = 64
    private let duration = 1.1

    var body: some View {
        TimelineView(.animation) { timeline in
            Canvas { context, size in
                let elapsed = timeline.date.timeIntervalSince(start)
                guard elapsed < duration else { return }
                let progress = elapsed / duration
                let center = CGPoint(x: size.width / 2, y: size.height / 2)
                var random = SplitMix(seed: 19)
                for index in 0..<sparks {
                    let angle = Double(index) / Double(sparks) * 2 * .pi + Double(random.next()) * 0.4
                    let reach = (0.45 + random.next() * 0.55) * min(size.width, size.height) * 0.62
                    let eased = 1 - pow(1 - progress, 3)
                    let distance = reach * eased
                    let drop = 60 * progress * progress
                    let point = CGPoint(x: center.x + cos(angle) * distance, y: center.y + sin(angle) * distance + drop)
                    let radius = (2 + random.next() * 3.5) * (1 - progress * 0.7)
                    let rect = CGRect(x: point.x - radius, y: point.y - radius, width: radius * 2, height: radius * 2)
                    context.opacity = 1 - progress * progress
                    context.fill(Path(ellipseIn: rect), with: .color(index % 3 == 0 ? .white : Palette.gold))
                }
            }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}
