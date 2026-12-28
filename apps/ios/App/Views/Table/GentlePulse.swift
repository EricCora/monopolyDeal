import SwiftUI

extension View {
    /// Grows to 1.04 and back, once, each time `condition` turns true. Motion settings stop it.
    func oneGentlePulse(when condition: Bool) -> some View {
        modifier(OneGentlePulse(condition: condition))
    }
}

private struct OneGentlePulse: ViewModifier {
    @Environment(AppModel.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var condition: Bool
    @State private var pulse = 0

    func body(content: Content) -> some View {
        content
            .keyframeAnimator(initialValue: 1.0, trigger: pulse) { view, scale in
                view.scaleEffect(scale)
            } keyframes: { _ in
                CubicKeyframe(1.04, duration: 0.22)
                CubicKeyframe(1.0, duration: 0.22)
            }
            .onChange(of: condition) { _, now in
                if now && !reduceMotion && !app.preferences.reducedEffects { pulse += 1 }
            }
    }
}
