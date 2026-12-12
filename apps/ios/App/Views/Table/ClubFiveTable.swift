#if DEBUG && targetEnvironment(simulator)
import DealEngine
import SwiftUI

/// A native design trial, scoped to the isolated five-seat practice game.
/// The actual hand, turn prompt, rules, bank, inspectors and action dispatch stay in TableView.
struct ClubFiveTable<MenuButton: View, Hand: View>: View {
    @Environment(AppModel.self) private var app
    var session: any TableSession
    var actions: TableActions
    var ui: TableUI
    var game: GameState
    var viewer: PlayerState
    var title: String
    var status: String
    var formula: String?
    var event: String?
    var chooser: ChooserContent?
    var action: LegalAction?
    var endTurnLabel: String
    @ViewBuilder var menu: () -> MenuButton
    @ViewBuilder var hand: (CGFloat) -> Hand

    @State private var selected: PlayerId?
    @State private var openLane: BoardLane?
    private let cream = Color(hex: 0xFFF7E7)
    private let ink = Color(hex: 0x133F31)
    private let gold = Color(hex: 0xF7CB71)
    private var lightFelt: Bool { app.preferences.tableStyle == .premium_tabletop }
    private var feltInk: Color { lightFelt ? ink : cream }
    private var feltColors: [Color] {
        lightFelt ? [Color(hex: 0xD7E6CD), Color(hex: 0xA9C6AB)] : app.preferences.tableStyle.feltColors
    }
    private var goal: Int { Engine.ruleset(game).winCompleteSets }
    private var rivals: [PlayerState] { game.players.filter { $0.id != viewer.id } }
    private var focused: PlayerState? {
        chooser == nil ? rivals.first { $0.id == selected } : nil
    }

    var body: some View {
        GeometryReader { geo in
            let width = geo.size.width
            let handWidth = min(93, geo.size.height * 0.215, (width - 44) / 7)
            let dockWidth = min(210, max(163, width * 0.245))
            VStack(spacing: 6) {
                header
                HStack(spacing: 11) {
                    VStack(spacing: 5) {
                        HStack(spacing: 6) {
                            ForEach(rivals, id: \.id) { rival in
                                rivalSeat(rival)
                            }
                        }
                        .accessibilityIdentifier("club.opponents")
                        HStack(spacing: 7) {
                            deeds(focused ?? viewer)
                            piles
                        }
                        .frame(maxHeight: .infinity)
                    }
                    .frame(maxWidth: .infinity)
                    dock
                        .frame(width: dockWidth)
                }
                .padding(.horizontal, 6)
                .frame(maxHeight: .infinity)
                hand(handWidth)
                    .allowsHitTesting(chooser == nil)
                    .padding(.bottom, 10)
            }
            .frame(width: geo.size.width, height: geo.size.height)
            .background {
                LinearGradient(colors: feltColors,
                               startPoint: .topLeading, endPoint: .bottomTrailing)
                    .overlay {
                        Canvas { context, size in
                            for (x, y) in [(0.10, 0.08), (0.88, 0.90)] {
                                for step in 0..<32 {
                                    var layer = context
                                    layer.translateBy(x: size.width * x, y: size.height * y)
                                    layer.rotate(by: .degrees(Double(step) * 5.625))
                                    let rect = CGRect(x: -205, y: -106, width: 410, height: 212)
                                    layer.stroke(Path(ellipseIn: rect), with: .color(feltInk.opacity(0.09)), lineWidth: 0.85)
                                }
                            }
                        }.allowsHitTesting(false)
                    }
                    .ignoresSafeArea()
            }
        }
        .onChange(of: game.updatedAt) { _, _ in selected = nil }
        .onChange(of: ui.chooser?.id) { _, _ in selected = nil }
        .sheet(item: $openLane) { lane in
            VStack(spacing: 12) {
                Text(lane.color.label).font(.headline)
                ScrollView(.horizontal) {
                    HStack(spacing: 12) {
                        ForEach(lane.entries, id: \.cardId) { entry in
                            Button {
                                openLane = nil
                                actions.tapBoardCard(entry.cardId, in: lane.color)
                            } label: {
                                CardView(cardId: entry.cardId, variant: .classic, width: 96)
                            }
                        }
                    }
                    .padding()
                }
                Button("Back to table") { openLane = nil }
            }
        }
    }

