import DealEngine
import DealOnline
import DealStats
import SwiftUI

/// Hosts a local game: the table, then the pass-and-play screen and results on top.
struct LocalGameView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var match: LocalMatch
    @State private var replay: ReplayRequest?

    private var primaryTitle: String {
        if match.mode == .daily_challenge { return dailyIsCurrent ? "Try Again" : "Play Today's Deal" }
        if let series = match.options.series, series.bestOf > 1, series.winnerId == nil { return "Next Game" }
        return match.options.series != nil ? "New Series" : "Rematch"
    }

    private var dailyIsCurrent: Bool {
        guard let game = match.game else { return true }
        return DailyChallenge.dayString(Date(timeIntervalSince1970: game.createdAt / 1000)) == app.store.dailyChallenge().day
    }

    private var dailyResults: DailyResultPresentation? {
        guard let game = match.game, match.mode == .daily_challenge else { return nil }
        let challenge = DailyChallenge.current(nil, now: Date(timeIntervalSince1970: game.createdAt / 1000))
        let playerWon = game.players.first { $0.id == game.winnerId }?.controller != .bot && game.winnerId != nil
        return DailyResultPresentation(
            reached: playerWon && game.turnCount <= challenge.targetTurns,
            target: challenge.targetTurns, turns: game.turnCount,
            attempts: dailyIsCurrent ? app.store.dailyChallenge().attempts : nil
        )
    }

    var body: some View {
        ZStack {
            #if DEBUG && targetEnvironment(simulator)
            // Reserve the live room bar at this isolated fixture's real height.
            let roomBar = ClubFixture.slySeats == nil ? nil : AnyView(Text("Local room fixture").font(.caption).frame(height: 44))
            #else
            let roomBar: AnyView? = nil
            #endif
            TableView(session: match, extras: roomBar) {
                app.closeLocalMatch()
            }
            .allowsHitTesting(match.winningPlay == nil && !match.shouldShowShield && match.summary == nil)
            // The shield and the results own accessibility while they cover the table.
            .accessibilityHidden(true, isEnabled: match.winningPlay != nil || match.shouldShowShield || match.summary != nil)
            // A tip takes its own strip, so the table moves down instead of being covered.
            .safeAreaInset(edge: .top, spacing: 4) {
                if app.firstGameTips && match.winningPlay == nil && match.summary == nil && !match.shouldShowShield {
                    FirstGameTipBanner(match: match)
                }
            }
            if match.shouldShowShield {
                PassDeviceShield(match: match)
                    .transition(.opacity)
            }
            if let play = match.winningPlay {
                WinningPlayView(play: play, reducedMotion: reduceMotion || app.preferences.reducedEffects, onFinish: match.showWinResults)
                    .zIndex(10)
            } else if let summary = match.summary, let game = match.game {
                let source = StatsBuilder.matchRecord(game, mode: match.mode, surface: .local)
                PostGameView(
                    summary: summary,
                    game: game,
                    unlocked: match.unlocked,
                    primaryTitle: primaryTitle,
                    newUnlocks: match.newUnlocks,
                    series: match.options.series,
                    dailyResult: dailyResults,
                    onWatchReplay: match.log.map { log in { replay = ReplayRequest(log: log, source: source, modeLabel: match.mode.label) } },
                    onReviewMatch: match.log.flatMap { log -> (() -> Void)? in
                        guard !match.isRetry, GameReviewModel.eligible(log, source: source) else { return nil }
                        return { replay = ReplayRequest(log: log, source: source, modeLabel: match.mode.label, review: true) }
                    },
                    onPrimary: {
                        if match.mode == .daily_challenge { app.startDailyChallenge() }
                        else { app.rematch() }
                    },
                    onClose: { app.closeLocalMatch() }
                )
                .transition(.opacity)
                .zIndex(10)
            }
        }
        .overlay(alignment: .top) { if !match.isGameOver { GameSwitchBar() } }
        .modifier(GameSwitchQuestion())
        .animation(.easeInOut(duration: 0.25), value: match.shouldShowShield)
        .animation(reduceMotion || app.preferences.reducedEffects ? nil : .easeInOut(duration: 0.2), value: match.winningPlay == nil && match.summary != nil)
        .fullScreenCover(item: $replay) { request in
            ReplayView(log: request.log, source: request.source, modeLabel: request.modeLabel, review: request.review)
                .environment(app)
        }
    }
}

