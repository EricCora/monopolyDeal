import DealEngine
import DealOnline
import SwiftUI
import UIKit

/// The table on a phone held sideways. Opponents sit in a strip along the top. The middle
/// row has the piles, your sets and Bank, and the turn button at the right edge, where a
/// thumb rests. Your hand fans above the bottom edge, with its card faces in view.
/// `TableView` supplies the menu, the status cell, the turn buttons and the hand.
struct LandscapeTable<MenuButton: View, Status: View, TurnButtons: View, Hand: View>: View {
    @Environment(AppModel.self) private var app
    var session: any TableSession
    var actions: TableActions
    var ui: TableUI
    var space: Namespace.ID
    var accent: Color
    var extras: AnyView?
    var showsTurnButtons: Bool
    @ViewBuilder var menu: () -> MenuButton
    @ViewBuilder var status: () -> Status
    @ViewBuilder var turnButtons: () -> TurnButtons
    @ViewBuilder var hand: (_ cardWidth: CGFloat) -> Hand

    /// Room for the arc and the rotated outer cards' lower corners above the safe area.
    private static var handBottomClearance: CGFloat { 18 }
    private static var replayHandBottomClearance: CGFloat { 10 }
    /// Room for "Your turn", the plays left and the status line.
    private static var statusWidth: CGFloat { 220 }
    private static var turnButtonsWidth: CGFloat { 148 }

    /// 128 pt on a Pro Max, a little less on smaller phones.
    static func handCardWidth(height: CGFloat) -> CGFloat {
        max(48, min(128, (height * 0.27).rounded(), ((height - 96) * 0.36).rounded()))
    }

    /// Two rows of replay controls sit above the table, so the hand gives up height until the
    /// rivals (66), your sets (122) and whole cards all fit. Nothing in a replay's hand is played.
    static func replayHandCardWidth(height: CGFloat) -> CGFloat {
        min(handCardWidth(height: height), max(44, ((height - 318) / CardView.aspect).rounded(.down)))
    }

    private var bottomPlayer: PlayerState? { session.viewer ?? session.game?.players.first }

    /// Everyone else in turn order after you, so the next player is on the left.
    private var opponents: [PlayerState] {
        guard let game = session.game, let bottom = bottomPlayer,
              let start = game.players.firstIndex(where: { $0.id == bottom.id }) else { return [] }
        return (1..<game.players.count).map { game.players[(start + $0) % game.players.count] }
    }

    private var needed: Int { session.game.map { Engine.ruleset($0).winCompleteSets } ?? 3 }
    private func score(for player: PlayerState) -> TableScoreboard.Score? {
        guard ReleaseExperience.tableScoreboard else { return nil }
        let finished = session.game.map { Engine.isGameOver($0).done } ?? false
        return TableScoreboard.Score(player, variant: session.variant, needed: needed, finished: finished)
    }


    var body: some View {
        GeometryReader { proxy in
            let replay = session.isReplay && extras != nil
            let handWidth = replay
                ? Self.replayHandCardWidth(height: proxy.size.height)
                : Self.handCardWidth(height: proxy.size.height)
            VStack(spacing: 6) {
                if let extras { extras }
                HStack(alignment: .top, spacing: 6) {
                    menu()
                    opponentStrip
                    status()
                        .frame(width: Self.statusWidth)
                }
                .fixedSize(horizontal: false, vertical: true)

                HStack(alignment: .bottom, spacing: 10) {
                    CentrePiles(session: session, ui: ui, scale: max(handWidth / 112, replay ? 0.8 : 0), accent: accent)
                        .frame(maxHeight: .infinity)
                    if let player = bottomPlayer { board(player) }
                    if showsTurnButtons {
                        turnButtons()
                            .frame(width: Self.turnButtonsWidth)
                    }
                }
                .frame(maxHeight: .infinity)

                hand(handWidth)
                    .padding(.bottom, replay ? Self.replayHandBottomClearance : Self.handBottomClearance)
            }
            .frame(width: proxy.size.width, height: proxy.size.height, alignment: .top)
        }
    }

    // MARK: Opponents

    private var rentPayers: [PlayerId: TableRentFlow.SeatChoice]? {
        TableRentFlow.choices(session, enabled: ReleaseExperience.rentFlow)
    }