    private var header: some View {
        HStack(spacing: 12) {
            menu().background(ink, in: Circle()).padding(.leading, 5)
            Button { ui.showLog = true } label: {
                HStack(spacing: 12) {
                    Text("TURN \(game.turnCount)")
                        .font(.system(size: 11, weight: .bold, design: .rounded))
                        .padding(.horizontal, 8).padding(.vertical, 4)
                        .overlay(Capsule().stroke(ink.opacity(0.3)))
                    Text(title).font(.system(size: 21, weight: .bold, design: .serif))
                    HStack(spacing: 4) {
                        ForEach(0..<Engine.ruleset(game).maxPlaysPerTurn, id: \.self) { index in
                            Circle().fill(index < game.turn.playsUsed ? Color.clear : ink)
                                .stroke(ink, lineWidth: 0.7).frame(width: 9, height: 9)
                        }
                    }
                    Text(status).font(.system(size: 13, weight: .bold))
                    if let formula {
                        Text(formula).foregroundStyle(Color(hex: 0x772B0D)).font(.system(size: 13, weight: .heavy))
                    }
                    if let event { Text(event).font(.system(size: 12, weight: .medium)).layoutPriority(-1) }
                    Spacer(minLength: 0)
                }.frame(minHeight: 44).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
        .lineLimit(1).minimumScaleFactor(0.8).foregroundStyle(ink)
        .frame(height: 51)
        .background(cream.ignoresSafeArea(edges: [.top, .horizontal]))
    }

    private func score(_ player: PlayerState) -> TableScoreboard.Score {
        TableScoreboard.Score(player, variant: .classic, needed: goal, finished: false)
    }

    private func rivalSeat(_ player: PlayerState) -> some View {
        let stats = score(player)
        let active = session.prompt?.playerId == player.id
        let inspecting = focused?.id == player.id
        let payer = TableRentFlow.choices(session, enabled: true)?[player.id]
        return Button {
            if let payer { actions.perform(payer.action.action) }
            else { selected = inspecting ? nil : player.id }
        } label: {
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 3) {
                    if active { Image(systemName: "play.fill").font(.caption2) }
                    Text(player.name)
                    Spacer(minLength: 0)
                    Text("$\(stats.bank)")
                }
                .font(.system(size: 16, weight: .bold, design: .serif))
                Text(payer?.label ?? "\(stats.complete)/\(goal) sets · \(player.hand.count) cards")
                    .font(.system(size: 11, weight: .semibold))
                HStack(spacing: 2) {
                    ForEach(stats.lanes.prefix(stats.lanes.count > 7 ? 6 : 7)) { lane in
                        VStack(spacing: 0) {
                            Rectangle().fill(lane.board.color.tint).frame(height: 7)
                            Text(lane.board.isComplete ? "✓" : "\(lane.count)/\(lane.required)")
                                .font(.system(size: 10, weight: .heavy, design: .rounded))
                                .foregroundStyle(lane.board.isComplete ? cream : ink)
                                .frame(maxWidth: .infinity, minHeight: 15)
                                .background(lane.board.isComplete ? ink : Color.white)
                        }
                        .frame(maxWidth: 28)
                        .clipShape(RoundedRectangle(cornerRadius: 3))
                        .shadow(color: ink.opacity(0.24), radius: 0.7, y: 1)
                    }
                    if stats.lanes.count > 7 { Text("+\(stats.lanes.count - 6)").font(.caption2.bold()) }
                    if stats.lanes.isEmpty { Text("No deeds").font(.caption2).frame(height: 22) }
                }
            }
            .lineLimit(1).minimumScaleFactor(0.74)
            .padding(7).frame(maxWidth: .infinity, alignment: .leading)
            .foregroundStyle(active ? cream : ink)
            .background(active ? ink : cream.opacity(0.94), in: RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(active ? gold : ink.opacity(inspecting ? 1 : 0.12), lineWidth: inspecting || active ? 3 : 1))
            .shadow(color: ink.opacity(0.16), radius: 1, y: 2)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(player.name). \(stats.spoken(showLanes: true))")
        .accessibilityIdentifier("club.seat.\(player.id)")
    }

    private func deeds(_ player: PlayerState) -> some View {
        let mine = player.id == viewer.id
        let stats = score(player)
        return HStack(spacing: 5) {
            if mine {
                Button { ui.showBank = true } label: {
                    HStack(spacing: 8) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("You").font(.system(size: 18, weight: .bold, design: .serif))
                            Text("\(stats.complete)/\(goal) sets · \(player.hand.count) cards")
                                .font(.system(size: 10, weight: .semibold))
                        }
                        VStack(spacing: 0) {
                            Text("BANK").font(.system(size: 10, weight: .bold))
                            Text("$\(stats.bank)").font(.system(size: 19, weight: .bold, design: .serif))
                        }.frame(minWidth: 44)
                    }
                    .frame(minHeight: 44)
                }
                .foregroundStyle(feltInk)
                .accessibilityIdentifier("club.bank.\(stats.bank)")
            } else {
                Button { selected = nil } label: {
                    VStack(spacing: 3) {
                        Image(systemName: "chevron.left")
                        Text("You").font(.caption2.bold())
                    }
                    .frame(width: 44, height: 50).background(ink, in: RoundedRectangle(cornerRadius: 8)).foregroundStyle(cream)
                }
                .accessibilityIdentifier("club.back")
            }
            GeometryReader { geo in
                let count = CGFloat(max(1, stats.lanes.count))
                let cardWidth = min(77, max(52, (geo.size.width + 5) / count - 5))
                ScrollView(.horizontal) {
                    HStack(spacing: 5) {
                        ForEach(stats.lanes) { lane in
                            deed(lane, player: player, width: cardWidth)
                        }
                    }
                    .padding(.vertical, 4)
                }
                .scrollBounceBehavior(.basedOnSize)
            }.frame(height: 64)
        }
        .buttonStyle(.plain).foregroundStyle(ink).lineLimit(1).minimumScaleFactor(0.75)
    }

    private func deed(_ lane: TableScoreboard.Score.Lane, player: PlayerState, width: CGFloat) -> some View {
        let color = lane.board.color
        var individual = player
        individual.properties[color] = lane.board.entries
        let rent = Engine.getRentAmount(individual, color, .classic)
        return Button {
            if player.id == viewer.id { openLane = lane.board }
            else { ui.inspectedOpponent = player.id }
        } label: {
            VStack(spacing: 0) {
                Text(color.label).font(.system(size: 11, weight: .black, design: .rounded))
                    .foregroundStyle(color.onTint).frame(maxWidth: .infinity, minHeight: 21).background(color.tint)
                HStack(spacing: 2) {
                    Text("$\(rent)").font(.system(size: 17, weight: .bold, design: .serif))
                    Spacer(minLength: 0)
                    Text(lane.board.isComplete ? "✓" : "\(lane.count)/\(lane.required)")
                        .font(.system(size: 11, weight: .heavy, design: .rounded))
                }.padding(.horizontal, 5).frame(height: 28)
            }
            .frame(width: width).background(cream).clipShape(RoundedRectangle(cornerRadius: 5))
            .shadow(color: ink.opacity(0.55), radius: 0, y: 1)
            .shadow(color: cream, radius: 0, y: 2)
            .shadow(color: ink.opacity(0.28), radius: 1, y: 4)
        }
        .accessibilityLabel("\(lane.detail). Rent $\(rent)")
        .accessibilityIdentifier("club.deed.\(player.id).\(lane.id)")
    }

    private var piles: some View {
        Button { ui.showDiscards = true } label: {
            HStack(spacing: 5) {
                VStack(spacing: 3) {
                    CardBack(width: 37).clipShape(RoundedRectangle(cornerRadius: 4))
                    Text("Draw \(game.drawPile.count)")
                }
                VStack(spacing: 3) {
                    if let card = game.discardPile.last { CardView(cardId: card, variant: .classic, width: 37) }
                    else { RoundedRectangle(cornerRadius: 4).strokeBorder(feltInk.opacity(0.4), style: StrokeStyle(lineWidth: 1, dash: [3, 3])).frame(width: 37, height: 37 * CardView.aspect) }
                    Text("Discard")
                }
            }.font(.system(size: 10, weight: .bold)).foregroundStyle(feltInk)
        }.buttonStyle(.plain)
    }

    private var dock: some View {
        VStack(spacing: 6) {
            if let chooser {
                HStack {
                    Text(chooser.title).font(.system(size: 18, weight: .bold, design: .serif))
                    Spacer(minLength: 0)
                    Button { ui.clearSelection() } label: {
                        Image(systemName: "xmark").frame(width: 44, height: 44)
                    }.accessibilityLabel("Cancel")
                }
                ForEach(chooser.options) { option in
                    choice(option)
                }
            } else {
                Text("CLASSIC · \(goal) SETS TO WIN").font(.system(size: 10, weight: .bold)).tracking(0.6)
                Text(formula ?? (action?.action.type == .pass_turn ? "Choose a card" : status))
                    .font(.system(size: 18, weight: .bold, design: .serif))
                if session.canUndo {
                    HStack {
                        Button { session.undo() } label: { Image(systemName: "arrow.uturn.backward").frame(width: 44, height: 44) }.accessibilityLabel("Undo")
                        Button { session.resetTurn() } label: { Image(systemName: "arrow.counterclockwise").frame(width: 44, height: 44) }.accessibilityLabel("Reset turn")
                    }
                }
                if let action {
                    let draw = action.action.type == .draw_cards
                    Button { actions.perform(action.action) } label: {
                        Label(draw ? "Draw" : endTurnLabel, systemImage: draw ? "arrow.down" : "checkmark")
                            .font(.subheadline.bold()).frame(maxWidth: .infinity, minHeight: 44)
                            .foregroundStyle(cream).background(ink, in: RoundedRectangle(cornerRadius: 6))
                    }.accessibilityIdentifier(draw ? "action.draw" : "action.pass")
                }
            }
        }
        .buttonStyle(.plain).foregroundStyle(ink).lineLimit(2).minimumScaleFactor(0.8)
        .padding(9).frame(maxWidth: .infinity)
        .background(cream, in: RoundedRectangle(cornerRadius: 10))
        .shadow(color: ink.opacity(0.23), radius: 3, y: 3)
    }

    private func choice(_ option: CardOption) -> some View {
        let bank = option.legal.action.type == .play_to_bank
        let quote = actions.rentQuote(option)
        return Button { actions.perform(option.legal.action) } label: {
            VStack(spacing: 3) {
                if let quote, let color = option.legal.action.color {
                    Text("Charge \(color.label) rent")
                    Text("$\(quote.amount / max(1, quote.multiplier)) × \(quote.multiplier) = $\(quote.amount) each")
                        .font(.system(size: 13, weight: .bold, design: .rounded))
                        .foregroundStyle(gold)
                } else {
                    Text(option.label)
                }
            }
            .font(.system(size: 14, weight: .bold)).frame(maxWidth: .infinity, minHeight: 44)
            .foregroundStyle(bank ? ink : cream)
            .background(bank ? Color.clear : ink, in: RoundedRectangle(cornerRadius: 6))
            .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(ink.opacity(0.25)))
        }
        .accessibilityIdentifier(bank ? "club.bankAction" : "club.play.\(option.id)")
    }
}
#endif
