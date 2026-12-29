import DealEngine
import DealStats
import SwiftUI
import UIKit

struct HomeView: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(AppModel.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @ScaledMetric(relativeTo: .largeTitle) private var titleRight: CGFloat = 38
    @ScaledMetric(relativeTo: .largeTitle) private var titleBottom: CGFloat = 17
    @State private var practiceOptions = false
    @State private var showRules = false
    @State private var guidedGameAsked = false

    private var style: TableTheme { app.preferences.tableStyle }
    private var polishHome: Bool { ReleaseExperience.homeHierarchy }

    var body: some View {
        let panel = HomePanel.select(activeGame: app.activeGame?.gameState, history: app.history, daily: app.dailyChallenge)
        ZStack {
            TableBackground(style: style)
            GeometryReader { geometry in
                ScrollView {
                    let wide = polishHome && geometry.size.width >= 660 && !typeSize.isAccessibilitySize
                    Group {
                        if wide {
                            HStack(spacing: 24) {
                                VStack(spacing: 10) {
                                    HomeWordmark(accent: style.accent, compact: geometry.size.height < 550, christmas: style.circuit.isChristmas)
                                    if app.firstGameOffer { FirstGameOfferCard() }
                                    playButtons
                                    resumeRoomRow
                                    modeList(panel)
                                    utilityRow
                                }
                                .frame(maxWidth: .infinity)
                                preview(panel)
                                    .frame(maxWidth: .infinity)
                            }
                        } else {
                            circuitHome(panel, tall: geometry.size.height > 740)
                        }
                    }
                    .padding(.horizontal, 18)
                    .padding(.vertical, 10)
                    .frame(maxWidth: wide ? 1020 : 560)
                    .frame(maxWidth: .infinity, minHeight: geometry.size.height)
                }
                .scrollBounceBehavior(.basedOnSize)
            }
        }
        .navigationBarHidden(true)
        .onAppear { app.reloadStoredData() }
        // Home left open past midnight shows the new day.
        .onReceive(NotificationCenter.default.publisher(for: .NSCalendarDayChanged).receive(on: DispatchQueue.main)) { _ in
            app.reloadStoredData()
        }
        // The game starts once Rules is out of the way.
        .sheet(isPresented: $showRules, onDismiss: {
            if guidedGameAsked { guidedGameAsked = false; app.startFirstGame() }
        }) { RulesView(onStartFirstGame: { guidedGameAsked = true }) }
    }

    // MARK: Home

    private var colors: CircuitPalette { style.circuit }

    private func circuitHome(_ panel: HomePanel, tall: Bool) -> some View {
        VStack(spacing: tall ? 15 : 10) {
            let masthead = typeSize.isAccessibilitySize
                ? AnyLayout(VStackLayout(alignment: .leading, spacing: 12))
                : AnyLayout(HStackLayout(spacing: 12))
            masthead {
                VStack(alignment: .leading, spacing: -5) {
                    Text("MONOPOLY")
                        .font(.system(.caption, design: .rounded, weight: .black))
                        .tracking(3.2).foregroundStyle(colors.accent)
                    Text("DEAL").italic()
                        .font(.system(.largeTitle, design: .rounded, weight: .black))
                        .tracking(-1.4).foregroundStyle(colors.text)
                        .scaleEffect(48.0 / 34, anchor: .topLeading)
                        .padding(.trailing, titleRight)
                        .padding(.bottom, titleBottom)
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Monopoly Deal")
                .accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier("home.wordmark")
                if !typeSize.isAccessibilitySize {
                    if style.circuit.isChristmas {
                        Image(decorative: "ChristmasGarland").resizable().scaledToFit()
                            .frame(minWidth: 0, maxWidth: .infinity, maxHeight: 68)
                            .layoutPriority(-1).allowsHitTesting(false).accessibilityHidden(true)
                    } else { Spacer() }
                }
                Button { app.path.append(.settings) } label: {
                    HStack(spacing: 8) {
                        Image(systemName: style.circuit.isChristmas ? "snowflake" : "paintpalette.fill")
                        Text(style.label).font(.system(.footnote, design: .rounded, weight: .bold))
                    }
                    .foregroundStyle(colors.accent)
                    .padding(.horizontal, 14).frame(minHeight: 44)
                    .background(style.circuit.isChristmas ? Color(hex: style == .christmas_pink ? 0x743656 : 0x7F2639) : colors.seat, in: Capsule())
                }
                .accessibilityLabel("Table appearance: \(style.label)")
                .accessibilityIdentifier("home.appearance")
            }
            if app.firstGameOffer { FirstGameOfferCard() }
            if case let .deal(_, hand, turns) = panel {
                Button { app.startDailyChallenge() } label: {
                    VStack(spacing: 6) {
                        HStack {
                            Text("DAILY DEAL").tracking(1.4)
                            Spacer()
                            Text(Date.now, format: .dateTime.weekday(.abbreviated).month(.abbreviated).day())
                        }
                        .font(.system(.caption, design: .rounded, weight: .heavy))
                        .foregroundStyle(colors.text)
                        HomeDealtHand(cardIds: hand, reduceMotion: reduceMotion || app.preferences.reducedEffects,
                                      fitsCompactWidth: true)
                            .padding(.top, style.circuit.isChristmas ? 35 : 7)
                            .padding(.bottom, style.circuit.isChristmas ? 33 : 0)
                        HStack {
                            Text("\(app.dailyChallenge.triedToday() ? "Tried today · win" : "Win") within \(turns) turns")
                                .font(.system(.subheadline, design: .rounded, weight: .bold))
                                .foregroundStyle(colors.text)
                            Spacer()
                            Label("Play this hand", systemImage: "arrow.up.right")
                                .font(.system(.footnote, design: .rounded, weight: .heavy))
                                .foregroundStyle(colors.accent)
                        }
                    }
                    .padding(.vertical, tall ? 19 : 12)
                    .padding(.horizontal, 16)
                    .background(CircuitMat(colors: colors, villageInset: tall ? 42 : 35))
                    .contentShape(RoundedRectangle(cornerRadius: 21))
                    .accessibilityElement(children: .ignore)
                }
                .buttonStyle(HomePressStyle())
                .accessibilityLabel("Play this hand: Daily Challenge. \(dailyDetail)")
                .accessibilityValue(hand.map {Engine.cardLabel($0, .classic)}.joined(separator: ", "))
                .accessibilityIdentifier("home.playDeal")
            } else {
                preview(panel)
            }
            resumeRoomRow
            if let active = app.activeGame {
                Button { app.resumeActive() } label: {
                    CircuitEntry(title: "Continue Game", detail: "\(active.gameState.resolvedVariant.label) · \(active.gameState.players.count) players · Turn \(active.gameState.turnCount)",
                                 symbol: "play.fill", colors: colors, primary: true)
                }
                .buttonStyle(CircuitButtonStyle(colors: colors, primary: true))
                .accessibilityIdentifier("home.continue")
            }
            VStack(spacing: 9) {
                Button { app.path.append(.setup) } label: {
                    CircuitEntry(title: "Pass and Play", detail: "One device · 2–5 players", symbol: "rectangle.stack.fill",
                                 colors: colors, primary: app.activeGame == nil)
                }
                .buttonStyle(CircuitButtonStyle(colors: colors, primary: app.activeGame == nil))
                .accessibilityIdentifier("home.newGame")
                Button { app.path.append(.online) } label: {
                    CircuitEntry(title: "Play with friends", detail: "Online or Nearby", symbol: "person.2.fill", colors: colors)
                }
                .buttonStyle(CircuitButtonStyle(colors: colors))
                .accessibilityIdentifier("home.online")
                practiceRow
                Button { app.path.append(.school) } label: {
                    CircuitEntry(title: "Table School", detail: "Practice a decision", symbol: "book", colors: colors)
                }
                .buttonStyle(CircuitButtonStyle(colors: colors))
                .accessibilityIdentifier("home.school")
                if case .deal = panel { EmptyView() } else { dailyRow(app.dailyChallenge) }
            }
            Divider().padding(.top, 3)
            utilityRow
        }
    }

    private func preview(_ panel: HomePanel) -> some View {
        HomePanelView(
            panel: panel,
            style: style,
            reduceMotion: reduceMotion || app.preferences.reducedEffects,
            playDeal: { app.startDailyChallenge() },
            openStats: { app.path.append(.stats) },
            dailyAccessibilityValue: polishHome ? dailyDetail : nil,
            triedToday: app.dailyChallenge.triedToday()
        )
    }

    // MARK: Play

    /// One gold button: Resume while a game is in progress, otherwise Pass and Play.
    @ViewBuilder
    private var playButtons: some View {
        if let active = app.activeGame {
            resumeButton(active)
            if !polishHome {
                Button {
                    app.path.append(.setup)
                } label: {
                    Label("Pass and Play", systemImage: "rectangle.on.rectangle")
                        .font(.headline.weight(.bold))
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity, minHeight: 50)
                        .dealGlass(interactive: true, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                        .contentShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                }
                .buttonStyle(HomePressStyle())
                .accessibilityIdentifier("home.newGame")
            }
        } else {
            Button {
                app.path.append(.setup)
            } label: {
                goldSurface(
                    Label("Pass and Play", systemImage: "suit.spade.fill")
                        .font(.system(.title3, design: .rounded, weight: .heavy))
                        .frame(maxWidth: .infinity, minHeight: 60)
                )
            }
            .buttonStyle(HomePressStyle())
            .accessibilityIdentifier("home.newGame")
        }
    }

    private var resumeRoomRow: some View {
        TimelineView(.periodic(from: .now, by: 15)) { context in
            if let room = app.roomToReturnTo(at: context.date) {
                Button {
                    Task { await app.resumeStoredRoom() }
                } label: {
                    HomeRow(title: "Back to Room", detail: room.roomCode, icon: "person.2.fill", accent: style.accent)
                }
                .buttonStyle(HomePressStyle())
                .glassPanel(cornerRadius: 16)
                .disabled(app.onlineBusy)
                .accessibilityIdentifier("home.resumeRoom")
                if let message = app.onlineError {
                    Text(message)
                        .font(.footnote)
                        .foregroundStyle(Palette.danger)
                        .accessibilityIdentifier("home.roomError")
                }
            } else if let message = app.onlineError {
                Text(message)
                    .font(.footnote)
                    .foregroundStyle(Palette.danger)
                    .accessibilityIdentifier("home.roomError")
            }
        }
    }

    private func resumeButton(_ active: ActiveGame) -> some View {
        Button {
            app.resumeActive()
        } label: {
            goldSurface(
                HStack(spacing: 12) {
                    Image(systemName: "play.fill")
                        .font(.system(size: 16, weight: .black))
                        .foregroundStyle(Palette.gold)
                        .frame(width: 38, height: 38)
                        .background(Circle().fill(Palette.ink))
                    VStack(alignment: .leading, spacing: 2) {
                        Text(polishHome ? "Continue game" : "Resume game")
                            .font(.headline.weight(.heavy))
                        Text("\(active.gameState.resolvedVariant.label) · \(active.gameState.players.count) players · Turn \(active.gameState.turnCount)")
                            .font(.footnote.weight(.medium))
                    }
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.right")
                        .font(.headline)
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
                .frame(maxWidth: .infinity, minHeight: 66)
            )
        }
        .buttonStyle(HomePressStyle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Continue Game")
        .accessibilityValue("\(active.gameState.players.map(\.name).joined(separator: ", ")), turn \(active.gameState.turnCount)")
        .accessibilityAddTraits(.isButton)
        .accessibilityIdentifier("home.continue")
    }

    private func goldSurface(_ content: some View) -> some View {
        let shape = RoundedRectangle(cornerRadius: 16, style: .continuous)
        return content
            .foregroundStyle(Palette.ink)
            .background(
                shape
                    .fill(Palette.gold)
                    .shadow(color: Palette.goldDeep, radius: 0, y: 3)
                    .shadow(color: .black.opacity(0.3), radius: 11, y: 8)
            )
            .overlay(shape.strokeBorder(.white.opacity(0.35), lineWidth: 1))
            .contentShape(shape)
    }

    // MARK: Ways to play

    private func modeList(_ panel: HomePanel) -> some View {
        let featuredDaily: Bool
        if case .deal = panel { featuredDaily = true } else { featuredDaily = false }
        return VStack(spacing: 0) {
            if polishHome && app.activeGame != nil {
                Button {
                    app.path.append(.setup)
                } label: {
                    HomeRow(title: "Pass and Play", detail: "One device", icon: "rectangle.on.rectangle", accent: style.accent)
                }
                .buttonStyle(HomePressStyle())
                .accessibilityIdentifier("home.newGame")
                divider
            }
            practiceRow
            divider
            Button {
                app.path.append(.school)
            } label: {
                HomeRow(title: "Table School", detail: "Practice a decision", icon: "book", accent: style.accent)
            }
            .buttonStyle(HomePressStyle())
            .accessibilityIdentifier("home.school")
            divider
            onlineRow
            if !ReleaseExperience.friendsHub {
                divider
                nearbyRow
            }
            if !polishHome || !featuredDaily {
                divider
                dailyRow(app.dailyChallenge)
            }
        }
        .glassPanel(cornerRadius: 18)
    }

    private var divider: some View {
        Rectangle().fill(.white.opacity(0.09)).frame(height: 1)
    }

    private var practiceRow: some View {
        Button {
            practiceOptions = true
        } label: {
            CircuitEntry(title: "Practice", detail: "Classic or No Mercy · vs. bot", symbol: "cpu", colors: colors)
        }
        .buttonStyle(CircuitButtonStyle(colors: colors))
        .accessibilityIdentifier("home.practice")
        .confirmationDialog("Practice Against a Bot", isPresented: $practiceOptions, titleVisibility: .visible) {
            Button("Classic, Easy") { app.startPractice() }
                .accessibilityIdentifier("practice.classicEasy")
            Button("Classic, Hard") { app.startPractice(hard: true) }
            Button("No Mercy, Easy") { app.startPractice(variant: .no_mercy) }
                .accessibilityIdentifier("practice.noMercyEasy")
            Button("No Mercy, Hard") { app.startPractice(variant: .no_mercy, hard: true) }
            Button("Cancel", role: .cancel) {}
        }
    }

    private var onlineRow: some View {
        Button {
            app.path.append(.online)
        } label: {
            if ReleaseExperience.friendsHub {
                HomeRow(title: "Play with friends", detail: "Join, host or find a nearby table", icon: "person.2.fill", accent: style.accent)
            } else {
                HomeRow(title: "Online", detail: "Play with friends", icon: "globe", accent: style.accent)
            }
        }
        .buttonStyle(HomePressStyle())
        .accessibilityIdentifier("home.online")
    }

    /// Phones close together, with no internet. iOS only.
    private var nearbyRow: some View {
        Button {
            app.path.append(.nearby)
        } label: {
            HomeRow(title: "Nearby", detail: "Bluetooth and Wi-Fi on. No internet needed.", icon: "antenna.radiowaves.left.and.right", accent: style.accent)
        }
        .buttonStyle(HomePressStyle())
        .accessibilityIdentifier("home.nearby")
    }

    private func dailyRow(_ daily: DailyChallenge) -> some View {
        Button {
            app.startDailyChallenge()
        } label: {
            HomeRow(
                title: "Daily Challenge",
                detail: daily.completed ? daily.bestWinTurnCount.map { "Beaten in \($0) turns" } ?? "Completed today"
                    : "\(daily.triedToday() ? "Tried today · win" : "Win") within \(daily.targetTurns) turns",
                icon: daily.completed ? "checkmark" : "calendar",
                accent: style.accent,
                badge: daily.completed || daily.triedToday() ? nil : "Today"
            )
        }
        .buttonStyle(HomePressStyle())
        .accessibilityLabel("Daily Challenge")
        .accessibilityValue(dailyDetail)
        .accessibilityIdentifier("home.daily")
    }

    private var dailyDetail: String {
        let challenge = app.dailyChallenge
        if challenge.completed { return challenge.bestWinTurnCount.map { "Beaten today in \($0) turns." } ?? "Completed today." }
        if challenge.triedToday() {
            let best = challenge.bestWinTurnCount.map { " Best win: \($0)." } ?? ""
            return "Tried today. Win within \(challenge.targetTurns) turns.\(best)"
        }
        if let best = challenge.bestWinTurnCount { return "Win within \(challenge.targetTurns) turns. Best win: \(best)." }
        return "Today's deal: win within \(challenge.targetTurns) turns."
    }

    // MARK: Menu

    private var utilityRow: some View {
        let row = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(spacing: 4)) : AnyLayout(HStackLayout(spacing: 4))
        return row {
            utility("Saved", spoken: "Saved Games", icon: "archivebox.fill", id: "home.saved") { app.path.append(.saved) }
            utility("Stats", icon: "chart.bar.fill", id: "home.stats") { app.path.append(.stats) }
            utility("Rules", icon: "book.fill", id: "home.rules") { showRules = true }
            utility("Settings", icon: "gearshape.fill", id: "home.settings") { app.path.append(.settings) }
        }
    }

    private func utility(_ title: String, spoken: String? = nil, icon: String, id: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: 5) {
                Image(systemName: icon)
                    .font(.title3)
                    .accessibilityHidden(true)
                Text(title)
                    .font(.caption.weight(.semibold))
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .foregroundStyle(colors.secondary)
            .frame(maxWidth: .infinity, minHeight: 52)
            .contentShape(Rectangle())
        }
        .buttonStyle(HomePressStyle())
        .accessibilityLabel(spoken ?? title)
        .accessibilityIdentifier(id)
    }
}

// MARK: Setup

struct SetupView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        @Bindable var app = app
        ZStack {
            TableBackground(style: app.preferences.tableStyle)
            ScrollView {
                VStack(spacing: 18) {
                    VStack(spacing: 8) {
                        SectionTitle(text: "Game")
                        Picker("Game", selection: $app.setup.variant) {
                            ForEach(GameVariant.allCases, id: \.self) { Text($0.label).tag($0) }
                        }
                        .pickerStyle(.segmented)
                        .accessibilityIdentifier("setup.variant")
                        Text(app.setup.variant == .classic
                            ? "The original: 106 cards and three sets to win."
                            : "115 cards, debt chips, Shacks and far nastier action cards.")
                            .font(.footnote)
                            .foregroundStyle(SoftWhite(0.7))
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }

                    VStack(spacing: 8) {
                        SectionTitle(text: "Players")
                        Picker("Number of players", selection: $app.setup.playerCount) {
                            ForEach(2...5, id: \.self) { Text("\($0)").tag($0) }
                        }
                        .pickerStyle(.segmented)
                        .accessibilityIdentifier("setup.count")
                        VStack(spacing: 8) {
                            ForEach(app.setup.seats) { seat in
                                if let index = app.setup.seatIds.firstIndex(of: seat.id) {
                                    playerRow(index)
                                        .contentShape(Rectangle())
                                }
                            }
                            .reorderable()
                        }
                        .reorderContainer(for: SetupSeat.self) { difference in
                            if app.setup.reorder(difference.reordered(app.setup.seats.map(\.id))) {
                                app.feedback(.tap)
                            }
                        }
                    }

                    Text(seatingNote)
                        .font(.footnote)
                        .foregroundStyle(SoftWhite(0.7))
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .accessibilityIdentifier("setup.seating")

                    VStack(spacing: 8) {
                        SectionTitle(text: "Pace")
                        Picker("Turn timer", selection: $app.setup.speedMode) {
                            Text("No Limit").tag(false)
                            Text("Speed").tag(true)
                        }
                        .pickerStyle(.segmented)
                        .accessibilityIdentifier("setup.speed")
                        Text(app.setup.speedMode
                            ? "When time runs out, a bot moves for you."
                            : "A clock shows how long each turn is taking, with no limit.")
                            .font(.footnote)
                            .foregroundStyle(SoftWhite(0.7))
                            .frame(maxWidth: .infinity, alignment: .leading)
                        if app.setup.speedMode {
                            TurnTimerSlider(seconds: app.setup.speedSeconds) { app.setup.speedSeconds = $0 }
                        }
                        Picker("Match length", selection: $app.setup.bestOfThree) {
                            Text("Single Game").tag(false)
                            Text("Best of Three").tag(true)
                        }
                        .pickerStyle(.segmented)
                        .accessibilityIdentifier("setup.bestOf")
                    }

                    if app.setup.variant == .classic && app.preferences.customRulesEnabled {
                        VStack(spacing: 8) {
                            SectionTitle(text: "Custom Rules")
                            ruleStepper("Sets to win", value: $app.setup.winCompleteSets, range: 2...5)
                            ruleStepper("Hand limit", value: $app.setup.maxHandAtEndTurn, range: 4...12)
                            ruleStepper("Plays per turn", value: $app.setup.maxPlaysPerTurn, range: 1...6)
                        }
                    }

                    Button {
                        app.startFromSetup()
                    } label: {
                        Label("Deal the Cards", systemImage: "suit.spade.fill")
                    }
                    .buttonStyle(CircuitButtonStyle(colors: app.preferences.tableStyle.circuit, primary: true))
                    .accessibilityIdentifier("setup.start")
                }
                .padding(18)
                .frame(maxWidth: 560)
                .frame(maxWidth: .infinity)
            }
        }
        .scrollDismissesKeyboard(.interactively)
        .navigationTitle("Pass and Play")
        .navigationBarTitleDisplayMode(.inline)
    }

    private var seatingNote: String {
        let seats = app.setup.controllers.prefix(app.setup.playerCount)
        let people = seats.filter { $0 == .human }.count
        var note = switch people {
        case 0: "Bots only: you watch them play."
        case 1: "One person against bots."
        default: "Pass and Play: \(people) people share this device and pass it on each turn."
        }
        if people < seats.count { note += " Easy bots suit learning; Hard bots think ahead before each play." }
        return note
    }

    private func playerRow(_ index: Int) -> some View {
        @Bindable var app = app
        let line = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8)) : AnyLayout(HStackLayout(spacing: 8))
        return VStack(spacing: 8) {
            line {
                if app.setup.playerCount > 1 { TurnPosition(position: index + 1) }
                PlayerAvatar(name: app.setup.names[index], isBot: app.setup.controllers[index] == .bot)
                TextField(app.setup.controllers[index] == .bot ? "Random bot name" : "Player \(index + 1)", text: $app.setup.names[index])
                    .textInputAutocapitalization(.words)
                    .autocorrectionDisabled()
                    .font(.body.weight(.semibold))
                    .foregroundStyle(.white)
                    .accessibilityIdentifier("setup.name.\(index)")
                Picker("Controlled by", selection: Binding(
                    get: { app.setup.controllers[index] },
                    set: { app.setup.setController($0, at: index) }
                )) {
                    Text("Human").tag(PlayerController.human)
                    Text("Bot").tag(PlayerController.bot)
                }
                .pickerStyle(.menu)
                // The name field gives way, so Human and Bot stay on one line.
                .fixedSize()
                .accessibilityIdentifier("setup.controller.\(index)")
                if app.setup.playerCount > 1 {
                    // The same move as holding and dragging the card, for anyone who'd rather tap.
                    Menu {
                        Button("Move Up", systemImage: "arrow.up") { moveSeat(index, by: -1) }
                            .disabled(index == 0)
                        Button("Move Down", systemImage: "arrow.down") { moveSeat(index, by: 1) }
                            .disabled(index == app.setup.playerCount - 1)
                    } label: {
                        Image(systemName: "arrow.up.arrow.down")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(SoftWhite(0.75))
                            .frame(width: 44, height: 44)
                            .contentShape(Rectangle())
                    }
                    .accessibilityLabel("Turn order")
                    .accessibilityIdentifier("setup.move.\(index)")
                }
            }
            if app.setup.controllers[index] == .bot {
                Picker("Difficulty", selection: $app.setup.difficulties[index]) {
                    Text("Easy").tag(BotDifficulty.easy)
                    Text("Hard").tag(BotDifficulty.hard)
                }
                .pickerStyle(.segmented)
            }
        }
        .padding(12)
        .glassPanel(cornerRadius: 16)
    }

    private func moveSeat(_ index: Int, by step: Int) {
        withAnimation(.snappy) {
            if app.setup.move(index, by: step) { app.feedback(.tap) }
        }
    }

    private func ruleStepper(_ title: String, value: Binding<Int>, range: ClosedRange<Int>) -> some View {
        Stepper("\(title): \(value.wrappedValue)", value: value, in: range)
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(.white)
            .padding(12)
            .glassPanel(cornerRadius: 14)
    }
}

