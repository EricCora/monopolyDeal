import DealEngine
import DealStats
import SwiftUI

/// A public scoreboard and private hand for live, landscape phone matches.
/// The actual hand, turn prompt, rules, bank, inspectors and action dispatch stay in TableView.
struct CircuitTable<MenuButton: View, Hand: View>: View {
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
    var extras: AnyView?
    var goalLabel: String?
    var coach: () -> Void
    /// A set just completed, whose tile glows.
    var glow: CardFeedbackCue?
    @ViewBuilder var menu: () -> MenuButton
    @ViewBuilder var hand: (CGFloat) -> Hand

    @State private var selected: PlayerId?
    @State private var openLane: BoardLane?
    @State private var travel = CardTravel()
    @Environment(\.colorSchemeContrast) private var contrast
    private var palette: CircuitPalette { app.preferences.tableStyle.circuit }
    private let cream = Color(hex: 0xFFF9EC)
    private let ink = Color(hex: 0x172B33)
    private var feltColors: [Color] {
        [palette.background, palette.night]
    }
    private var goal: Int { Engine.ruleset(game).winCompleteSets }
    private var rivals: [PlayerState] {
        guard let start = game.players.firstIndex(where: { $0.id == viewer.id }) else { return [] }
        return (1..<game.players.count).map { game.players[(start + $0) % game.players.count] }
    }
    private var focused: PlayerState? {
        chooser == nil ? rivals.first { $0.id == selected } : nil
    }

