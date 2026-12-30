import DealAI
import DealEngine
import DealOnline
import DealStats
import SwiftUI

/// The game table, for local and online play alike.
struct TableView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var session: any TableSession
    var extras: AnyView?
    var onLeave: () -> Void

    @State private var ui = TableUI()
    @State private var feedbackPreviousGame: GameState?
    @State private var spotlightPreviousGame: GameState?
    @State private var cardFeedback: CardFeedbackCue?
    @AppStorage(GodMode.storageKey) private var godMode = false
    @AppStorage(GodMode.ownerKey) private var godModeOwner = ""
    @Namespace private var cardSpace
    /// The phone opens the table upright and turns it a moment later. Until it has turned, the
    /// table shows only its felt, so the upright layout never flashes. If the turn never comes,
    /// this lapses and the upright table shows rather than an empty one.
    @State private var awaitingTurn = true
    @State private var tableSize = CGSize.zero
    #if DEBUG
    /// For the UI tests: whether the upright layout showed on a phone before the table turned sideways.
    @State private var turnedSideways = false
    @State private var uprightBeforeTurn = false
    #endif

    private var rentContext: TableRentFlow? {
        guard ReleaseExperience.rentFlow, !session.isReplay else { return nil }
        return TableRentFlow.pending(session.game?.pending)
    }

    private var rentPayersOnTable: Bool {
        TableRentFlow.choices(session, enabled: ReleaseExperience.rentFlow) != nil
    }

    private var rentResult: String? {
        guard ReleaseExperience.rentFlow, !session.isReplay, let game = session.game, !Engine.isGameOver(game).done else { return nil }
        return TableRentFlow.result(game.history)
    }

    private var rentBreakdown: String? {
        guard let game = session.game else { return nil }
        return (game.pending?.rentCharge ?? game.history.last?.rentCharge)?.breakdown
    }

    private var school: SchoolSession? { session as? SchoolSession }

    private var isRetry: Bool { (session as? LocalMatch)?.isRetry == true }

    private var cardsAnimate: Bool { !reduceMotion && !app.preferences.reducedEffects }

    private var actions: TableActions {
        TableActions(
            session: session,
            ui: ui,
            confirmRisky: app.preferences.confirmRiskyActions,
            previewHandPlays: isLandscape(tableSize) && circuitPlay,
            godMode: godMode && !isRetry && school == nil && !session.isReplay && !session.isSpectating,
            godModeOwner: godModeOwner.isEmpty ? nil : godModeOwner,
            tapFeedback: { app.feedback(.tap) },
            errorFeedback: { app.feedback(.error) }
        )
    }

    private var feedbackStamp: CardFeedbackCue.Stamp? {
        session.game.map { CardFeedbackCue.Stamp($0) }
    }

    private var transitionSeconds: Double { ReleaseExperience.cardFeedback && !session.isReplay ? 0.30 : 0.42 }

    private var tableTransition: Animation? {
        guard cardsAnimate else { return nil }
        return .snappy(duration: transitionSeconds)
    }

    var body: some View {
        presentedTable
            .modifier(SmallPhoneRoom())
            .onChange(of: viewerCompleteSets) { old, new in
                if !ReleaseExperience.cardFeedback { celebrateIfNeeded(old: old, new: new) }
            }
            .onChange(of: feedbackStamp, initial: true) {
                updateSpotlight()
                updateCardFeedback()
            }
            .onChange(of: session.isViewersPrompt) { _, yours in
                if yours { AccessibilityNotification.Announcement("Your move").post() }
            }
            .onChange(of: session.game?.currentPlayerIndex) { ui.handOpen = false }
            // Start at the authoritative update, including delayed room replies.
            .onChange(of: session.game?.turn.playsUsed) { old, new in
                if cardsAnimate, session.isViewersPrompt, let old, let new, new > old {
                    ui.handSettlesAt = .now.advanced(by: .seconds(transitionSeconds))
                } else {
                    ui.handSettlesAt = .now
                }
            }
            .onChange(of: session.prompt) { resetPromptControls() }
            .onChange(of: paymentRequest) { ui.paymentCards = [] }
    }

    private var tableSurface: some View {
        GeometryReader { geometry in
            let wide = geometry.size.width > 700
            let landscape = isLandscape(geometry.size)
            ZStack(alignment: .bottom) {
                TableBackground(style: app.preferences.tableStyle, playing: true)
                if app.preferences.tableStyle.circuit.isChristmas, cardsAnimate,
                   !responseInFront, let cue = cardFeedback {
                    ChristmasWindows().id(cue.id)
                }

                if isTurningSideways(geometry.size) {
                    TableOpening()
                } else {
                    tableContent(landscape: landscape, wide: wide, size: geometry.size)
                }

                #if DEBUG
                if uprightBeforeTurn {
                    Color.clear.frame(width: 1, height: 1)
                        .accessibilityElement()
                        .accessibilityIdentifier("debug.uprightBeforeTurn")
                }
                #endif
            }
            .onChange(of: geometry.size, initial: true) { _, size in tableSize = size }
            // Holding the table still for five seconds switches god mode. See `TableHoldDetector`.
            .background { TableHoldDetector { if school == nil { toggleGodMode() } } }
            .overlay(alignment: .topTrailing) {
                if let cue = ui.godModeCue {
                    GodModeCue(on: cue.on)
                        .id(cue.token)
                        .padding(.top, 6)
                        .padding(.trailing, 12)
                }
            }
            // Give a swipe starting near the landscape hand to the game first.
            .defersSystemGestures(on: landscape ? .bottom : [])
        }
        .overlay { pauseOverlay }
        .onAppear { OrientationLock.tableAppeared(landscape: app.preferences.landscapeTable) }
        .task {
            try? await Task.sleep(for: .seconds(1.5))
            awaitingTurn = false
        }
        .onDisappear { OrientationLock.tableDisappeared() }
        .onChange(of: app.preferences.landscapeTable) { _, landscape in OrientationLock.setLandscapeTable(landscape) }
        // Every state change animates here, so a bot's or another player's move glides too.
        .animation(tableTransition, value: session.game?.updatedAt)
    }

    /// Live phone play shares a compact board. Review, puzzle and spectator sessions
    /// keep their own controls and never borrow another player's point of view.
    private var circuitPlay: Bool {
        school == nil && !session.isReplay && !session.isSpectating && session.viewer != nil
    }

    private var useCircuitDock: Bool {
        guard isLandscape(tableSize), circuitPlay, let chooser = ui.chooser,
              !chooser.options.isEmpty else { return false }
        if chooser.fromHand { return true }
        // A committed transfer can need a destination. Keep its picker above
        // the property prompt, not underneath it in the hand dock.
        guard session.game?.pending == nil, chooser.note == nil else { return false }
        let limit = tableSize.height >= 380 && extras == nil ? 3 : 2
        return chooser.options.count <= limit && chooser.options.allSatisfy {
            $0.legal.action.targetPlayerId == nil && $0.legal.action.type != .repay_debt
                && $0.legal.riskLevel != .high
        }
    }

    private var presentedTable: some View {
        tableSurface
        .sheet(item: Binding(get: { useCircuitDock ? nil : ui.chooser }, set: { ui.chooser = $0 })) { chooser in
            ChooserSheet(content: chooser, variant: session.variant, confirmRisky: app.preferences.confirmRiskyActions) { option in
                ui.chooser = nil
                actions.perform(option.legal.action)
            }
            .presentationDetents([.height(min(CGFloat(chooser.options.count) * 56 + (chooser.note == nil ? 300 : 350), 680))])
            .presentationBackground(.ultraThinMaterial)
        }
        .sheet(isPresented: Binding(get: { ui.inspectedCard != nil }, set: { if !$0 { ui.inspectedCard = nil } })) {
            if let cardId = ui.inspectedCard {
                CardInspector(cardId: cardId, variant: session.variant)
                    .presentationDetents([.medium])
                    .presentationBackground(.ultraThinMaterial)
            }
        }
        .sheet(isPresented: Binding(get: { ui.inspectedOpponent != nil }, set: { if !$0 { ui.inspectedOpponent = nil } })) {
            if let player = ui.inspectedOpponent.flatMap({ id in session.game?.players.first { $0.id == id } }) {
                OpponentBoardSheet(player: player, session: session)
                    .presentationDetents([.medium, .large])
                    .presentationBackground(.ultraThinMaterial)
            }
        }
        .sheet(isPresented: $ui.showBank) {
            if let viewer = session.viewer {
                BankSheet(player: viewer, variant: session.variant)
                    .presentationDetents([.height(280), .medium])
                    .presentationBackground(.ultraThinMaterial)
            }
        }
        .sheet(isPresented: $ui.showDiscards) {
            DiscardBrowser(cards: session.game?.discardPile ?? [], variant: session.variant)
                .presentationDetents([.medium])
                .presentationBackground(.ultraThinMaterial)
        }
        .sheet(isPresented: $ui.showLog) {
            EventLogSheet(events: session.game?.history ?? [], playerNames: session.game?.players.map(\.name) ?? [], playerNamesByID: Dictionary(uniqueKeysWithValues: session.game?.players.map { ($0.id, $0.name) } ?? []), variant: session.variant, you: youName)
                .presentationDetents([.medium, .large])
                .presentationBackground(.ultraThinMaterial)
        }
        .sheet(item: Binding(get: { ui.deckPick }, set: { if $0 == nil { ui.deckPick = nil } })) { request in
            DeckPickerSheet(request: ui.deckPick ?? request, variant: session.variant, onDraw: { actions.drawPicked($0) }, onCancel: { ui.deckPick = nil })
                .presentationDetents([.large])
                .presentationBackground(.ultraThinMaterial)
        }
        .sheet(isPresented: $ui.showSettings) {
            NavigationStack {
                SettingsView(duringGame: true)
                    .toolbar {
                        ToolbarItem(placement: .topBarTrailing) {
                            Button("Done") { ui.showSettings = false }
                                .accessibilityIdentifier("table.settings.done")
                        }
                    }
            }
            .presentationDetents([.large])
        }
        .sheet(isPresented: $ui.showRules) {
            RulesView()
        }
        .sheet(isPresented: $ui.showSaves) {
            NavigationStack { SavedGamesView(duringGame: true) }
        }
        // Past this size the board no longer fits a phone. Menus and sheets have no limit.
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        .confirmationDialog(
            ui.confirmation?.label ?? "",
            isPresented: Binding(get: { ui.confirmation != nil }, set: { if !$0 { ui.confirmation = nil } }),
            titleVisibility: .visible,
            presenting: ui.confirmation
        ) { confirmation in
            Button("Play It", role: confirmation.risk == .high ? .destructive : nil) {
                actions.perform(confirmation.action)
            }
            .accessibilityIdentifier("confirm.play")
            Button("Cancel", role: .cancel) { ui.confirmation = nil }
        } message: { confirmation in
            Text(confirmation.preview)
        }
    }

    private var paymentRequest: PaymentRequest? {
        guard case .payment(let request)? = session.game?.pending else { return nil }
        return request
    }

    private func resetPromptControls() {
        ui.notice = nil
        ui.chooser = nil
        ui.selectedCardId = nil
        ui.coach = nil
        if case .payment = session.game?.pending {} else { ui.paymentCards = [] }
        if case .forcedDeal = session.game?.pending {} else { ui.forcedDealPick = nil }
    }

    // MARK: Layouts

    @ViewBuilder
    private func tableContent(landscape: Bool, wide: Bool, size: CGSize) -> some View {
        if landscape {
            if circuitPlay, let game = session.game, let viewer = session.viewer {
                CircuitTable(
                    session: session, actions: actions, ui: ui, game: game, viewer: viewer,
                    title: turnTitle, status: compactStatusText, formula: armedRentLabel ?? rentBreakdown,
                    event: latestEventText?.text, chooser: useCircuitDock ? ui.chooser : nil,
                    action: drawAction ?? passAction, endTurnLabel: endTurnLabel, extras: extras,
                    goalLabel: isRetry ? "Retry Practice" : dailyGoalLabel, coach: showCoach, glow: cardFeedback
                ) { menuButton } hand: { width in hand(cardWidth: width, landscape: true) }
                .tableTestFrame()
                .onAppear(perform: noteTurnedSideways)
            } else {
                landscapeTable
                    .tableTestFrame()
                    .onAppear(perform: noteTurnedSideways)
            }
        } else {
            portraitTable(wide: wide, handWidth: min(118, size.width * 0.27))
                .onAppear(perform: noteUprightLayout)
        }

        tableMoments(wide: wide, landscape: landscape, height: size.height)

        if !session.isReplay && !rentPayersOnTable {
            PromptPanel(session: session, actions: actions, ui: ui)
        } else if rentPayersOnTable && PromptCopy.canCancelPick(session.game?.pending, canUndo: session.canUndo) {
            CancelRentButton(session: session)
                .frame(maxHeight: .infinity, alignment: .bottom)
                .padding(.bottom, 6)
        }

        toast
    }

    /// A phone that's about to turn the table sideways but is still upright.
    private func isTurningSideways(_ size: CGSize) -> Bool {
        #if DEBUG
        // Holds the opening on screen, for tests and screenshots.
        if UserDefaults.standard.bool(forKey: "previewOpening") { return true }
        #endif
        return awaitingTurn && UIDevice.current.userInterfaceIdiom == .phone
            && app.preferences.landscapeTable && size.width <= size.height
    }

    private func noteTurnedSideways() {
        #if DEBUG
        turnedSideways = true
        #endif
    }

    private func noteUprightLayout() {
        #if DEBUG
        if UIDevice.current.userInterfaceIdiom == .phone && app.preferences.landscapeTable && !turnedSideways {
            uprightBeforeTurn = true
        }
        #endif
    }

    /// A phone on its side, unless the Landscape Table setting is off. An iPad in landscape
    /// is tall enough for the oval.
    private func isLandscape(_ size: CGSize) -> Bool {
        app.preferences.landscapeTable && size.width > size.height && size.height < 520
    }

    private func portraitTable(wide: Bool, handWidth: CGFloat) -> some View {
        VStack(spacing: 8) {
            topBar
            if let extras { extras }
            statusRow
            PokerTable(session: session, actions: actions, ui: ui, space: cardSpace, accent: app.preferences.tableStyle.accent)
                .frame(maxWidth: wide ? 760 : .infinity, maxHeight: .infinity)
            if showsTurnButtons {
                actionBar
            }
            if handShown {
                hand(cardWidth: wide ? 170 : handWidth)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            } else if let viewer = session.viewer {
                handBar(viewer)
            }
        }
        .padding(.horizontal, 12)
        .padding(.bottom, 4)
    }

    /// Opponents are in the strip, not around the table, so the hand never folds away.
    private var landscapeTable: some View {
        LandscapeTable(
            session: session,
            actions: actions,
            ui: ui,
            space: cardSpace,
            accent: app.preferences.tableStyle.accent,
            extras: extras,
            showsTurnButtons: showsTurnButtons
        ) {
            menuButton
        } status: {
            landscapeStatus
        } turnButtons: {
            landscapeTurnButtons
        } hand: { cardWidth in
            hand(cardWidth: cardWidth, landscape: true)
        }
        .padding(.horizontal, 4)
        .padding(.top, 6)
    }

    private var showsTurnButtons: Bool {
        (session.isViewersPrompt || session.viewerId != nil) && !session.isReplay
    }

    private func hand(cardWidth: CGFloat, landscape: Bool = false) -> some View {
        HandFan(
            session: session,
            actions: actions,
            ui: ui,
            cardWidth: cardWidth,
            space: cardSpace,
            animatesDeal: cardsAnimate,
            landscape: landscape
        )
        .allowsHitTesting(!session.isReplay)
    }

    /// Whose turn it is, the plays left and what to do next, in the strip's top-right
    /// corner. It's for reading: the buttons are lower down, within reach.
    private var landscapeStatus: some View {
        Button {
            ui.showLog = true
        } label: {
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    if let game = session.game { TurnBadge(turn: game.turnCount) }
                    Text(turnTitle)
                        .font(.subheadline.weight(.heavy))
                        .foregroundStyle(.white)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                    Spacer(minLength: 2)
                    PlaysPips(used: session.game?.turn.playsUsed ?? 0, total: session.game.map { Engine.ruleset($0).maxPlaysPerTurn } ?? 3)
                }
                HStack(alignment: .top, spacing: 6) {
                    if let clock = session.turnClock { TurnClockPill(clock: clock) }
                    landscapeStatusLine
                }
                if let rentBreakdown { RentModifierLine(breakdown: rentBreakdown).accessibilityHidden(responseInFront) }
                else if let armedRentLabel { Text(armedRentLabel).font(.caption2.weight(.heavy)).foregroundStyle(Palette.gold) }
                if let dailyGoalLabel { Text(dailyGoalLabel).font(.caption2.weight(.heavy)).foregroundStyle(Palette.gold) }
            }
            .multilineTextAlignment(.leading)
            .padding(.horizontal, 10)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .dealGlass(tint: Palette.ink.opacity(0.9), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .strokeBorder(session.isViewersPrompt ? app.preferences.tableStyle.accent.opacity(0.8) : .clear, lineWidth: 1.5)
            )
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("table.status")
    }

    /// What to do next, or what was just done to you.
    @ViewBuilder
    private var landscapeStatusLine: some View {
        if let school {
            Text(school.instruction)
                .font(.caption.weight(.semibold))
                .fixedSize(horizontal: false, vertical: true)
        } else if let rentResult {
            VStack(alignment: .leading, spacing: 2) {
                Text(compactStatusText)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.white.opacity(0.9))
                Text(rentResult)
                    .font(.caption2.weight(.bold))
                    .foregroundStyle(Palette.gold)
            }
            .lineLimit(2)
            .minimumScaleFactor(0.8)
        } else if let latest = latestEventText, latest.againstYou {
            Text(latest.text)
                .font(.caption.weight(.bold))
                .foregroundStyle(Color(hex: 0xFF9A9E))
                .lineLimit(2)
                .minimumScaleFactor(0.8)
        } else {
            // The cell is narrow, so let the line wrap rather than cut off at larger text.
            Text(isRetry ? "Retry Practice · \(compactStatusText)" : compactStatusText)
                .font(.caption.weight(.semibold))
                .foregroundStyle(.white.opacity(0.9))
                .lineLimit(4)
                .fixedSize(horizontal: false, vertical: true)
                .contentTransition(.identity)
        }
    }

    /// Draw or End Turn as a big button at the right edge, with Undo, Reset and the hint
    /// above it.
    private var landscapeTurnButtons: some View {
        VStack(spacing: 8) {
            if session.canUndo || (session.showsCoach && session.isViewersPrompt) {
                HStack(spacing: 6) {
                    if session.canUndo {
                        Button { session.undo() } label: {
                            Image(systemName: "arrow.uturn.backward")
                        }
                        .buttonStyle(SecondaryButtonStyle())
                        .accessibilityLabel("Undo")
                        .accessibilityIdentifier("action.undo")

                        Button { session.resetTurn() } label: {
                            Image(systemName: "arrow.counterclockwise")
                        }
                        .buttonStyle(SecondaryButtonStyle())
                        .accessibilityLabel("Reset Turn")
                        .accessibilityIdentifier("action.reset")
                    }
                    if session.showsCoach && session.isViewersPrompt {
                        Button { showCoach() } label: {
                            Image(systemName: "lightbulb.fill")
                        }
                        .buttonStyle(SecondaryButtonStyle())
                        .accessibilityLabel("Coach hint")
                        .accessibilityIdentifier("action.coach")
                    }
                }
            }
            primaryTurnButton
                .frame(minHeight: 58)
        }
        .overlay(alignment: .topTrailing) {
            if let coach = ui.coach {
                CoachBubble(hint: coach) { ui.coach = nil }
                    .frame(width: 300)
                    // Sits above the buttons, not over them.
                    .alignmentGuide(.top) { $0[.bottom] + 8 }
                    .transition(.scale(scale: 0.9, anchor: .bottomTrailing).combined(with: .opacity))
            }
        }
    }

    @ViewBuilder
    private var primaryTurnButton: some View {
        if let drawAction {
            Button {
                actions.perform(drawAction.action)
            } label: {
                Label("Draw", systemImage: "arrow.down.to.line.compact")
                    .frame(minHeight: 58)
            }
            .buttonStyle(PrimaryButtonStyle(tint: app.preferences.tableStyle.accent))
            .accessibilityIdentifier("action.draw")
        } else if let passAction {
            Button {
                actions.perform(passAction.action)
            } label: {
                Label(endTurnLabel, systemImage: "checkmark")
                    .lineLimit(2)
                    .minimumScaleFactor(0.75)
                    .frame(minHeight: 58)
            }
            .buttonStyle(PrimaryButtonStyle(tint: playsExhausted ? app.preferences.tableStyle.accent : Color(hex: 0xC8D3DF)))
            .accessibilityIdentifier("action.pass")
        } else {
            Color.clear.frame(height: 58)
        }
    }

    // MARK: Top

    private var menuButton: some View {
        Menu {
            if session.canPause {
                Button(session.isPaused ? "Resume" : "Pause", systemImage: session.isPaused ? "play.fill" : "pause.fill") {
                    session.togglePause()
                }
            }
            if school == nil && !session.isReplay {
                Button("Settings", systemImage: "gear") { ui.showSettings = true }
                    .accessibilityIdentifier("table.settings")
            }
            Button("Rules", systemImage: "book") { ui.showRules = true }
            Button("Game Log", systemImage: "list.bullet") { ui.showLog = true }
            if session is LocalMatch, !isRetry {
                Button("Save Game", systemImage: "square.and.arrow.down") { ui.showSaves = true }
            }
            Divider()
            Button(leaveLabel, systemImage: "chevron.backward", action: onLeave)
        } label: {
            Image(systemName: "line.3.horizontal")
                .font(.headline.weight(.bold))
                .foregroundStyle(.white)
                .frame(width: 44, height: 44)
                .dealGlass(interactive: true, in: Circle())
        }
        .accessibilityLabel("Game menu")
        .accessibilityIdentifier(isRetry ? "retry.menu" : "table.menu")
    }

    private var topBar: some View {
        HStack(spacing: 10) {
            menuButton

            // A little closer to the menu than the bar's spacing, to leave the name more room.
            if let game = session.game { TurnBadge(turn: game.turnCount, stacked: true).padding(.leading, -4) }

            VStack(alignment: .leading, spacing: 1) {
                Text(turnTitle)
                    .font(.headline.weight(.bold))
                    .foregroundStyle(.white)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                // The clock takes room from this line, so it gives way before anything gets cut off.
                ViewThatFits(in: .horizontal) {
                    subtitleText(subtitle)
                    subtitleText(shortSubtitle)
                }
            }
            Spacer(minLength: 4)

            if let clock = session.turnClock { TurnClockPill(clock: clock) }

            PlaysPips(used: session.game?.turn.playsUsed ?? 0, total: session.game.map { Engine.ruleset($0).maxPlaysPerTurn } ?? 3)
        }
    }

    private var leaveLabel: String {
        if school != nil { return "Back to Table School" }
        if isRetry { return "Back to Replay" }
        if session.isReplay { return "Close Replay" }
        if session.isSpectating { return "Stop Watching" }
        return session is LocalMatch ? "Back to Menu" : "Exit Match"
    }

    private var turnTitle: String {
        if let school { return school.title }
        guard let game = session.game else { return "" }
        let current = game.players[game.currentPlayerIndex]
        if session.isReplay && current.name.caseInsensitiveCompare("You") == .orderedSame { return "Your recorded turn" }
        return current.id == session.viewerId && !session.isReplay ? "Your turn" : "\(current.name)'s turn"
    }

    private func subtitleText(_ text: String) -> some View {
        Text(text)
            .font(.caption.weight(.medium))
            .foregroundStyle(.white)
            .lineLimit(1)
            .fixedSize()
    }

    private var shortSubtitle: String {
        if school != nil { return "Table School" }
        if isRetry { return session.title }
        guard let game = session.game else { return session.title }
        if let series = session.series, series.bestOf > 1 { return "Game \(series.gameNumber)" }
        return "\(Engine.ruleset(game).winCompleteSets) to win"
    }

    private var subtitle: String {
        if school != nil { return "Table School" }
        if isRetry { return session.title }
        guard let game = session.game else { return session.title }
        if let series = session.series, series.bestOf > 1 {
            let score = game.players.map { String(series.wins[$0.id] ?? 0) }.joined(separator: "–")
            return "\(game.resolvedVariant.label) · Game \(series.gameNumber) · \(score)"
        }
        return "\(game.resolvedVariant.label) · \(Engine.ruleset(game).winCompleteSets) \(Engine.ruleset(game).winCompleteSets == 1 ? "set" : "sets") to win"
    }

    // MARK: Status

    private var statusRow: some View {
        Button {
            ui.showLog = true
        } label: {
            HStack(spacing: 8) {
                Image(systemName: statusIcon)
                    .font(.subheadline.weight(.bold))
                    .foregroundStyle(session.isViewersPrompt ? app.preferences.tableStyle.accent : .white.opacity(0.8))
                    .symbolEffect(.pulse, isActive: session.isViewersPrompt && !reduceMotion)
                VStack(alignment: .leading, spacing: 1) {
                    Text(statusText)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.white)
                        .lineLimit(2)
                        .minimumScaleFactor(0.8)
                        .multilineTextAlignment(.leading)
                        .contentTransition(.identity)
                    if let rentBreakdown { RentModifierLine(breakdown: rentBreakdown).accessibilityHidden(responseInFront) }
                    else if let armedRentLabel { Text(armedRentLabel).font(.caption.weight(.heavy)).foregroundStyle(Palette.gold) }
                    if let dailyGoalLabel { Text(dailyGoalLabel).font(.caption.weight(.heavy)).foregroundStyle(Palette.gold) }
                    if let latest = latestEventText {
                        Text(latest.text)
                            .font(.caption.weight(latest.againstYou ? .bold : .regular))
                            .foregroundStyle(rentResult != nil ? Palette.gold : latest.againstYou ? Color(hex: 0xFF9A9E) : .white.opacity(0.62))
                            .contentTransition(.identity)
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                    }
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 5)
            .frame(minHeight: 46)
            .dealGlass(tint: Palette.ink.opacity(0.9), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .strokeBorder(session.isViewersPrompt ? app.preferences.tableStyle.accent.opacity(0.8) : .clear, lineWidth: 1.5)
            )
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("table.status")
    }

    /// The most recent thing to happen, so you can see what the last player did.
    /// A property taken from you stands out.
    private var latestEventText: (text: String, againstYou: Bool)? {
        if let rentResult { return (Wording.say(rentResult, you: youName), false) }
        guard rentContext == nil, (session.isViewersPrompt || session.thinkingPlayerId != nil), let event = session.game?.history.last else { return nil }
        if let loss = lossLine(event) { return (loss, true) }
        return latestLine.map { ($0, false) }
    }

    // A spectator is nobody at this table, so no one there is "You" to them.
    private var youName: String? { session.isSpectating ? nil : session.game.flatMap { Wording.youName($0.players) } }

    /// The newest event worth showing, in the log's words.
    private var latestLine: String? {
        session.game.flatMap { GameLogModel.latestLine($0.history, playerNames: $0.players.map(\.name), variant: session.variant, you: youName) }
    }

    /// Names what a steal cost the viewer, in place of the engine's card-swap line.
    private func lossLine(_ event: GameEvent) -> String? {
        session.game.flatMap { PromptCopy.lossLine($0, event: event, viewerId: session.viewerId) }
    }

    private var statusIcon: String {
        guard let prompt = session.prompt else { return "circle" }
        guard session.isViewersPrompt else { return "hourglass" }
        switch prompt.kind {
        case .draw: return "arrow.down.to.line"
        case .debt: return "creditcard"
        case .main: return "hand.tap"
        case .response: return "exclamationmark.bubble"
        case .payment: return "dollarsign.circle"
        case .selection: return "hand.point.up.left"
        case .discard: return "trash"
        }
    }

    private var armedRentLabel: String? {
        guard let game = session.game, game.resolvedVariant == .classic, game.turn.doubleRentMultiplier > 1 else { return nil }
        return "Next rent ×\(game.turn.doubleRentMultiplier)"
    }

    private var dailyGoalLabel: String? {
        guard let local = session as? LocalMatch, local.mode == .daily_challenge, let game = local.game else { return nil }
        let challenge = DailyChallenge.current(nil, now: Date(timeIntervalSince1970: game.createdAt / 1000))
        return challenge.goalLine(turn: game.turnCount)
    }

    private var compactStatusText: String {
        guard session.isViewersPrompt, rentContext == nil, let game = session.game, let prompt = session.prompt else { return statusText }
        switch prompt.kind {
        case .draw: return "Draw to start"
        case .main:
            let remaining = Engine.ruleset(game).maxPlaysPerTurn - game.turn.playsUsed
            if remaining <= 0 { return "End your turn" }
            return "\(remaining) \(remaining == 1 ? "play" : "plays") left"
        case .payment: return "Choose payment"
        case .response:
            if case .counter(let request) = game.pending, request.sourcePlayerId == session.viewerId { return "Answer the block" }
            return "Respond to action"
        case .debt: return "Choose debt repayment"
        case .discard: return discardStatus(compact: true)
        default: return statusText
        }
    }

    private func discardStatus(compact: Bool) -> String {
        guard let game = session.game else { return "" }
        let over = (session.viewer?.hand.count ?? 0) - Engine.ruleset(game).maxHandAtEndTurn
        return TurnCopy.discardStatus(toDiscard: over, endingTurn: game.turn.endingTurn == true, compact: compact)
    }

    private var statusText: String {
        if let school { return school.instruction }

        guard let game = session.game, let prompt = session.prompt else { return "Waiting for the game to start." }
        if let rentContext {
            if !session.isViewersPrompt { return "\(rentContext.label) · Waiting for \(session.playerName(prompt.playerId))" }
            return rentContext.label + (rentPayersOnTable ? " · Choose a player" : "")
        }
        if let thinking = session.thinkingPlayerId {
            return "\(session.playerName(thinking)) is thinking…"
        }
        if !session.isViewersPrompt {
            if rentResult == nil, let last = game.history.last, session.viewerId != nil { return lossLine(last) ?? latestLine ?? "" }
            return "Waiting for \(session.playerName(prompt.playerId))."
        }
        switch prompt.kind {
        case .draw: return "Draw to start your turn."
        case .main:
            let remaining = Engine.ruleset(game).maxPlaysPerTurn - game.turn.playsUsed
            return remaining > 0 ? "Play up to \(remaining) more card\(remaining == 1 ? "" : "s"), or end your turn." : "No plays left. End your turn."
        case .discard:
            return discardStatus(compact: false)
        case .debt:
            return "Repay your debt: tap a card from your hand."
        default:
            if let headline = PromptCopy.selectionHeadline(game.pending) { return headline }
            // Engine prompts start with the player's name, which reads oddly on your own screen.
            let name = "\(session.playerName(prompt.playerId)): "
            let text = prompt.text.hasPrefix(name) ? String(prompt.text.dropFirst(name.count)) : prompt.text
            return displayText(text.prefix(1).uppercased() + text.dropFirst())
        }
    }

    // MARK: Hand

    /// On other players' turns the hand folds away, so the table has the room.
    private var handShown: Bool {
        guard let game = session.game, let viewerId = session.viewerId, !session.isReplay else { return true }
        return ui.handOpen || session.isViewersPrompt || game.players[game.currentPlayerIndex].id == viewerId
    }

    private func handBar(_ viewer: PlayerState) -> some View {
        Button {
            withAnimation(.snappy) { ui.handOpen = true }
        } label: {
            HStack(spacing: 8) {
                Text("Your hand · \(viewer.hand.count) card\(viewer.hand.count == 1 ? "" : "s")")
                Image(systemName: "chevron.up")
            }
            .font(.subheadline.weight(.heavy))
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity, minHeight: 50)
            .dealGlass(tint: Color.black.opacity(0.5), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("table.handBar")
    }

    // MARK: Action bar

    // A local game's legal actions belong to whoever it's waiting on, which may be a bot.
    private var drawAction: LegalAction? {
        session.isViewersPrompt ? session.legalActions.first { $0.action.type == .draw_cards } : nil
    }
    private var passAction: LegalAction? {
        session.isViewersPrompt ? session.legalActions.first { $0.action.type == .pass_turn } : nil
    }

    private var actionBar: some View {
        HStack(spacing: 12) {
            if session.canUndo {
                Button { session.undo() } label: {
                    Label("Undo", systemImage: "arrow.uturn.backward")
                        .labelStyle(.iconOnly)
                }
                .buttonStyle(SecondaryButtonStyle())
                .frame(width: 52)
                .accessibilityLabel("Undo")
                .accessibilityIdentifier("action.undo")

                Button { session.resetTurn() } label: {
                    Label("Reset Turn", systemImage: "arrow.counterclockwise")
                        .labelStyle(.iconOnly)
                }
                .buttonStyle(SecondaryButtonStyle())
                .frame(width: 52)
                .accessibilityLabel("Reset Turn")
                .accessibilityIdentifier("action.reset")
            }
            if session.showsCoach && session.isViewersPrompt {
                Button {
                    showCoach()
                } label: {
                    Label("Hint", systemImage: "lightbulb.fill")
                        .labelStyle(.iconOnly)
                }
                .buttonStyle(SecondaryButtonStyle())
                .frame(width: 52)
                .accessibilityLabel("Coach hint")
                .accessibilityIdentifier("action.coach")
            }
            if let drawAction {
                Button {
                    actions.perform(drawAction.action)
                } label: {
                    Label("Draw", systemImage: "arrow.down.to.line.compact")
                }
                .buttonStyle(PrimaryButtonStyle(tint: app.preferences.tableStyle.accent))
                .accessibilityIdentifier("action.draw")
            } else if let passAction {
                Button {
                    actions.perform(passAction.action)
                } label: {
                    Label(endTurnLabel, systemImage: "checkmark")
                }
                .buttonStyle(PrimaryButtonStyle(tint: playsExhausted ? app.preferences.tableStyle.accent : Color(hex: 0xC8D3DF)))
                .accessibilityIdentifier("action.pass")
            } else {
                Spacer().frame(height: 50)
            }
        }
        .overlay(alignment: .top) {
            if let coach = ui.coach {
                CoachBubble(hint: coach) { ui.coach = nil }
                    .offset(y: -128)
                    .transition(.scale(scale: 0.9, anchor: .bottom).combined(with: .opacity))
            }
        }
    }

    private var playsExhausted: Bool {
        guard let game = session.game else { return false }
        return game.turn.playsUsed >= Engine.ruleset(game).maxPlaysPerTurn
    }

    private var endTurnLabel: String {
        guard let game = session.game else { return "End Turn" }
        let over = (session.viewer?.hand.count ?? 0) - Engine.ruleset(game).maxHandAtEndTurn
        return over > 0 ? "End Turn (discard \(over))" : "End Turn"
    }

    private func showCoach() {
        guard let game = session.game, let prompt = session.prompt else { return }
        let legal = session.legalActions
        // The thorough coach simulates ahead, which needs every card. Online, other hands are hidden.
        let hard = app.preferences.hardCoach && session is LocalMatch
        Task {
            let hint = await Task.detached(priority: .userInitiated) {
                Coach.hint(game, playerId: prompt.playerId, legalActions: legal, hard: hard)
            }.value
            guard session.showsCoach, session.isViewersPrompt, session.prompt == prompt,
                  session.game?.updatedAt == game.updatedAt else { return }
            withAnimation(.snappy) { ui.coach = hint }
        }
    }

    // MARK: Moments

    private var viewerCompleteSets: Int {
        session.viewer.map { Engine.countCompleteSets($0, session.variant) } ?? 0
    }

    /// Shows the card someone else just played, attributed from the event log rather than the
    /// discard pile. Discards never announce a play. Reduced effects or Reduce Motion show a
    /// small static chip instead of an animated enlarged card.
    private func updateSpotlight() {
        let previous = spotlightPreviousGame
        spotlightPreviousGame = session.game
        guard let game = session.game,
              let cue = PlaySpotlightResolver.resolve(
                before: previous,
                after: game,
                viewerId: session.viewerId,
                schoolCounterActor: school?.counterActor(for: game.discardPile.last ?? "")
              ) else { return }
        if cue.isJustSayNo && cardsAnimate {
            stampJustSayNo(by: cue.playerName)
            return
        }
        guard let card = Catalog.lookup(cue.cardId, session.variant) else { return }
        let spotlight = PlaySpotlight(cardId: cue.cardId, playerName: cue.playerName)
        AccessibilityNotification.Announcement("\(spotlight.playerName) played \(CardText.spokenName(card))").post()
        withAnimation(cardsAnimate ? .spring(response: 0.34, dampingFraction: 0.72) : nil) {
            ui.spotlight = spotlight
        }
        Task {
            try? await Task.sleep(for: .seconds(1.5))
            guard ui.spotlight?.id == spotlight.id else { return }
            withAnimation(cardsAnimate ? .easeOut(duration: 0.25) : nil) { ui.spotlight = nil }
        }
    }

    private func stampJustSayNo(by name: String) {
        let stamp = JustSayNoStamp(playerName: name)
        AccessibilityNotification.Announcement("Just Say No, from \(name)").post()
        withAnimation(.spring(response: 0.28, dampingFraction: 0.55)) {
            ui.noStamp = stamp
        }
        Task {
            try? await Task.sleep(for: .seconds(1.3))
            guard ui.noStamp?.id == stamp.id else { return }
            withAnimation(.easeOut(duration: 0.25)) { ui.noStamp = nil }
        }
    }

    private func celebrateIfNeeded(old: Int, new: Int) {
        guard new > old else { return }
        app.feedback(.win)
        let needed = session.game.map { Engine.ruleset($0).winCompleteSets } ?? 3
        ui.setBurstToken += 1
        withAnimation(.snappy) { ui.setBanner = "Set complete! \(new) of \(needed)" }
        let token = ui.setBurstToken
        Task {
            try? await Task.sleep(for: .seconds(1.6))
            guard ui.setBurstToken == token else { return }
            withAnimation(.easeOut(duration: 0.25)) { ui.setBanner = nil }
        }
    }

    private func updateCardFeedback() {
        let previous = feedbackPreviousGame
        feedbackPreviousGame = session.game
        guard ReleaseExperience.cardFeedback, !session.isReplay,
              let previous, let game = session.game else { return }
        if Engine.isGameOver(game).done {
            cardFeedback = nil
            return
        }
        guard let cue = CardFeedbackCue.resolve(before: previous, after: game) else { return }
        app.feedback(cue.kind == .transfer ? .steal : .set)
        AccessibilityNotification.Announcement("\(cue.title). \(cue.detail)").post()
        withAnimation(cardsAnimate ? .snappy(duration: 0.27) : nil) { cardFeedback = cue }
    }

    private var responseInFront: Bool {
        guard session.isViewersPrompt, !session.isReplay, !session.isPaused, !rentPayersOnTable else { return false }
        return session.game?.pending != nil
    }

    @ViewBuilder
    private func tableMoments(wide: Bool, landscape: Bool, height: CGFloat) -> some View {
        VStack(spacing: 0) {
            if landscape {
                Spacer().frame(height: 52)
            }
            ZStack {
                if !responseInFront, let spotlight = ui.spotlight {
                    let spotlightWidth = PlaySpotlightResolver.cardWidth(wide: wide, landscape: landscape, height: height)
                    PlaySpotlightView(spotlight: spotlight, variant: session.variant, width: spotlightWidth, compactChip: !cardsAnimate)
                        .transition(cardsAnimate ? .scale(scale: 0.6).combined(with: .opacity) : .identity)
                }
                if !responseInFront, let stamp = ui.noStamp {
                    JustSayNoStampView(stamp: stamp)
                        .transition(reduceMotion ? .opacity : .scale(scale: 2.2).combined(with: .opacity))
                }
                if !responseInFront, ReleaseExperience.cardFeedback, let cue = cardFeedback {
                    CardFeedbackBadge(cue: cue)
                        // Sideways, a set's badge sits just below the header: clear of
                        // the timer and plays left above, and of the glowing tile below.
                        .padding(.top, landscape && cue.kind == .complete && extras != nil ? 49 : 0)
                        .frame(maxHeight: .infinity, alignment: landscape && cue.kind == .complete ? .top : .center)
                        .id(cue.id)
                        .transition(cardsAnimate ? .scale(scale: 0.96).combined(with: .opacity) : .identity)
                        .task(id: cue.id) {
                            do { try await Task.sleep(for: cue.hold) }
                            catch { return }
                            guard cardFeedback?.id == cue.id else { return }
                            withAnimation(cardsAnimate ? .easeOut(duration: 0.12) : nil) { cardFeedback = nil }
                        }
                }
                if let banner = ui.setBanner, !ReleaseExperience.cardFeedback {
                    ZStack {
                        if cardsAnimate {
                            GoldBurst()
                                .frame(width: 380, height: 380)
                                .id(ui.setBurstToken)
                        }
                        Label(banner, systemImage: "star.fill")
                            .font(.headline.weight(.heavy))
                            .foregroundStyle(Palette.ink)
                            .padding(.horizontal, 18)
                            .padding(.vertical, 11)
                            .background(Capsule().fill(Palette.gold))
                            .shadow(color: Palette.gold.opacity(0.6), radius: 14)
                            .accessibilityIdentifier("table.setBanner")
                    }
                    .transition(.scale(scale: 0.8).combined(with: .opacity))
                }
            }
            .frame(maxHeight: .infinity)
            // Keep clear of the hand and any prompt panel below.
            Spacer().frame(height: landscape ? max(150, height * 0.37) : height * 0.3)
        }
        .allowsHitTesting(false)
    }

    // MARK: Overlays

    @ViewBuilder
    private var toast: some View {
        if let notice = ui.notice {
            // The sideways circuit table anchors its own notice to the hand.
            if !(isLandscape(tableSize) && circuitPlay) {
                TableNotice(notice: notice, ui: ui)
                    .padding(.bottom, 200)
            }
        } else if session.prompt?.kind != .payment, let message = session.errorMessage {
            Text(message)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(.white)
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                .dealGlass(tint: Palette.danger.opacity(0.65), in: Capsule())
                .padding(.bottom, 170)
                .padding(.horizontal, 20)
                .transition(.move(edge: .bottom).combined(with: .opacity))
                .onTapGesture { session.errorMessage = nil }
                .task(id: message) {
                    try? await Task.sleep(for: .seconds(4))
                    session.errorMessage = nil
                }
                .accessibilityIdentifier("table.error")
        }
    }

    @ViewBuilder
    private var pauseOverlay: some View {
        if session.isPaused {
            ZStack {
                Rectangle().fill(.ultraThinMaterial).ignoresSafeArea()
                VStack(spacing: 16) {
                    Image(systemName: "pause.circle.fill")
                        .font(.system(size: 64))
                        .foregroundStyle(.white)
                    Text("Game Paused")
                        .font(.title.weight(.bold))
                        .foregroundStyle(.white)
                    if session.canPause {
                        Button("Resume") { session.togglePause() }
                            .buttonStyle(PrimaryButtonStyle())
                            .frame(maxWidth: 220)
                            .accessibilityIdentifier("pause.resume")
                    } else if let message = session.pauseMessage {
                        Text(message)
                            .multilineTextAlignment(.center)
                            .foregroundStyle(SoftWhite(0.8))
                            .padding(.horizontal, 28)
                            .accessibilityIdentifier("pause.message")
                    }
                    if let action = session.pauseAction {
                        Button(action.title, systemImage: action.systemImage, action: action.run)
                            .buttonStyle(PrimaryButtonStyle())
                            .frame(maxWidth: 280)
                            .accessibilityIdentifier("pause.action")
                    }
                    if let deadline = session.pauseDeadline {
                        HStack(spacing: 6) {
                            Text("Seat held for")
                            Text(timerInterval: Date.now...max(deadline, Date.now), countsDown: true)
                                .monospacedDigit()
                                .fontWeight(.bold)
                        }
                        .font(.subheadline)
                        .foregroundStyle(Palette.gold)
                        .accessibilityElement(children: .combine)
                    }
                    Button(leaveLabel, action: onLeave)
                        .buttonStyle(SecondaryButtonStyle())
                        .frame(maxWidth: 220)
                }
            }
            .transition(.opacity)
        }
    }
}

/// The turn number, big enough to read at a glance on anyone's turn. Stacked in the top
/// bar, so it takes little width from the name; one line and smaller in the sideways strip.
private struct TurnBadge: View {
    var turn: Int
    var stacked = false

    var body: some View {
        Group {
            if stacked {
                VStack(spacing: 0) {
                    label(size: 8)
                    number(size: 17)
                }
                .frame(minWidth: 26)
                .padding(.horizontal, 6)
                .padding(.vertical, 3)
                .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Palette.navy))
                .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(Palette.gold, lineWidth: 1.5))
            } else {
                HStack(alignment: .firstTextBaseline, spacing: 3) {
                    label(size: 8)
                    number(size: 13)
                }
                .padding(.horizontal, 7)
                .padding(.vertical, 2)
                .background(Capsule().fill(Palette.navy))
                .overlay(Capsule().strokeBorder(Palette.gold, lineWidth: 1.5))
            }
        }
        .lineLimit(1)
        .fixedSize()
        .animation(.snappy, value: turn)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Turn \(turn)")
        .accessibilityAddTraits(.isStaticText)
        .accessibilityIdentifier("table.turnBadge")
    }

    private func label(size: CGFloat) -> some View {
        Text("TURN")
            .font(.system(size: size, weight: .bold))
            .tracking(0.6)
            .foregroundStyle(Palette.gold)
    }

    private func number(size: CGFloat) -> some View {
        Text("\(turn)")
            .font(.system(size: size, weight: .heavy))
            .monospacedDigit()
            .foregroundStyle(.white)
            .contentTransition(.numericText())
    }
}