/// Hides the table between players, so the next one can take the phone without seeing a hand.
struct PassDeviceShield: View {
    @Environment(AppModel.self) private var app
    var match: LocalMatch

    var body: some View {
        ZStack {
            TableBackground(style: app.preferences.tableStyle)
            VStack(spacing: 22) {
                ZStack {
                    CardBack(width: 92)
                        .clipShape(RoundedRectangle(cornerRadius: 9))
                        .rotationEffect(.degrees(-10))
                        .offset(x: -24)
                    CardBack(width: 92)
                        .clipShape(RoundedRectangle(cornerRadius: 9))
                        .rotationEffect(.degrees(9))
                        .offset(x: 24)
                }
                .shadow(radius: 12, y: 8)
                VStack(spacing: 6) {
                    Text("Pass the phone to")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(SoftWhite(0.7))
                    Text(promptName)
                        .font(.largeTitle.weight(.black))
                        .foregroundStyle(.white)
                        .multilineTextAlignment(.center)
                    Text(detail)
                        .font(.footnote.weight(.medium))
                        .foregroundStyle(SoftWhite(0.7))
                        .multilineTextAlignment(.center)
                }
                Button {
                    app.feedback(.tap)
                    withAnimation(.easeInOut(duration: 0.25)) { match.reveal() }
                } label: {
                    Label("Show My Hand", systemImage: "eye.fill")
                }
                .buttonStyle(PrimaryButtonStyle())
                .frame(maxWidth: 280)
                .accessibilityIdentifier("shield.reveal")
            }
            .padding(30)
        }
    }

    private var promptName: String {
        match.playerName(match.prompt?.playerId)
    }

    private var detail: String {
        let turn = match.game?.turnCount ?? 1
        switch match.prompt?.kind {
        case .draw: return "Turn \(turn): start by drawing."
        case .payment: return "Turn \(turn): a payment is due."
        case .response: return "Turn \(turn): respond to an action."
        case .selection: return "Turn \(turn): a choice is waiting."
        case .discard: return "Turn \(turn): discard to end the turn."
        case .debt: return "Turn \(turn): a debt is due."
        default: return "Turn \(turn)"
        }
    }
}

struct DailyResultPresentation {
    var reached: Bool
    var target: Int
    var turns: Int
    var attempts: Int?
}

