import SwiftUI

/// Why a tap did nothing. It fades in and out, and leaves on its own or on a tap.
struct TableNotice: View {
    var notice: String
    var ui: TableUI

    var body: some View {
        Label(notice, systemImage: "info.circle.fill")
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(.white)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .dealGlass(tint: Color.black.opacity(0.5), in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            .fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, 20)
            .transition(.opacity.animation(.easeInOut(duration: 0.2)))
            .onTapGesture { ui.notice = nil }
            .task(id: notice) {
                AccessibilityNotification.Announcement(notice).post()
                try? await Task.sleep(for: .seconds(3.5))
                ui.notice = nil
            }
            .accessibilityIdentifier("table.notice")
    }
}