// MARK: Saved games

struct SavedGamesView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    var duringGame: Bool

    @State private var renaming: SavedSlot?
    @State private var newName = ""
    @State private var deleted: DeletedSave?
    @State private var overwriting: SavedSlot?
    @State private var message: String?

    var body: some View {
        ZStack {
            TableBackground(style: app.preferences.tableStyle)
            ScrollView {
                VStack(spacing: 10) {
                    if duringGame {
                        Button {
                            message = app.saveToNewSlot() ? "Game saved." : "All 5 slots are full. Overwrite one below."
                        } label: {
                            Label("Save to a New Slot", systemImage: "square.and.arrow.down")
                        }
                        .buttonStyle(PrimaryButtonStyle())
                        .accessibilityIdentifier("saves.new")
                    }
                    if let message {
                        Text(message)
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(SoftWhite(0.85))
                    }
                    if !duringGame, let active = app.activeGame {
                        inProgressRow(active)
                    }
                    if app.savedSlots.isEmpty && (duringGame || app.activeGame == nil) {
                        ContentUnavailableView("No Saved Games", systemImage: "square.stack", description: Text("Save a game from the table menu to keep up to 5 at once."))
                            .padding(.top, 50)
                    }
                    ForEach(app.savedSlots) { slot in slotRow(slot) }
                }
                .padding(18)
                .frame(maxWidth: 560)
                .frame(maxWidth: .infinity)
            }
            .swipeActionsContainer()
        }
        .safeAreaInset(edge: .bottom) {
            if let deleted { undoBar(deleted) }
        }
        .animation(.snappy(duration: 0.2), value: deleted?.id)
        .task(id: deleted?.id) {
            // Undo stays for a few seconds. VoiceOver users keep it until they leave the screen,
            // since a timed control is hard to reach by swiping.
            guard deleted != nil, !UIAccessibility.isVoiceOverRunning else { return }
            try? await Task.sleep(for: .seconds(6))
            if !Task.isCancelled { deleted = nil }
        }
        .navigationTitle("Saved Games")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if duringGame {
                ToolbarItem(placement: .topBarTrailing) { Button("Done") { dismiss() } }
            }
        }
        .onAppear {
            app.savedSlots = app.store.savedSlots()
            if !duringGame { app.activeGame = app.store.loadActiveGame() }
        }
        .alert("Rename Slot", isPresented: Binding(get: { renaming != nil }, set: { if !$0 { renaming = nil } })) {
            TextField("Name", text: $newName)
            Button("Rename") { if let renaming { app.renameSlot(renaming, name: newName) } }
            Button("Cancel", role: .cancel) {}
        }
        .alert("Overwrite This Save?", isPresented: Binding(get: { overwriting != nil }, set: { if !$0 { overwriting = nil } }), presenting: overwriting) { slot in
            Button("Overwrite", role: .destructive) { app.overwriteSlot(slot) }
            Button("Cancel", role: .cancel) {}
        } message: { slot in
            Text("\(slot.name) will be replaced with the current game.")
        }
    }

    /// The autosaved game Continue Playing resumes, so See All never opens to an empty list.
    private func inProgressRow(_ active: ActiveGame) -> some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 3) {
                Text("In Progress")
                    .font(.caption2.weight(.bold))
                    .textCase(.uppercase)
                    .foregroundStyle(Palette.gold)
                Text("\(active.gameState.resolvedVariant.label) Game")
                    .font(.subheadline.weight(.bold))
                    .foregroundStyle(.white)
                    .lineLimit(1)
                Text("\(active.gameState.players.count) players · Turn \(active.gameState.turnCount)")
                    .font(.caption)
                    .foregroundStyle(SoftWhite(0.65))
            }
            Spacer(minLength: 6)
            Button {
                app.resumeActive()
            } label: {
                Label("Resume", systemImage: "play.fill")
            }
            .buttonStyle(.glass)
            .accessibilityLabel("Resume \(active.gameState.resolvedVariant.label) Game")
            .accessibilityIdentifier("saves.inProgress")
            Menu {
                Button("Delete", systemImage: "trash", role: .destructive) { deleteActive() }
            } label: {
                Image(systemName: "ellipsis.circle")
                    .font(.title3)
                    .foregroundStyle(SoftWhite(0.85))
                    .frame(width: 44, height: 44)
            }
            .accessibilityLabel("More for \(active.gameState.resolvedVariant.label) Game")
            .accessibilityIdentifier("saves.inProgress.more")
        }
        .padding(12)
        .glassPanel(cornerRadius: 16)
        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Palette.gold.opacity(0.45), lineWidth: 1))
        .swipeActions {
            Button("Delete", systemImage: "trash", role: .destructive) { deleteActive() }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("saves.inProgressRow")
    }

    private func slotRow(_ slot: SavedSlot) -> some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 3) {
                Text(slot.name)
                    .font(.subheadline.weight(.bold))
                    .foregroundStyle(.white)
                    .lineLimit(2)
                Text("\(slot.gameState.resolvedVariant.label) · \(Date(timeIntervalSince1970: slot.updatedAt / 1000).formatted(date: .abbreviated, time: .shortened))")
                    .font(.caption)
                    .foregroundStyle(SoftWhite(0.65))
            }
            Spacer(minLength: 6)
            if !duringGame {
                Button("Load") {
                    app.loadSlot(slot)
                }
                .buttonStyle(.glass)
                .accessibilityIdentifier("saves.load")
            }
            Menu {
                if duringGame {
                    Button("Save Over This", systemImage: "square.and.arrow.down") { overwriting = slot }
                }
                Button("Rename", systemImage: "pencil") {
                    newName = slot.name
                    renaming = slot
                }
                Button("Delete", systemImage: "trash", role: .destructive) { delete(slot) }
            } label: {
                Image(systemName: "ellipsis.circle")
                    .font(.title3)
                    .foregroundStyle(SoftWhite(0.85))
                    .frame(width: 44, height: 44)
            }
            .accessibilityLabel("More for \(slot.name)")
        }
        .padding(12)
        .glassPanel(cornerRadius: 16)
        .swipeActions {
            Button("Delete", systemImage: "trash", role: .destructive) { delete(slot) }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("saves.slot")
    }

    // MARK: Delete and Undo

    /// The last save deleted here. Deleting is immediate and Undo puts it back, so there's no dialog.
    struct DeletedSave: Identifiable {
        enum Kind { case slot(SavedSlot, index: Int), active(ActiveGame) }
        let id = UUID()
        let kind: Kind
        let label: String
    }

    private func delete(_ slot: SavedSlot) {
        let index = app.deleteSlot(slot)
        show(DeletedSave(kind: .slot(slot, index: index), label: slot.name))
    }

    private func deleteActive() {
        guard let game = app.deleteActiveGame() else { return }
        show(DeletedSave(kind: .active(game), label: "\(game.gameState.resolvedVariant.label) Game"))
    }

    private func show(_ deletion: DeletedSave) {
        message = nil
        deleted = deletion
        AccessibilityNotification.Announcement("Deleted \(deletion.label). Undo is available.").post()
    }

    private func undo(_ deletion: DeletedSave) {
        switch deletion.kind {
        case .slot(let slot, let index):
            if !app.restoreSlot(slot, at: index) {
                message = "All \(DealStore.maxSavedSlots) slots are full now, so \(slot.name) can't come back."
            }
        case .active(let game):
            app.restoreActiveGame(game)
        }
        deleted = nil
    }

    private func undoBar(_ deletion: DeletedSave) -> some View {
        HStack(spacing: 12) {
            Text("Deleted \(deletion.label)")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(.white)
                .lineLimit(1)
            Spacer(minLength: 6)
            Button("Undo") { undo(deletion) }
                .font(.subheadline.weight(.bold))
                .foregroundStyle(Palette.gold)
                .frame(minHeight: 44)
                .contentShape(Rectangle())
                .accessibilityIdentifier("saves.undo")
        }
        .padding(.leading, 16)
        .padding(.trailing, 8)
        .padding(.vertical, 8)
        .glassPanel(cornerRadius: 16)
        .frame(maxWidth: 520)
        .padding(.horizontal, 18)
        .padding(.bottom, 8)
        .transition(.move(edge: .bottom).combined(with: .opacity))
    }
}