/// The results screen. Mirrors `PostGameScreen.tsx`.
struct PostGameView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var summary: PostGameSummary
    var game: GameState
    var unlocked: [AchievementId]
    var primaryTitle: String?
    var newUnlocks: [String] = []
    var series: MatchSeries?
    var dailyResult: DailyResultPresentation? = nil
    var onWatchReplay: (() -> Void)?
    var onReviewMatch: (() -> Void)?
    var onlineFinalPlay = false
    var showFinalPlay = true
    var onFinalPlayRematch: (() -> Void)?
    var closeTitle = "Done"
    var onPrimary: () -> Void
    var onClose: () -> Void

    @State private var shareImage: Image?
    @State private var finalPlay: FinalPlay?

    /// The summary as this screen says it: the only human who never picked a name is "You".
    private var shown: PostGameSummary { summary.personalized(game.players) }

    private var winningSets: [BoardLane] {
        guard let winner = game.players.first(where: { $0.id == game.winnerId }) else { return [] }
        return BoardLane.lanes(for: winner, variant: game.variant ?? .classic).filter(\.isComplete)
    }

    private var botWon: Bool { game.players.first { $0.id == game.winnerId }?.controller == .bot }
    private var showConfetti: Bool { !botWon && shown.winnerName != nil && !reduceMotion && !app.preferences.reducedEffects }

    var body: some View {
        ZStack {
            TableBackground(style: app.preferences.tableStyle)
            if showConfetti && !app.preferences.tableStyle.circuit.isChristmas { ConfettiView().ignoresSafeArea() }
            ScrollView {
                VStack(spacing: 16) {
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 20) {
                            resultHeader.frame(minWidth: 290, maxWidth: .infinity)
                            buttons.frame(minWidth: 300, maxWidth: .infinity)
                        }
                        VStack(spacing: 14) { resultHeader; buttons }
                    }
                    if !unlocked.isEmpty { achievementsRow }
                    if !newUnlocks.isEmpty { unlocksRow }
                    recap
                    standings
                }
                .padding(18)
                .frame(maxWidth: 840)
                .frame(maxWidth: .infinity)
            }
        }
        .task(id: summary.endedAt) { renderShareImage() }
        .fullScreenCover(isPresented: Binding(
            get: { finalPlay != nil },
            set: { if !$0 { finalPlay = nil } }
        )) {
            if let finalPlay {
                FinalPlayView(replay: finalPlay, leadIn: leadIn, rematchTitle: dailyResult == nil ? "Rematch" : (primaryTitle ?? "Try Again"), onRematch: onFinalPlayRematch ?? (primaryTitle == nil ? nil : onPrimary))
            }
        }
        .accessibilityIdentifier("postgame")
    }

    private var resultHeader: some View {
        VStack(spacing: 10) {
            hero
            if let dailyResult { dailyOutcome(dailyResult) }
            if let series, series.bestOf > 1 { seriesScore(series) }
        }
    }

    private var hero: some View {
        VStack(spacing: 6) {
            if botWon {
                Image(systemName: "flag.checkered")
                    .font(.system(size: 44, weight: .semibold))
                    .foregroundStyle(SoftWhite(0.72))
            } else {
                Image(systemName: "trophy.fill")
                    .font(.system(size: 62))
                    .foregroundStyle(LinearGradient(colors: [Palette.gold, Palette.goldDeep], startPoint: .top, endPoint: .bottom))
                    .shadow(color: Palette.gold.opacity(0.6), radius: 16)
                    .symbolEffect(.bounce, options: .nonRepeating, value: showConfetti ? summary.endedAt : 0)
            }
            Text(botWon ? "\(shown.winnerName ?? "Bot") wins" : winnerHeadline(shown.winnerName))
                .font(.system(.largeTitle, design: .rounded, weight: .black))
                .foregroundStyle(.white)
                .multilineTextAlignment(.center)
                .accessibilityIdentifier("postgame.winner")
            if !winningSets.isEmpty {
                HStack(spacing: 6) {
                    ForEach(winningSets) { lane in
                        Capsule().fill(lane.color.tint)
                            .overlay(Capsule().strokeBorder(.white.opacity(0.62)))
                            .frame(width: 32, height: 10)
                            .accessibilityLabel(lane.color.label)
                    }
                }
                .accessibilityElement(children: .combine)
            }
            Text("\(shown.turnCount) turns · \(formatDuration(shown.durationSec))")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(SoftWhite(0.75))
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 8)
        .background(alignment: .top) {
            if app.preferences.tableStyle.circuit.isChristmas {
                ChristmasScene(surface: .results, pink: app.preferences.tableStyle == .christmas_pink)
                    .clipShape(RoundedRectangle(cornerRadius: 18))
            } else {
                Image("ExchangeSkyline").resizable().scaledToFit().frame(height: 68)
                    .opacity(0.46)
                    .accessibilityHidden(true)
            }
        }
    }

    private func dailyOutcome(_ result: DailyResultPresentation) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Label(result.reached ? "Daily goal met" : "Daily goal missed", systemImage: result.reached ? "checkmark.circle.fill" : "flag.checkered")
                .font(.headline.weight(.heavy))
                .foregroundStyle(result.reached ? Palette.success : .white)
            Text("\(result.turns) turns played · Target: \(result.target)")
                .font(.subheadline)
                .foregroundStyle(SoftWhite(0.85))
            Text(botWon ? "Daily Rival won on turn \(result.turns). Both players’ turns count." : "Both players’ turns count.")
                .font(.caption).foregroundStyle(SoftWhite(0.85))
            if let attempts = result.attempts {
                Text("\(attempts) \(attempts == 1 ? "attempt" : "attempts") today")
                    .font(.caption)
                    .foregroundStyle(SoftWhite(0.72))
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .glassPanel()
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("postgame.dailyOutcome")
    }

    private func seriesScore(_ series: MatchSeries) -> some View {
        let scores = game.players.map { "\($0.name == Wording.youName(game.players) ? "You" : $0.name) \(series.wins[$0.id] ?? 0)" }.joined(separator: ", ")
        let winner = game.players.first { $0.id == series.winnerId }?.name
        return VStack(spacing: 2) {
            Text(Wording.seriesHeadline(winner: winner, you: Wording.youName(game.players)) ?? "Best of \(series.bestOf), game \(series.gameNumber)")
                .font(.headline.weight(.heavy))
                .foregroundStyle(Palette.gold)
            Text(scores)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(.white)
        }
        .padding(12)
        .frame(maxWidth: .infinity)
        .glassPanel()
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("postgame.series")
    }

    private var unlocksRow: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(newUnlocks, id: \.self) { item in
                Label("\(item) unlocked", systemImage: "lock.open.fill")
                    .font(.footnote.weight(.bold))
                    .foregroundStyle(.white)
            }
            Text("Choose it in Settings.")
                .font(.caption)
                .foregroundStyle(SoftWhite(0.7))
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .glassPanel(tint: Palette.gold.opacity(0.22))
        .accessibilityIdentifier("postgame.unlocks")
    }

    private var achievementsRow: some View {
        HStack(spacing: 8) {
            ForEach(unlocked, id: \.self) { id in
                Label(id.label, systemImage: id.symbol)
                    .font(.footnote.weight(.bold))
                    .foregroundStyle(Palette.ink)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .background(Capsule().fill(Palette.gold))
            }
        }
        .accessibilityLabel("Achievement unlocked: \(unlocked.map(\.label).joined(separator: ", "))")
    }

    private var closingTurn: [LogEntry] {
        let entries = GameLogModel.turns(game.history, playerNames: game.players.map(\.name), finished: true,
            variant: game.resolvedVariant, you: Wording.youName(game.players)).first?.entries ?? []
        return Array(entries.filter { !["draw", "turn_passed", "rent_target"].contains($0.type) }.prefix(6).reversed())
    }

    private var leadIn: [String] {
        let events = closingTurn
        guard let play = events.lastIndex(where: { $0.type == "action" }) else { return [] }
        return events[..<play].suffix(3).map(\.message)
    }

    private var recap: some View {
        VStack(alignment: .leading, spacing: 10) {
            let events = closingTurn
            if events.count > 1 {
                SectionTitle(text: "How it ended")
                ForEach(Array(events.enumerated()), id: \.element.id) { index, event in
                    Label(displayText(event.message), systemImage: "\(index + 1).circle.fill")
                        .font(.subheadline.weight(index == events.count - 1 ? .bold : .regular))
                        .foregroundStyle(index == events.count - 1 ? Palette.gold : Color.white)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if events.contains(where: { $0.type == "forced_deal" }) && events.contains(where: { $0.type == "deal_breaker" }) {
                    Text("A swap can complete a rival’s set, making it a target for Deal Breaker.")
                        .font(.callout).foregroundStyle(SoftWhite(0.85))
                }
            } else {
                recapRow("Winning move", displayText(shown.winningMove), icon: "flag.checkered")
            }
            if events.count < 2 && displayText(shown.momentumShift) != displayText(shown.winningMove) {
                recapRow("Momentum shift", displayText(shown.momentumShift), icon: "chart.line.uptrend.xyaxis")
            }
            if !shown.highlightCards.isEmpty {
                recapRow("Standout cards", shown.highlightCards.joined(separator: ", "), icon: "sparkles")
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .glassPanel()
    }

    private func recapRow(_ title: String, _ text: String, icon: String) -> some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: icon)
                .foregroundStyle(Palette.gold)
                .frame(width: 22)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.caption.weight(.heavy)).foregroundStyle(SoftWhite(0.62))
                Text(text).font(.subheadline.weight(.medium)).foregroundStyle(.white)
            }
        }
        .accessibilityElement(children: .combine)
    }

    private var standings: some View {
        VStack(spacing: 2) {
            ForEach(shown.players) { row in
                HStack(spacing: 10) {
                    Text("\(row.rank)")
                        .font(.headline.weight(.black))
                        .foregroundStyle(row.isWinner ? Palette.gold : .white.opacity(0.6))
                        .frame(width: 22)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(row.name).font(.subheadline.weight(.bold)).foregroundStyle(.white)
                        Text("\(row.lifetimeWins) \(row.lifetimeWins == 1 ? "win" : "wins") in \(row.lifetimeGamesPlayed) \(row.lifetimeGamesPlayed == 1 ? "game" : "games")")
                            .font(.caption2).foregroundStyle(SoftWhite(0.6))
                    }
                    Spacer()
                    VStack(alignment: .trailing, spacing: 1) {
                        Text("\(row.completeSets) \(row.completeSets == 1 ? "set" : "sets")").font(.footnote.weight(.bold)).foregroundStyle(.white)
                        Text("Bank $\(row.bankValue)").font(.caption2).foregroundStyle(SoftWhite(0.65))
                    }
                }
                .padding(.vertical, 8)
                .padding(.horizontal, 12)
            }
        }
        .glassPanel()
    }

    private var buttons: some View {
        VStack(spacing: 8) {
            if let primaryTitle {
                Button(primaryTitle, action: onPrimary)
                    .buttonStyle(PrimaryButtonStyle())
                    .accessibilityIdentifier("postgame.primary")
            }
            if showFinalPlay, let replay = FinalPlay(game: game, online: onlineFinalPlay) {
                Button("Watch final play") { finalPlay = replay }
                    .buttonStyle(SecondaryButtonStyle())
                    .accessibilityIdentifier("postgame.finalPlay")
                if let url = replay.shareURL { FinalPlayShareLink(url: url) }
            }
            if let onWatchReplay {
                let watch = Button(action: onWatchReplay) {
                    Label("Watch Replay", systemImage: "play.rectangle.fill")
                }
                .buttonStyle(SecondaryButtonStyle())
                .accessibilityIdentifier("postgame.replay")
                if let onReviewMatch {
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 8) {
                            watch.frame(minWidth: 145)
                            Button("Review Match", action: onReviewMatch)
                                .buttonStyle(SecondaryButtonStyle())
                                .accessibilityIdentifier("postgame.review")
                                .frame(minWidth: 138)
                        }
                        VStack(spacing: 8) {
                            watch
                            Button("Review Match", systemImage: "chart.line.uptrend.xyaxis", action: onReviewMatch)
                                .buttonStyle(SecondaryButtonStyle())
                                .accessibilityIdentifier("postgame.review")
                        }
                    }
                } else { watch }
            }
            HStack(spacing: 8) {
                if let shareImage {
                    ShareLink(
                        item: shareImage,
                        preview: SharePreview("\(shown.winnerName == "You" ? "I" : shown.winnerName ?? "Nobody") won Monopoly Deal", image: shareImage)
                    ) {
                        Label("Share", systemImage: "square.and.arrow.up")
                    }
                    .buttonStyle(SecondaryButtonStyle())
                    .accessibilityIdentifier("postgame.share")
                }
                Button(closeTitle, action: onClose)
                    .buttonStyle(SecondaryButtonStyle())
                    .accessibilityIdentifier("postgame.done")
            }
        }
    }

    private func renderShareImage() {
        let renderer = ImageRenderer(content: ShareCardView(summary: shown, style: app.preferences.tableStyle, celebratesWinner: !botWon))
        renderer.scale = 3
        if let image = renderer.uiImage { shareImage = Image(uiImage: image) }
    }
}

