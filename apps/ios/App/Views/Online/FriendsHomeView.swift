import DealOnline
import DealStats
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

    private var colors: CircuitPalette { app.preferences.tableStyle.circuit }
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
                            .padding(15)
                            .background(CircuitMat(colors: colors))
                            .id("friends.joinSection")
                        hostPanel
                        VStack(spacing: 8) {
                            CircuitHeading(text: "In the same room", tint: colors.accent)
                            nearbyPanel
                        }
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
                CircuitHeading(text: "Your games", tint: colors.accent)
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
                        .buttonStyle(CircuitButtonStyle(colors: colors, primary: true))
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
            CircuitHeading(text: "Your name", tint: colors.accent)
            TextField("Name", text: $app.preferences.onlineName)
                .textInputAutocapitalization(.words)
                .submitLabel(.done)
                .autocorrectionDisabled()
                .focused($focusedField, equals: .name)
                .onSubmit { focusedField = nil }
                .font(.body.weight(.semibold))
                .foregroundStyle(.white)
                .padding(14)
                .background(colors.night.opacity(0.76), in: RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(colors.text.opacity(0.16)))
                .accessibilityIdentifier("online.name")
        }
    }

    private var joinPanel: some View {
        VStack(alignment: .leading, spacing: 8) {
            CircuitHeading(text: "Join a game", tint: colors.text)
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
                    .background(colors.night.opacity(0.76), in: RoundedRectangle(cornerRadius: 12))
                    .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(colors.text.opacity(0.16)))
                    .focused($focusedField, equals: .code)
                    .accessibilityIdentifier("online.code")
                    .onSubmit { join() }
                Button("Join") { join() }
                    .buttonStyle(CircuitButtonStyle(colors: colors, primary: true))
                    .frame(maxWidth: typeSize.isAccessibilitySize ? .infinity : 96)
                    .disabled(!canJoin)
                    .accessibilityIdentifier("online.join")
            }
            Text("Enter a 5- or 6-character room code or paste an invite.")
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
            CircuitHeading(text: "Host online", tint: colors.accent)
            VStack(spacing: 8) {
                modeButton(title: "Play now", detail: "Everyone plays online together", icon: "bolt.fill", id: "online.host") {
                    focusedField = nil
                    Task { await app.hostRoom() }
                }
                modeButton(title: "Take turns later", detail: "Play on your own time", icon: "calendar.badge.clock", id: "online.hostTurn") {
                    focusedField = nil
                    Task { await app.hostTurnRoom() }
                }
            }
            .disabled(!nameIsSet || app.onlineBusy)
        }
    }

    private var nearbyPanel: some View {
        modeButton(
            title: "Nearby",
            detail: "Turn on Bluetooth and Wi-Fi on both phones. No internet needed.",
            icon: "antenna.radiowaves.left.and.right",
            id: "friends.nearby"
        ) { app.path.append(.nearby) }
    }

    private func modeButton(title: String, detail: String, icon: String, id: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            CircuitEntry(title: title, detail: detail, symbol: icon, colors: colors)
        }
        .buttonStyle(CircuitButtonStyle(colors: colors))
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