private struct PlaysPips: View {
    var used: Int
    var total: Int

    var body: some View {
        HStack(spacing: 4) {
            ForEach(0..<max(total, 0), id: \.self) { index in
                Circle()
                    .fill(index < used ? Palette.gold : .white.opacity(0.22))
                    .frame(width: 9, height: 9)
            }
        }
        .animation(.snappy, value: used)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(used) of \(total) plays used")
        .accessibilityAddTraits(.isStaticText)
    }
}

struct CoachBubble: View {
    var hint: CoachHint
    var onClose: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Label(hint.title, systemImage: "lightbulb.fill")
                    .font(.caption.weight(.heavy))
                    .foregroundStyle(Palette.gold)
                Spacer()
                Button(action: onClose) {
                    Image(systemName: "xmark")
                        .font(.caption.weight(.bold))
                        .foregroundStyle(SoftWhite(0.8))
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .accessibilityLabel("Close hint")
                // A full-size target without a taller header.
                .padding(.vertical, -14)
                .padding(.trailing, -12)
            }
            Text(hint.topActionLabel)
                .font(.subheadline.weight(.bold))
                .foregroundStyle(.white)
            Text(hint.summary)
                .font(.caption)
                .foregroundStyle(SoftWhite(0.75))
        }
        .padding(12)
        .glassPanel(cornerRadius: 16)
        .accessibilityIdentifier("coach.hint")
    }
}

extension TableView {
    /// The seat that holds the table owns god mode, so on a shared device nobody else sees the picker.
    fileprivate func toggleGodMode() {
        guard !isRetry else { return }
        godMode.toggle()
        if godMode, let game = session.game {
            let owner = session is LocalMatch
                ? GodModeSeats.owner(players: game.players, currentPlayerIndex: game.currentPlayerIndex)
                : GodModeSeats.normalize(session.viewer?.name)
            godModeOwner = owner ?? ""
        } else {
            godModeOwner = ""
        }
        GodMode.toggled(godMode)
        ui.godModeCue = (godMode, (ui.godModeCue?.token ?? 0) + 1)
    }
}

/// Simulator checks can give the table the room of a smaller iPhone.
private struct SmallPhoneRoom: ViewModifier {
    func body(content: Content) -> some View {
        #if DEBUG && targetEnvironment(simulator)
        if let size = ClubFixture.phoneContent {
            content.frame(maxWidth: size.width, maxHeight: size.height)
        } else {
            content
        }
        #else
        content
        #endif
    }
}