/// The brag image for the share sheet.
struct ShareCardView: View {
    var summary: PostGameSummary
    var style: TableTheme
    var celebratesWinner: Bool = true

    var body: some View {
        ZStack {
            MeshGradient(width: 3, height: 3, points: [[0, 0], [0.5, 0], [1, 0], [0, 0.5], [0.5, 0.5], [1, 0.5], [0, 1], [0.5, 1], [1, 1]], colors: style.meshColors)
            VStack(spacing: 14) {
                Image(systemName: celebratesWinner ? "trophy.fill" : "flag.checkered")
                    .font(.system(size: 42))
                    .foregroundStyle(celebratesWinner ? Palette.gold : .white)
                Text("MONOPOLY DEAL")
                    .font(.system(size: 17, weight: .black, design: .rounded))
                    .tracking(2)
                    .fixedSize()
                Text(summary.winnerName == "You" ? "I won!" : summary.winnerName.map { "\($0) won" } ?? "No winner")
                    .font(.system(size: 25, weight: .black, design: .rounded))
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
                    .minimumScaleFactor(0.66)
                    .fixedSize(horizontal: false, vertical: true)
                Text("\(summary.turnCount) turns · \(formatDuration(summary.durationSec))")
                    .font(.system(size: 15, weight: .semibold))
                    .opacity(0.8)
                VStack(spacing: 6) {
                    ForEach(summary.players) { row in
                        HStack {
                            Text("\(row.rank). \(row.name)").fontWeight(.bold).lineLimit(1)
                            Spacer()
                            Text("\(row.completeSets) \(row.completeSets == 1 ? "set" : "sets") · $\(row.bankValue)")
                        }
                        .font(.system(size: 15))
                    }
                }
                .padding(.top, 6)
                Text(displayText(summary.winningMove))
                    .font(.system(size: 13, weight: .medium))
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
                    .opacity(0.8)
            }
            .foregroundStyle(.white)
            .padding(26)
        }
        .frame(width: 380, height: 420)
    }
}