    var body: some View {
        GeometryReader { geo in
            let width = geo.size.width
            let reserved: CGFloat = extras == nil ? 239 : 283
            let handWidth = min(92, geo.size.height * 0.214, (width - 44) / 7,
                                max(45, (geo.size.height - reserved) / CardView.aspect))
            let dockWidth = min(225, max(164, width * 0.248))
            VStack(spacing: 5) {
                if let extras { extras.padding(.horizontal, 6) }
                header
                HStack(spacing: 11) {
                    VStack(spacing: 0) {
                        HStack(spacing: 2) {
                            ForEach(rivals, id: \.id) { rival in
                                rivalSeat(rival)
                            }
                        }
                        .accessibilityElement(children: .contain)
                        .accessibilityIdentifier("table.opponents")
                        Rectangle().fill(palette.isChristmas ? palette.accent.opacity(0.65) : palette.secondary.opacity(0.22))
                            .frame(height: 1)
                        HStack(spacing: 7) {
                            deeds(focused ?? viewer)
                            piles
                        }
                        .padding(.horizontal, 8)
                        .frame(maxHeight: .infinity)
                        .background {
                            LinearGradient(colors: [palette.highlight, palette.field], startPoint: .leading, endPoint: .trailing)
                                .opacity(palette.isChristmas && contrast != .increased ? 0.55 : 1)
                        }
                    }
                    .frame(maxWidth: .infinity)
                    .background(palette.night.opacity(palette.isChristmas && contrast != .increased ? 0.18 : 1))
                    .clipShape(RoundedRectangle(cornerRadius: 15))
                    .overlay(RoundedRectangle(cornerRadius: 15)
                        .strokeBorder(palette.isChristmas ? palette.accent.opacity(0.48) : palette.secondary.opacity(0.15)))
                    .overlay {
                        // A tap on the board dismisses only an uncommitted preview.
                        // Never mask a requested payer or a follow-up selection.
                        if chooser?.fromHand == true && game.pending == nil {
                            Color.clear.contentShape(Rectangle())
                                .onTapGesture { ui.dismissHandPreview() }
                                .accessibilityHidden(true)
                        }
                    }
                    ViewThatFits(in: .vertical) {
                        dock.fixedSize(horizontal: false, vertical: true)
                        ScrollView { dock }
                            .scrollBounceBehavior(.basedOnSize)
                            .scrollIndicatorsFlash(onAppear: true)
                            .safeAreaInset(edge: .bottom, spacing: 0) {
                                if let chooser, chooser.options.count > 2 {
                                    Label("\(chooser.options.count) choices · scroll", systemImage: "arrow.up.arrow.down")
                                        .font(.caption2.weight(.semibold))
                                        .foregroundStyle(palette.secondary)
                                        .frame(maxWidth: .infinity, minHeight: 18)
                                        .background(palette.night)
                                        .allowsHitTesting(false)
                                        .accessibilityIdentifier("chooser.scroll")
                                }
                            }
                    }
                    .id(chooser?.id) // A new card always starts at its first option.
                    .frame(width: dockWidth)
                    .overlay(alignment: .topTrailing) {
                        if let hint = ui.coach {
                            CoachBubble(hint: hint) { ui.coach = nil }.frame(width: 285)
                        }
                    }
                }
                .padding(.horizontal, 6)
                .frame(maxHeight: .infinity)
                hand(handWidth)
                    .environment(\.cardTravel, travel)
                    .allowsHitTesting(chooser == nil || chooser?.fromHand == true)
                    .overlay(alignment: .top) {
                        // A refusal sits right above the card that was refused: it hangs
                        // from the bottom of a line of no height along the hand's top.
                        Color.clear.frame(height: 0).overlay(alignment: .bottom) {
                            if let notice = ui.notice {
                                TableNotice(notice: notice, ui: ui).padding(.bottom, 4)
                            }
                        }
                    }
                    .zIndex(1)
                    .padding(.bottom, 18)
            }
            .frame(width: geo.size.width, height: geo.size.height)
            .overlay { CardTravelLayer(travel: travel, variant: session.variant, viewer: viewer.id) }
            .coordinateSpace(.named(CardTravel.space))
            .background {
                // The seasonal sky already lives underneath this entire table.
                if !palette.isChristmas {
                    LinearGradient(colors: feltColors, startPoint: .topLeading, endPoint: .bottomTrailing)
                        .ignoresSafeArea()
                }
            }
        }
        .onChange(of: CardFeedbackCue.Stamp(game), initial: true) { travel.follow(game, viewer: viewer.id) }
        .onChange(of: game.updatedAt) { _, _ in
            ui.dismissHandPreview()
            selected = nil
            openLane = nil
        }
        .onChange(of: session.viewerId) { _, _ in
            travel.follow(game, viewer: viewer.id)
            ui.dismissHandPreview()
            selected = nil
            openLane = nil
        }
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
                                CardView(cardId: entry.cardId, variant: session.variant, width: 96)
                            }
                        }
                    }
                    .padding()
                }
                Button { openLane = nil } label: {
                    Text("Back to table").frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
                }
            }
        }
    }

    private var header: some View {
        HStack(spacing: 12) {
            menu().padding(.leading, 4)
            if (session as? LocalMatch)?.isRetry == true {
                Text("PRACTICE")
                    .font(.system(size: 11, weight: .black, design: .rounded))
                    .tracking(0.6).fixedSize().foregroundStyle(palette.night)
                    .padding(.horizontal, 9).padding(.vertical, 5)
                    .background(palette.accent, in: Capsule())
                    .accessibilityIdentifier("practice.badge")
            }
            Button { ui.showLog = true } label: {
                HStack(spacing: 10) {
                    Text("TURN \(game.turnCount)")
                        .font(.system(size: 11, weight: .bold, design: .rounded))
                        .foregroundStyle(palette.secondary)
                    Text(title)
                        .font(.system(size: 20, weight: .heavy, design: .rounded))
                        .foregroundStyle(palette.accent)
                    HStack(spacing: 4) {
                        ForEach(0..<Engine.ruleset(game).maxPlaysPerTurn, id: \.self) { index in
                            RoundedRectangle(cornerRadius: 2)
                                .fill(index < game.turn.playsUsed ? palette.secondary.opacity(0.28) : palette.accent)
                                .frame(width: 8, height: 13)
                        }
                    }
                    if let clock = session.turnClock { TurnClockPill(clock: clock) }
                    // Old and new lines never cross-fade on top of each other.
                    Text(status).font(.system(size: 14, weight: .semibold)).contentTransition(.identity)
                    Spacer(minLength: 0)
                    if let formula {
                        Text(formula).foregroundStyle(palette.caution).font(.system(size: 13, weight: .heavy))
                            .contentTransition(.identity)
                    } else if let event {
                        Text(event).font(.system(size: 12, weight: .medium))
                            .foregroundStyle(palette.secondary).layoutPriority(-1).contentTransition(.identity)
                    }
                    Image(systemName: "clock.arrow.circlepath").font(.subheadline.bold())
                }.frame(minHeight: 44).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("table.status")
        }
        .lineLimit(1).minimumScaleFactor(0.8).foregroundStyle(palette.text)
        .frame(height: 46)
        .background {
            if palette.isChristmas {
                RoundedRectangle(cornerRadius: 14).fill(palette.night.opacity(0.76))
            }
        }
    }

    private func score(_ player: PlayerState) -> TableScoreboard.Score {
        TableScoreboard.Score(player, variant: session.variant, needed: goal, finished: false)
    }

    private func rivalSeat(_ player: PlayerState) -> some View {
        let stats = score(player)
        let active = (session.prompt?.playerId ?? game.players[game.currentPlayerIndex].id) == player.id
        let automated = session.botSeatIds.contains(player.id)
        let disconnected = (session as? OnlineMatch)?.view?.players.first { $0.id == player.id }?.connected == false
        let inspecting = focused?.id == player.id
        let payer = TableRentFlow.choices(session, enabled: true)?[player.id]
        return Button {
            if let payer { actions.perform(payer.action.action) }
            else { selected = inspecting ? nil : player.id }
        } label: {
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 3) {
                    if active { Image(systemName: "play.fill").font(.caption2) }
                    if automated { Image(systemName: "cpu").accessibilityLabel("Bot playing") }
                    else if disconnected { Image(systemName: "wifi.slash").accessibilityLabel("Disconnected") }
                    Text(player.name)
                    Spacer(minLength: 0)
                    Text("$\(stats.bank)").monospacedDigit()
                }
                .font(.system(size: 16, weight: .bold, design: .rounded))
                HStack(spacing: 3) {
                    if let payer {
                        Text("Charge $\(payer.amount)").foregroundStyle(palette.caution)
                    } else {
                        Text("\(stats.complete)/\(goal) sets · \(Wording.cards(player.hand.count))")
                        if stats.nearWin {
                            Text("1 away")
                                .font(.system(size: 10, weight: .black, design: .rounded))
                                .foregroundStyle(palette.night)
                                .padding(.horizontal, 4)
                                .padding(.vertical, 1)
                                .background(palette.accent, in: RoundedRectangle(cornerRadius: 4))
                        }
                        if session.variant == .no_mercy { DebtBadge(player: player) }
                    }
                }
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(palette.secondary)
                HStack(spacing: 2) {
                    ForEach(stats.lanes.prefix(stats.lanes.count > 7 ? 6 : 7)) { lane in
                        VStack(spacing: 0) {
                            Rectangle().fill(lane.board.color.tint).frame(height: 7)
                            Text(lane.board.isComplete ? "✓" : lane.needsMatching ? "+1" : "\(lane.count)/\(lane.required)")
                                .font(.system(size: 10, weight: .heavy, design: .rounded))
                                .foregroundStyle(lane.board.isComplete ? palette.night : palette.text)
                                .frame(maxWidth: .infinity, minHeight: 15)
                                .background(lane.board.isComplete ? palette.accent : palette.night.opacity(0.7))
                        }
                        .frame(maxWidth: 28)
                        .clipShape(RoundedRectangle(cornerRadius: 3))
                        .shadow(color: ink.opacity(0.24), radius: 0.7, y: 1)
                    }
                    if stats.lanes.count > 7 { Text("+\(stats.lanes.count - 6)").font(.caption2.bold()) }
                    if stats.lanes.isEmpty { Text("No properties").font(.caption2).frame(height: 22) }
                }
            }
            .lineLimit(1).minimumScaleFactor(0.74)
            .padding(7).frame(maxWidth: .infinity, alignment: .leading)
            .foregroundStyle(active ? palette.caution : palette.text)
            .background(active || inspecting ? palette.highlight : palette.seat)
            .overlay(alignment: .bottom) {
                if active || inspecting {
                    Rectangle().fill(active ? palette.caution : palette.accent).frame(height: 3)
                }
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(payer?.label ?? "\(player.name). \(automated ? "Bot playing" : disconnected ? "Disconnected" : ""). \(stats.spoken(showLanes: true))")
        .accessibilityHint(payer == nil ? "Show their properties" : "Choose this player to pay rent")
        .accessibilityIdentifier(payer?.identifier ?? "circuit.seat.\(player.id)")
        .travelSpot("seat:\(player.id)", in: travel)
    }

    private func bank(total: Int) -> some View {
        VStack(spacing: 0) {
            Text("BANK").font(.system(size: 10, weight: .bold)).foregroundStyle(palette.secondary)
            Text("$\(total)").font(.system(size: 19, weight: .bold, design: .rounded))
        }
        .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
    }

    private func deeds(_ player: PlayerState) -> some View {
        let mine = player.id == viewer.id
        let stats = score(player)
        // Six or more sets stack You over the Bank, leaving the sets more width.
        let identity = stats.lanes.count >= 6 ? AnyLayout(VStackLayout(spacing: 0)) : AnyLayout(HStackLayout(spacing: 8))
        return HStack(spacing: 5) {
            if mine {
                identity {
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(spacing: 3) {
                            Text("You").font(.system(size: 18, weight: .heavy, design: .rounded)).foregroundStyle(palette.accent)
                            if palette.isChristmas && contrast != .increased {
                                ChristmasScore(count: stats.complete, goal: goal, size: min(16, 48 / CGFloat(max(goal, 1))))
                            }
                            if session.variant == .no_mercy { DebtBadge(player: player) }
                        }
                        Text("\(stats.complete)/\(goal) sets · \(Wording.cards(player.hand.count))")
                            .font(.system(size: 10, weight: .semibold))
                    }
                    Group {
                        if player.bank.isEmpty {
                            bank(total: 0)
                        } else {
                            Button { ui.showBank = true } label: { bank(total: stats.bank) }
                                .accessibilityLabel("Bank, \(stats.bank) \(stats.bank == 1 ? "dollar" : "dollars")")
                                .accessibilityIdentifier("table.bank")
                        }
                    }
                    .travelSpot("bank:\(player.id)", in: travel)
                }
                .foregroundStyle(palette.text)
            } else {
                Button { selected = nil } label: {
                    VStack(spacing: 3) {
                        Image(systemName: "chevron.left")
                        Text("You").font(.caption2.bold())
                    }
                    .frame(width: 44, height: 50).background(palette.night, in: RoundedRectangle(cornerRadius: 8)).foregroundStyle(palette.accent)
                }
                .accessibilityIdentifier("circuit.back")
            }
            OwnSetsRail(items: stats.lanes,
                        emptyText: mine ? "Your properties go here" : "No properties yet",
                        emptyColor: palette.secondary) { lane, width, compact in
                deed(lane, player: player, width: width, compact: compact)
            }
        }
        .buttonStyle(.plain).foregroundStyle(ink).lineLimit(1).minimumScaleFactor(0.75)
    }

    private func deed(_ lane: TableScoreboard.Score.Lane, player: PlayerState, width: CGFloat, compact: Bool) -> some View {
        let color = lane.board.color
        var individual = player
        individual.properties[color] = lane.board.entries
        let rent = Engine.getRentAmount(individual, color, session.variant)
        let glowing = glow?.ownerId == player.id && glow?.color == color && lane.board.isComplete
        return Button {
            if player.id == viewer.id { openLane = lane.board }
            else { ui.inspectedOpponent = player.id }
        } label: {
            VStack(spacing: 0) {
                Text(color.label).font(.system(size: 11, weight: .black, design: .rounded))
                    .foregroundStyle(color.onTint).frame(maxWidth: .infinity, minHeight: compact ? 19 : 21).background(color.tint)
                HStack(spacing: 2) {
                    // The rent is never shortened; the progress beside it gives way.
                    Text("$\(rent)").font(.system(size: 17, weight: .heavy, design: .rounded))
                        .fixedSize().layoutPriority(1)
                    Spacer(minLength: 0)
                    Text(lane.board.isComplete ? "✓" : lane.needsMatching ? "+1" : "\(lane.count)/\(lane.required)")
                        .font(.system(size: 11, weight: .heavy, design: .rounded))
                }.padding(.horizontal, 4).frame(height: compact ? 27 : 28)
            }
            .frame(width: width).background(cream).clipShape(RoundedRectangle(cornerRadius: 5))
            .shadow(color: ink.opacity(0.55), radius: 0, y: 1)
            .shadow(color: cream, radius: 0, y: 2)
            .shadow(color: ink.opacity(0.28), radius: 1, y: 4)
            .overlay(RoundedRectangle(cornerRadius: 5).strokeBorder(Palette.gold, lineWidth: 3).opacity(glowing ? 1 : 0))
            .shadow(color: Palette.gold.opacity(glowing ? 0.95 : 0), radius: 4)
        }
        .accessibilityValue(glowing ? "Just completed" : "")
        .rentSourceOutline(TableRentFlow.pending(game.pending)?.isSource(player, lane.board, session.variant) == true)
        .accessibilityLabel("\(lane.detail). Rent $\(rent)")
        .accessibilityIdentifier("circuit.deed.\(player.id).\(lane.id)")
        .travelSpot("set:\(player.id):\(lane.id)", in: travel)
    }

    private var piles: some View {
        HStack(spacing: 3) {
            VStack(spacing: 3) {
                CardBack(width: 37).clipShape(RoundedRectangle(cornerRadius: 4))
                Text("Draw \(game.drawPile.count)")
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(Wording.cards(game.drawPile.count)) in the deck")
            .accessibilityIdentifier("table.deck")

            Button { ui.showDiscards = true } label: {
                VStack(spacing: 3) {
                    if let card = game.discardPile.last {
                        CardView(cardId: card, variant: session.variant, width: 37)
                            .opacity(travel.hides(card, in: game) ? 0 : 1)
                    }
                    else { RoundedRectangle(cornerRadius: 4).strokeBorder(palette.text.opacity(0.4), style: StrokeStyle(lineWidth: 1, dash: [3, 3])).frame(width: 37, height: 37 * CardView.aspect) }
                    Text("Discard")
                }
                .frame(minWidth: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Discard pile, \(Wording.cards(game.discardPile.count))")
            .accessibilityHint("Shows every discarded card")
            .accessibilityIdentifier("table.discards")
            .travelSpot("discard", in: travel)
        }
        .font(.system(size: 10, weight: .bold))
        .foregroundStyle(palette.text)
    }

    private var playsLeft: Int { Engine.ruleset(game).maxPlaysPerTurn - game.turn.playsUsed }

    private var playsSpent: Bool { session.isViewersPrompt && session.prompt?.kind == .main && playsLeft <= 0 }

    /// "No plays left" or what's still to discard, on the viewer's own turn.
    private var needsHeadline: String? {
        guard session.isViewersPrompt, let kind = session.prompt?.kind, kind == .main || kind == .discard else { return nil }
        let over = kind == .discard ? viewer.hand.count - Engine.ruleset(game).maxHandAtEndTurn : 0
        return TurnCopy.dockHeadline(playsLeft: playsLeft, toDiscard: over, endingTurn: game.turn.endingTurn == true)
    }

    private var dock: some View {
        VStack(spacing: 6) {
            if let chooser, useTargetGrid(chooser) {
                targetGrid(chooser)
            } else if let chooser {
                HStack {
                    Text(chooser.title).font(.system(size: 19, weight: .heavy, design: .rounded))
                    if !chooser.fromHand {
                        Spacer(minLength: 0)
                        Button { ui.clearSelection() } label: {
                            Image(systemName: "xmark").frame(width: 44, height: 44).contentShape(Rectangle())
                        }.accessibilityLabel("Cancel")
                    }
                }
                if let note = chooser.note {
                    Text(note)
                        .font(.system(size: 13, weight: .medium))
                        .lineLimit(nil).fixedSize(horizontal: false, vertical: true)
                        .foregroundStyle(palette.secondary)
                        .accessibilityIdentifier("chooser.note")
                }
                ForEach(Array(chooser.options.enumerated()), id: \.element.id) { index, option in
                    choice(option, for: chooser).accessibilityIdentifier("chooser.\(index)")
                }
            } else {
                Text(goalLabel ?? "\(session.variant.label.uppercased()) · \(goal) SETS TO WIN").font(.system(size: 10, weight: .bold)).tracking(0.6)
                    .foregroundStyle(palette.secondary)
                Text(formula ?? needsHeadline ?? (action?.action.type == .pass_turn ? "Choose a card" : status))
                    .contentTransition(.identity)
                    .font(.system(size: 20, weight: .heavy, design: .rounded))
                    .multilineTextAlignment(.center)
                    .foregroundStyle(formula == nil ? palette.text : palette.caution)
                if session.canUndo || (session.showsCoach && session.isViewersPrompt) {
                    HStack(spacing: 8) {
                        if session.canUndo {
                            Button { session.undo() } label: { Image(systemName: "arrow.uturn.backward").frame(width: 44, height: 44).contentShape(Rectangle()) }
                                .accessibilityLabel("Undo").accessibilityIdentifier("action.undo")
                            Button { session.resetTurn() } label: { Image(systemName: "arrow.counterclockwise").frame(width: 44, height: 44).contentShape(Rectangle()) }
                                .accessibilityLabel("Reset turn").accessibilityIdentifier("action.reset")
                        }
                        if session.showsCoach && session.isViewersPrompt {
                            Button(action: coach) { Image(systemName: "lightbulb.fill").frame(width: 44, height: 44).contentShape(Rectangle()) }
                                .accessibilityLabel("Coach hint").accessibilityIdentifier("action.coach")
                        }
                    }
                    .padding(.bottom, 4)
                }
                if let action {
                    let draw = action.action.type == .draw_cards
                    Button { actions.perform(action.action) } label: {
                        Label(draw ? "Draw" : endTurnLabel, systemImage: draw ? "arrow.down" : "checkmark")
                            .font(.subheadline.bold()).frame(maxWidth: .infinity, minHeight: 44)
                            .foregroundStyle(draw || playsSpent ? palette.night : palette.text)
                            .background(draw || playsSpent ? palette.accent : palette.seat, in: RoundedRectangle(cornerRadius: 10))
                            .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(palette.secondary.opacity(0.3)))
                    }.accessibilityIdentifier(draw ? "action.draw" : "action.pass")
                    .oneGentlePulse(when: !draw && playsSpent)
                }
            }
        }
        .buttonStyle(.plain).foregroundStyle(palette.text).lineLimit(2).minimumScaleFactor(0.8)
        .padding(.horizontal, 3).frame(maxWidth: .infinity)
        .background {
            if palette.isChristmas {
                RoundedRectangle(cornerRadius: 14)
                    .fill(palette.night.opacity(contrast == .increased ? 1 : 0.83))
                    .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(palette.accent.opacity(0.28)))
                    .padding(-4)
            }
        }
    }

    /// A bank choice plus two to four unique, unambiguous targets. Never group
    /// by a display name or synthesize targets from the scoreboard: the room's
    /// action list is authoritative. Other cards keep their full chooser text.
    private func useTargetGrid(_ content: ChooserContent) -> Bool {
        guard content.fromHand, content.note == nil, (3...5).contains(content.options.count),
              content.options.first?.legal.action.type == .play_to_bank else { return false }
        let targets = content.options.dropFirst().compactMap { option -> PlayerId? in
            let action = option.legal.action
            return action.type == .play_action && action.color == nil ? action.targetPlayerId : nil
        }
        return Set(targets).count == content.options.count - 1
    }

    private func targetGrid(_ content: ChooserContent) -> some View {
        VStack(spacing: 4) {
            HStack(spacing: 4) {
                VStack(spacing: 1) {
                    Text(content.title).font(.system(size: 15, weight: .heavy, design: .rounded))
                    Text("Use on…").font(.system(size: 12, weight: .semibold)).foregroundStyle(palette.secondary)
                }
                .frame(maxWidth: .infinity, minHeight: 44)
                choice(content.options[0], for: content, compact: true).accessibilityIdentifier("chooser.0")
            }
            ForEach(Array(stride(from: 1, to: content.options.count, by: 2)), id: \.self) { first in
                HStack(spacing: 4) {
                    ForEach(first..<min(first + 2, content.options.count), id: \.self) { index in
                        choice(content.options[index], for: content, compact: true)
                            .accessibilityIdentifier("chooser.\(index)")
                    }
                }
            }
        }
    }

    private func choice(_ option: CardOption, for chooser: ChooserContent, compact: Bool = false) -> some View {
        let bank = option.legal.action.type == .play_to_bank
        let quote = actions.rentQuote(option)
        let risk = actions.confirmRisky && option.legal.requiresConfirmation == true && !option.hidesRiskBadge
        return Button {
            // Ignore taps racing a card switch, timed turn or incoming room update.
            guard ui.chooser?.id == chooser.id, !session.isPaused, session.isViewersPrompt,
                  session.legalActions.contains(where: { $0.action == option.legal.action }) else { return }
            actions.perform(option.legal.action)
        } label: {
            VStack(spacing: 3) {
                if compact, let target = option.legal.action.targetPlayerId {
                    Text(session.playerName(target))
                        .lineLimit(2)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityLabel(option.label)
                } else if let quote, let color = option.legal.action.color {
                    HStack(spacing: 3) {
                        Text("Charge \(color.label) $\(quote.amount)")
                        Image(systemName: "arrow.right")
                    }
                    if quote.multiplier > 1 {
                        Text("$\(quote.amount / quote.multiplier) × \(quote.multiplier) = $\(quote.amount)")
                            .font(.system(size: 13, weight: .bold, design: .rounded))
                    }
                } else {
                    if let count = Engine.drawCount(for: option.legal.action, in: game) {
                        Text("Draw \(count) extra \(count == 1 ? "card" : "cards")")
                    } else {
                        Text(option.label)
                    }
                }
                if risk {
                    Label(option.legal.riskLevel == .high ? "High impact" : "Big play", systemImage: "bolt.fill")
                        .font(compact ? .system(size: 10, weight: .bold) : .caption2.bold())
                } else if quote == nil, option.hidesRiskBadge, let detail = option.detail, !detail.isEmpty {
                    Text(detail)
                        .font(compact ? .system(size: 10, weight: .semibold) : .caption2.weight(.semibold))
                        .lineLimit(1)
                        .minimumScaleFactor(0.75)
                }
            }
            .font(.system(size: compact ? 14 : 16, weight: .heavy, design: .rounded))
            .padding(.horizontal, 4)
            .frame(maxWidth: .infinity, minHeight: quote == nil ? 44 : 52)
            .foregroundStyle(bank ? palette.text : palette.night)
            .background(bank ? palette.seat : palette.accent, in: RoundedRectangle(cornerRadius: 10))
            .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(palette.secondary.opacity(0.2)))
        }
        // A rent choice's detail starts with the amount its own label already says.
        .accessibilityHint((quote == nil ? option.detail : nil) ?? option.legal.previewText ?? "")
        .accessibilityAction(.escape) { ui.dismissHandPreview() }
    }
}
