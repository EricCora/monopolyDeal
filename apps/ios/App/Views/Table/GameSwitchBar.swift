import SwiftUI

struct GameSwitchBar: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        if let slot = app.undoSwitch {
            HStack(spacing: 8) {
                Text("Previous game saved").font(.subheadline.weight(.medium))
                Button("Undo", action: app.undoGameSwitch)
                    .accessibilityIdentifier("switch.undo")
                Button { app.undoSwitch = nil } label: {
                    Image(systemName: "xmark").frame(width: 44, height: 44)
                }
                .accessibilityLabel("Dismiss saved game notice")
            }
            .buttonStyle(SwitchButton())
            .foregroundStyle(.white)
            .padding(.leading, 16)
            .background(Color(red: 0.06, green: 0.16, blue: 0.21), in: Capsule())
            .overlay(Capsule().stroke(.white.opacity(0.25)))
            .shadow(radius: 6)
            .padding(.top, 48)
            .task(id: slot.id) {
                try? await Task.sleep(for: .seconds(10))
                if !Task.isCancelled { app.undoSwitch = nil }
            }
        }
    }
}

private struct SwitchButton: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.subheadline.bold()).foregroundStyle(.yellow)
            .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
            .opacity(configuration.isPressed ? 0.6 : 1)
    }
}

struct GameSwitchQuestion: ViewModifier {
    @Environment(AppModel.self) private var app

    func body(content: Content) -> some View {
        @Bindable var app = app
        content
            .alert("All 5 save slots are full", isPresented: Binding(
                get: { app.pendingSwitch != nil }, set: { if !$0 { app.pendingSwitch = nil } }
            ), presenting: app.pendingSwitch) { proceed in
                Button("Keep Current Game", role: .cancel) {}
                Button("Discard Current Game", role: .destructive) { proceed() }
            } message: { _ in
                Text("Discard the game in progress? Your five saved games will stay as they are.")
            }
            .alert("Couldn’t switch games", isPresented: $app.switchFailed) {
                Button("Close", role: .cancel) {}
            } message: {
                Text("Check free storage and try again.")
            }
    }
}
