import DealOnline
import SwiftUI

/// One front door for remote rooms and same-room multiplayer. Choosing Nearby is
/// the only path here that starts discovery. Neither opening this screen nor typing a
/// code contacts a room server or requests local-network access.
struct FriendsHomeView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dynamicTypeSize) private var typeSize
    private enum Field { case name, code }
    @FocusState private var focusedField: Field?
    @State private var joinCode = ""

    private var accent: Color { app.preferences.tableStyle.accent }
    private var nameIsSet: Bool { !app.preferences.onlineName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    private var canJoin: Bool { !code.isEmpty && nameIsSet && !app.onlineBusy }

    /// The protocol's five-character live and six-character turn-room codes route
    /// through the existing RoomClient. Hosts can also send an existing room invite.
    private var code: String {
        let cleaned = joinCode.trimmingCharacters(in: .whitespacesAndNewlines)
        let linkCode = URL(string: cleaned).flatMap { $0.scheme == nil ? nil : RoomInvite.roomCode(from: $0) }
        let candidate = linkCode ?? cleaned.uppercased().filter { $0 != " " && $0 != "-" }
        let turnLength = RoomClient.turnRoomCodeLength
        guard candidate.utf8.allSatisfy({ (65...90).contains($0) || (48...57).contains($0) }),
              candidate.count == turnLength || candidate.count == turnLength - 1
        else { return "" }
        return candidate
    }

    var body: some View {
        ZStack {
            TableBackground(style: app.preferences.tableStyle)
            ScrollViewReader { scroll in
                ScrollView {
                    VStack(spacing: 16) {
                        resumedRooms
                        if app.onlineBusy || app.onlineError != nil { connectionStatus }
                        nameField
                        joinPanel
                            .id("friends.joinSection")
                        hostPanel
                        nearbyPanel
                    }
                    .padding(18)
                    .frame(maxWidth: 560)
                    .frame(maxWidth: .infinity)
                }
                .scrollDismissesKeyboard(.interactively)
                .onChange(of: app.pendingJoinCode, initial: true) { _, pending in
                    guard let pending else { return }
                    joinCode = pending
                    app.pendingJoinCode = nil
                    if app.storedRoom != nil || app.savedNearbyTable != nil {
                        scroll.scrollTo("friends.joinSection", anchor: .center)
                    }
                }
            }
        }
        .navigationTitle("Play with friends")
        .navigationBarTitleDisplayMode(.inline)
    }

    @ViewBuilder
    private var resumedRooms: some View {
        let nearbySeat = NearbyVault.loadGuestSession()
        if app.storedRoom != nil || app.savedNearbyTable != nil || nearbySeat != nil {
            VStack(spacing: 8) {
                SectionTitle(text: "Your Games")
                if let room = app.storedRoom {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Room \(room.roomCode)")
                            .font(.headline.weight(.bold))
                            .foregroundStyle(.white)
                        Text(RoomClient.isTurnRoom(room.roomCode) ? "Take turns later" : "Play now")
                            .font(.subheadline)
                            .foregroundStyle(SoftWhite(0.8))
                        Button("Resume Room", systemImage: "play.fill") {
                            focusedField = nil
                            Task { await app.resumeStoredRoom() }
                        }
                        .buttonStyle(PrimaryButtonStyle())
                        .disabled(app.onlineBusy)
                        .accessibilityIdentifier("online.resume")
                        Button("Forget this seat", role: .destructive) { app.forgetStoredRoom() }
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(SoftWhite(0.85))
                            .frame(minHeight: 44)
                            .disabled(app.onlineBusy)
                            .accessibilityIdentifier("online.forgetStored")
                    }
                    .padding(14)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .glassPanel(cornerRadius: 16)
                }
                if app.savedNearbyTable != nil || nearbySeat != nil {
                    modeButton(
                        title: "Return to Nearby",
                        detail: "Find your table or rejoin your seat",
                        icon: "arrow.uturn.backward.circle",
                        id: "friends.resumeNearby"
                    ) { app.path.append(.nearby) }
                    .glassPanel(cornerRadius: 16)
                }
            }
        }
    }

    private var nameField: some View {
        @Bindable var app = app
        return VStack(spacing: 8) {
            SectionTitle(text: "Your Name")
            TextField("Name", text: $app.preferences.onlineName)
                .textInputAutocapitalization(.words)
                .submitLabel(.done)
                .autocorrectionDisabled()
                .focused($focusedField, equals: .name)
                .onSubmit { focusedField = nil }
                .font(.body.weight(.semibold))
                .foregroundStyle(.white)
                .padding(14)
                .glassPanel(cornerRadius: 14)
                .accessibilityIdentifier("online.name")
        }
    }

    private var joinPanel: some View {
        VStack(alignment: .leading, spacing: 8) {
            SectionTitle(text: "Join a Game")
            let row = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(spacing: 8)) : AnyLayout(HStackLayout(spacing: 8))
            row {
                TextField("Room code", text: $joinCode)
                    .textInputAutocapitalization(.characters)
                    .submitLabel(.go)
                    .autocorrectionDisabled()
                    .font(.title3.weight(.bold).monospaced())
                    .foregroundStyle(.white)
                    .padding(.horizontal, 14)
                    .frame(minHeight: 50)
                    .glassPanel(cornerRadius: 14)
                    .focused($focusedField, equals: .code)
                    .accessibilityIdentifier("online.code")
                    .onSubmit { join() }
                Button("Join") { join() }
                    .buttonStyle(PrimaryButtonStyle())
                    .frame(maxWidth: typeSize.isAccessibilitySize ? .infinity : 96)
                    .disabled(!canJoin)
                    .accessibilityIdentifier("online.join")
            }
            Text("Enter the 5- or 6-character code from your invite.")
                .font(.footnote)
                .foregroundStyle(SoftWhite(0.8))
            Button("Watch Room", systemImage: "eye") {
                guard canJoin else { return }
                let selectedCode = code
                focusedField = nil
                Task { await app.watchRoom(code: selectedCode) }
            }
            .font(.subheadline.weight(.semibold))
            .frame(minHeight: 44)
            .disabled(!canJoin)
            .accessibilityIdentifier("online.watch")
        }
    }

    private func join() {
        guard canJoin else { return }
        let selectedCode = code
        focusedField = nil
        Task { await app.joinRoom(code: selectedCode) }
    }

    private var hostPanel: some View {
        VStack(spacing: 8) {
            SectionTitle(text: "Host a Game")
            VStack(spacing: 0) {
                modeButton(title: "Play now", detail: "Everyone plays online together", icon: "bolt.fill", id: "online.host") {
                    focusedField = nil
                    Task { await app.hostRoom() }
                }
                Rectangle().fill(.white.opacity(0.13)).frame(height: 1)
                modeButton(title: "Take turns later", detail: "Play on your own time", icon: "calendar.badge.clock", id: "online.hostTurn") {
                    focusedField = nil
                    Task { await app.hostTurnRoom() }
                }
            }
            .disabled(!nameIsSet || app.onlineBusy)
            .glassPanel(cornerRadius: 16)
        }
    }

    private var nearbyPanel: some View {
        modeButton(
            title: "Nearby",
            detail: "Turn on Bluetooth and Wi-Fi on both phones. No internet needed.",
            icon: "antenna.radiowaves.left.and.right",
            id: "friends.nearby"
        ) { app.path.append(.nearby) }
            .glassPanel(cornerRadius: 16)
    }

    private func modeButton(title: String, detail: String, icon: String, id: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 10) {
                Image(systemName: icon)
                    .font(.headline)
                    .foregroundStyle(Palette.mint)
                    .frame(width: 38, height: 38)
                    .background(Palette.mint.opacity(0.12), in: RoundedRectangle(cornerRadius: 12))
                    .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Palette.mint.opacity(0.35)))
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 3) {
                    Text(title).font(.headline).foregroundStyle(.white)
                    Text(detail).font(.footnote).foregroundStyle(SoftWhite(0.82))
                }
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
                Image(systemName: "chevron.right")
                    .foregroundStyle(SoftWhite(0.68))
                    .accessibilityHidden(true)
            }
            .padding(.vertical, 10)
            .padding(.horizontal, 12)
            .frame(minHeight: 52)
            .contentShape(Rectangle())
        }
        .buttonStyle(FriendsModeButtonStyle())
        .accessibilityLabel(title)
        .accessibilityHint(detail)
        .accessibilityIdentifier(id)
    }

    @ViewBuilder
    private var connectionStatus: some View {
        if app.onlineBusy {
            HStack(spacing: 8) {
                ProgressView().tint(.white)
                Text("Connecting… Live rooms can take a moment to wake.")
                    .font(.footnote)
                    .foregroundStyle(SoftWhite(0.8))
            }
        }
        if let error = app.onlineError {
            Label(error, systemImage: "exclamationmark.triangle.fill")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(.white)
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .glassPanel(cornerRadius: 14, tint: Palette.danger.opacity(0.45))
                .accessibilityIdentifier("online.error")
        }
    }
}

private struct FriendsModeButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background(.white.opacity(configuration.isPressed ? 0.1 : 0))
            .opacity(isEnabled ? 1 : 0.55)
    }
}