    private var opponentStrip: some View {
        HStack(alignment: .top, spacing: 6) {
            ForEach(opponents, id: \.id) { player in
                let payer = rentPayers?[player.id]
                OpponentSummary(
                    player: player,
                    variant: session.variant,
                    isPrompted: session.prompt?.playerId == player.id,
                    isCurrent: session.game.map { $0.players[$0.currentPlayerIndex].id == player.id } ?? false,
                    needed: needed,
                    connection: (session as? OnlineMatch)?.view?.players.first { $0.id == player.id },
                    botPlaying: session.botSeatIds.contains(player.id),
                    compact: true,
                    scoreboard: score(for: player),
                    rentChoice: payer
                ) {
                    if let payer {
                        actions.perform(payer.action.action)
                    } else {
                        ui.inspectedOpponent = player.id
                    }
                }
                .frame(maxWidth: 230, maxHeight: .infinity, alignment: .top)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityIdentifier("table.opponents")
    }

    // MARK: You

    private func board(_ player: PlayerState) -> some View {
        let lanes = BoardLane.lanes(for: player, variant: session.variant)
        let isViewer = player.id == session.viewerId
        // Cards stay one size until a set grows past two, so the table doesn't jump much.
        let tallest = CGFloat(max(lanes.map(\.entries.count).max() ?? 1, 1))
        return VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 8) {
                Text(isViewer ? "Your table" : player.name)
                    .font(.caption.weight(.heavy))
                    .foregroundStyle(.white)
                    .lineLimit(1)
                if let score = score(for: player) {
                    TableScoreboard(score: score, showLanes: false)
                } else {
                    SetCountBadge(count: Engine.countCompleteSets(player, session.variant), needed: needed)
                }
                if session.variant == .no_mercy { DebtBadge(player: player) }
            }
            GeometryReader { proxy in
                // A lane is the card plus each card's revealed band, plus its label.
                // A replay has less height, so a covered card shows just its name band.
                let band: CGFloat = session.isReplay ? 0.3 : 0.46
                let smallest: CGFloat = session.isReplay ? 18 : 36
                let cardWidth = min(70, max(smallest, (proxy.size.height - 28) / (CardView.aspect + band * (tallest - 1))))
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(alignment: .top, spacing: 10) {
                        BankStack(
                            cards: player.bank,
                            variant: session.variant,
                            cardWidth: cardWidth,
                            space: space,
                            onOpen: isViewer ? { ui.showBank = true } : nil
                        )
                        ForEach(lanes) { lane in
                            SetLane(lane: lane, variant: session.variant, cardWidth: cardWidth, band: band, space: space) { cardId in
                                if isViewer { actions.tapBoardCard(cardId, in: lane.color) }
                            }
                            .rentSourceOutline(ReleaseExperience.rentFlow && !session.isReplay
                                && TableRentFlow.pending(session.game?.pending)?.isSource(player, lane, session.variant) == true)
                        }
                    }
                    .padding(.horizontal, 2)
                    .padding(.vertical, 2)
                }
                .scrollBounceBehavior(.basedOnSize)
                .overlay {
                    if lanes.isEmpty && player.bank.isEmpty {
                        Text("Your Bank and properties go here.")
                            .font(.footnote.weight(.medium))
                            .foregroundStyle(.white)
                            .multilineTextAlignment(.center)
                            .padding(.leading, cardWidth + 12)
                            .padding(.trailing, 8)
                            .allowsHitTesting(false)
                    }
                }
            }
        }
        .padding(8)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background {
            let shape = RoundedRectangle(cornerRadius: 18, style: .continuous)
            shape.fill(LinearGradient(colors: app.preferences.tableStyle.feltColors, startPoint: .bottomLeading, endPoint: .topTrailing))
                .overlay(alignment: .bottomTrailing) {
                    if !app.preferences.tableStyle.circuit.isChristmas {
                        Image("ExchangeSkyline").resizable().scaledToFit()
                            .frame(maxWidth: 320, maxHeight: 80)
                            .opacity(0.13)
                            .accessibilityHidden(true)
                    }
                }
                .clipShape(shape)
                .overlay(shape.strokeBorder(isViewer && session.isViewersPrompt ? accent : Palette.mint.opacity(0.45), lineWidth: 1))
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("table.board")
    }
}

/// Which way the phone may turn. Menus stay upright; the table turns sideways while it's
/// on screen, unless the Landscape Table setting is off. iPad turns freely throughout.
@MainActor
enum OrientationLock {
    private static var isPhone: Bool { UIDevice.current.userInterfaceIdiom == .phone }
    private(set) static var mask: UIInterfaceOrientationMask = UIDevice.current.userInterfaceIdiom == .phone ? .portrait : .all

    /// A replay opens a second table over the first, so count them.
    private static var openTables = 0
    private static var landscapeTable = true

    static func tableAppeared(landscape: Bool) {
        openTables += 1
        landscapeTable = landscape
        apply()
    }

    static func tableDisappeared() {
        openTables = max(0, openTables - 1)
        apply()
    }

    static func setLandscapeTable(_ landscape: Bool) {
        landscapeTable = landscape
        apply()
    }

    private static func apply() {
        guard isPhone else { return }
        let next: UIInterfaceOrientationMask = openTables > 0 && landscapeTable ? .landscape : .portrait
        guard next != mask else { return }
        mask = next
        for scene in UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }) {
            // Every window, not just the key one: the report overlay sits above the app.
            for window in scene.windows {
                var controller = window.rootViewController
                while let current = controller {
                    current.setNeedsUpdateOfSupportedInterfaceOrientations()
                    controller = current.presentedViewController
                }
            }
            scene.requestGeometryUpdate(.iOS(interfaceOrientations: next))
        }
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask {
        MainActor.assumeIsolated { OrientationLock.mask }
    }
}