// MARK: Settings

struct SettingsView: View {
    // A match can change device preferences, but not game setup or saved data.
    private let duringGame: Bool
    @Environment(AppModel.self) private var app
    @State private var confirmClear = false
    @State private var feedback = ""
    @Environment(\.openURL) private var openURL

    init(duringGame: Bool = false) {
        self.duringGame = duringGame
    }

    private func sendFeedback() {
        var parts = URLComponents()
        parts.scheme = "mailto"
        parts.path = "tblsemail@gmail.com"
        parts.queryItems = [
            URLQueryItem(name: "subject", value: "Monopoly Deal feedback"),
            URLQueryItem(name: "body", value: feedback.trimmingCharacters(in: .whitespacesAndNewlines) + "\n\n---\nSent from the iOS app"),
        ]
        if let url = parts.url { openURL(url) }
    }

    @ViewBuilder private var quickPreferences: some View {
        @Bindable var app = app
        Section("Table") {
            let reducedEffects = $app.preferences.reducedEffects
            Button {
                reducedEffects.wrappedValue.toggle()
            } label: {
                HStack {
                    Text("Reduce Effects")
                    Spacer()
                    Toggle("Reduce Effects", isOn: reducedEffects)
                        .labelsHidden()
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                }
                .frame(minHeight: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityRepresentation {
                Toggle("Reduce Effects", isOn: reducedEffects)
                    .accessibilityIdentifier("settings.reducedEffects")
            }
            if UIDevice.current.userInterfaceIdiom == .phone {
                Toggle("Landscape Table", isOn: $app.preferences.landscapeTable)
                    .accessibilityIdentifier("settings.landscape")
            }
        }
        Section("Feedback") {
            Toggle("Sound", isOn: $app.preferences.soundEnabled)
            Toggle("Haptics", isOn: $app.preferences.hapticsEnabled)
            if app.preferences.soundEnabled || app.preferences.hapticsEnabled {
                HStack {
                    Button("Try payment") { app.feedback(.pay) }
                    Spacer()
                    Button("Try block") { app.feedback(.block) }
                }
                .buttonStyle(.borderless)
                .frame(minHeight: 44)
            }
        }
    }

    var body: some View {
        @Bindable var app = app
        Form {
            if duringGame {
                Section {
                    NavigationLink {
                        ScrollView {
                            CircuitAppearance().padding(16)
                            Text("Only your view changes. The game continues.")
                                .font(.footnote).foregroundStyle(.secondary)
                        }
                        .background(TableBackground(style: app.preferences.tableStyle))
                        .navigationTitle("Appearance")
                        .navigationBarTitleDisplayMode(.inline)
                    } label: {
                        HStack {
                            Label("Appearance", systemImage: "paintpalette.fill")
                            Spacer()
                            Text(app.preferences.tableStyle.label).foregroundStyle(app.preferences.tableStyle.accent)
                        }
                    }
                    .accessibilityIdentifier("settings.appearance")
                }
                quickPreferences
            } else {
                Section {
                    CircuitAppearance()
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Color.clear)
                        .listRowSeparator(.hidden)
                }
            }
            if !duringGame { quickPreferences }
            Section {
                Toggle("Confirm Risky Plays", isOn: $app.preferences.confirmRiskyActions)
                Toggle("Coach Hints", isOn: $app.preferences.coachEnabled)
                    .accessibilityIdentifier("settings.coach")
                if app.preferences.coachEnabled {
                    Toggle("Thorough Coach", isOn: $app.preferences.hardCoach)
                }
                if !duringGame {
                    Toggle("Custom Classic Rules", isOn: $app.preferences.customRulesEnabled)
                }
            } header: {
                Text("Gameplay")
            } footer: {
                if !duringGame {
                    Text("Custom rules add sets to win, hand limit and plays per turn to Pass and Play. No Mercy always uses the official rules.")
                }
            }
            if !duringGame {
                Section {
                    TextField("Bugs, ideas, anything", text: $feedback, axis: .vertical)
                        .lineLimit(3...8)
                        .accessibilityIdentifier("settings.feedback")
                    Button("Email the Developer") { sendFeedback() }
                        .disabled(feedback.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                } header: {
                    Text("Send Feedback")
                } footer: {
                    Text("Opens your email app with the message ready to send.")
                }
                ReportSettingsSection()
                Section("Data") {
                    Button("Clear Stats and History", role: .destructive) { confirmClear = true }
                }
                Section("About") {
                    LabeledContent("Version", value: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")
                }
            }
        }
        .scrollContentBackground(.hidden)
        .tint(app.preferences.tableStyle.accent)
        .background(TableBackground(style: app.preferences.tableStyle))
        .navigationTitle("Settings")
        .navigationBarTitleDisplayMode(.inline)
        .confirmationDialog("Clear all stats, match history, achievements and today's challenge?", isPresented: $confirmClear, titleVisibility: .visible) {
            Button("Clear Everything", role: .destructive) { app.clearStats() }
            Button("Cancel", role: .cancel) {}
        }
    }
}

// MARK: Rules

struct RulesView: View {
    @State private var search = ""
    /// Present where a new game can be started, so the walkthrough can be reopened.
    var onStartFirstGame: (() -> Void)? = nil
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollViewReader { reader in
            List {
                if !search.isEmpty {
                    RulesActionCards(query: search)
                } else {
                if let onStartFirstGame {
                    Button("Play a guided first game", systemImage: "graduationcap") {
                        onStartFirstGame()
                        dismiss()
                    }
                    .accessibilityIdentifier("rules.walkthrough")
                }
                Section("Your Turn") {
                    rule("Draw 2 cards, or 5 if your hand is empty.").id("turn")
                    rule("Play up to 3 cards: to your Bank, your properties, or as actions.")
                    rule("End with no more than 7 cards. Discard any extra.")
                    rule("The first player with 3 complete sets of different colors wins.")
                }
                Section("Sets and Rent") {
                    rule("Rent rises with each property you hold in a color. The amounts run from one card to a full set.").id("sets")
                    ForEach(PropertyColor.allCases, id: \.self) { color in
                        HStack {
                            RoundedRectangle(cornerRadius: 3).fill(color.tint).frame(width: 16, height: 22)
                            Text(color.label).font(.subheadline.weight(.semibold))
                            Spacer()
                            Text("Set of \(color.setSize)").font(.caption).foregroundStyle(.secondary)
                            Text(color.rentScale.map { "$\($0)" }.joined(separator: " / "))
                                .font(.footnote.monospacedDigit())
                                .frame(minWidth: 100, alignment: .trailing)
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
                Section("Classic") {
                    rule("Property cards, including Wilds, can't be banked. Any-color Wilds can't complete a set on their own.").id("classic")
                    rule("Two-color Rent charges everyone. Any-color Rent charges one player.")
                    rule("Each complete set except Railroads and Utilities can hold one House and one Hotel. A Hotel needs a House.")
                    rule("During your action phase, select a Wild on your table to move it to another allowed color. Moving it costs no play and can break a set.")
                    rule("An any-color Wild on its own earns no rent.")
                    rule("If you can't pay in full, you pay everything you have.")
                }
                Section("No Mercy") {
                    rule("Everyone starts with 3 debt chips. If you can't pay in full, you pay all you can and take a chip.").id("noMercy")
                    rule("After drawing, repay debts before other plays. Each repayment card uses one of your plays.")
                    rule("Every-color Wilds can't complete a set on their own or be used as payment.")
                    rule("Shacks add $5 rent and move with the property they're on. A complete set can hold one Shack.")
                    rule("Each player gets their own Just Say No chance against effects that hit everyone.")
                }
                Section("Interruptions") {
                    rule("Just Say No: cancel an action against you, or answer another player's Just Say No.").id("interruptions")
                    rule("Payment: the target chooses which Bank cards and properties to pay with, and gets no change back.")
                    rule("Complete sets are safe from Sly Deal and Forced Deal, but not from Deal Breaker.")
                }
                RulesActionCards()
                }
            }
            .searchable(text: $search, prompt: "Find an action card")
            .navigationTitle("Rules")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Menu("Topics", systemImage: "list.bullet") {
                        ForEach([("Your turn", "turn"), ("Sets and rent", "sets"), ("Classic", "classic"), ("No Mercy", "noMercy"),
                                 ("Just Say No and payment", "interruptions"), ("Action cards", "cards")], id: \.1) { topic in
                            Button(topic.0) { withAnimation { reader.scrollTo(topic.1, anchor: .top) } }
                        }
                    }
                    .accessibilityIdentifier("rules.topics")
                }
                ToolbarItem(placement: .topBarTrailing) { Button("Done") { dismiss() } }
            }
            }
        }
    }

    private func rule(_ text: String) -> some View {
        Text(text).font(.subheadline)
    }
}
