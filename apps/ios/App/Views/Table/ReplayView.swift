import DealEngine
import DealOnline
import DealStats
import Foundation
import Observation
import SwiftUI

/// Plays a finished game back on the real table, following whoever is deciding at each step.
@MainActor
@Observable
final class ReplayMatch: TableSession {
    static let stepSeconds = 1.1
    static let speeds = [1, 2, 4]

    private let positions: [GameState]
    private let actionCount: Int
    let choices: [PracticeDecision]
    private(set) var index = 0
    private(set) var playing = true
    private(set) var speed = 1
    private var task: Task<Void, Never>?
    /// Whose hand is showing. Nil follows whoever is deciding. It's a finished game, so anyone's is fair.
    var revealedPlayerId: PlayerId?

    init(log: GameLog, source: MatchRecord? = nil) {
        let states = log.positions()
        positions = states
        choices = log.practiceDecisions(in: states, source: source)
        actionCount = log.actions.count
        if !choices.isEmpty {
            revealedPlayerId = log.initial.players.first { $0.controller == .human }?.id
        }
    }

    func position(at choice: PracticeDecision) -> GameState? {
        guard choices.contains(choice), positions.indices.contains(choice.id) else { return nil }
        return positions[choice.id]
    }

    var last: Int { max(positions.count - 1, 0) }
    var game: GameState? { positions.isEmpty ? nil : positions[min(index, last)] }
    var prompt: TurnPrompt? { game.map(Engine.nextPrompt) }
    var legalActions: [LegalAction] { [] }
    var viewerId: PlayerId? { revealedPlayerId ?? prompt?.playerId }
    var isPaused: Bool { false }
    var canPause: Bool { false }
    var pauseMessage: String? { nil }
    var pauseDeadline: Date? { nil }
    var canUndo: Bool { false }
    var errorMessage: String? {
        get { nil }
        set {}
    }
    var thinkingPlayerId: PlayerId? { nil }
    var showsCoach: Bool { false }
    var title: String { "Replay" }
    var isReplay: Bool { true }
    var isPlaying: Bool { playing && index < last }
    var retryStart: GameState? {
        guard !isPlaying, !choices.isEmpty else { return nil }
        return GameLog.retryTurnStart(in: positions, actionCount: actionCount, at: index)
    }

    func perform(_ action: Action) {}
    func undo() {}
    func resetTurn() {}
    func togglePause() {}

    func begin() { schedule() }

    func end() {
        task?.cancel()
        task = nil
    }

    private func schedule() {
        task?.cancel()
        task = nil
        guard isPlaying else { return }
        let delay = Self.stepSeconds / Double(speed)
        task = Task { [weak self] in
            try? await Task.sleep(for: .seconds(delay))
            guard let self, !Task.isCancelled else { return }
            self.index = min(self.index + 1, self.last)
            self.schedule()
        }
    }

    func playOrPause() {
        if index >= last { index = 0; playing = true } else { playing.toggle() }
        schedule()
    }

    func step(_ delta: Int) {
        playing = false
        index = min(max(index + delta, 0), last)
        schedule()
    }

    func seek(_ position: Int) {
        playing = false
        index = min(max(position, 0), last)
        schedule()
    }

    func nextSpeed() {
        speed = Self.speeds[(Self.speeds.firstIndex(of: speed).map { $0 + 1 } ?? 0) % Self.speeds.count]
        schedule()
    }
}

/// A finished game opened for watching.
struct ReplayRequest: Identifiable {
    let id = UUID()
    var log: GameLog
    var source: MatchRecord? = nil
    var modeLabel: String? = nil
    var review = false
}

struct ReplayView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.verticalSizeClass) private var heightClass
    @State private var match: ReplayMatch
    @State private var review: GameReviewModel?
    @State private var reviewOpen = false
    @State private var returnToReplay = false
    @State private var resumeReview = false
    @State private var showLog = false
    @State private var retry: LocalMatch?
    @State private var picker: PracticeDecision?
    @State private var origin: PracticeDecision?
    private let source: MatchRecord?
    private let modeLabel: String?

    private var session: any TableSession {
        if let retry { return retry }
        return match
    }

    init(log: GameLog, source: MatchRecord? = nil, modeLabel: String? = nil, review: Bool = false) {
        self.source = source
        self.modeLabel = modeLabel
        let match = ReplayMatch(log: log, source: source)
        if review, let source, !match.choices.isEmpty, GameReviewModel.eligible(log, source: source) {
            match.seek(0)
            _review = State(initialValue: GameReviewModel(log: log, source: source))
            _reviewOpen = State(initialValue: true)
        }
        _match = State(initialValue: match)
    }

    var body: some View {
        Group {
            if match.game == nil {
                ContentUnavailableView {
                    Label("Replay unavailable", systemImage: "rectangle.slash")
                } description: { Text("This game can’t be reconstructed safely.") }
                actions: { Button("Close") { dismiss() } }
            } else {
                TableView(session: session, extras: retry == nil ? AnyView(bar) : nil) {
                    if retry == nil { dismiss() } else { closeRetry() }
                }
                // Reset the hand, prompt, selection and animation state on every fork.
                .id(retry.map { ObjectIdentifier($0) })
                .allowsHitTesting(!reviewOpen && picker == nil && retry?.isGameOver != true)
                .accessibilityHidden(reviewOpen || picker != nil || retry?.isGameOver == true)
            }
        }
            .overlay {
                if let review, reviewOpen, retry == nil {
                    let choice = match.choices.first { $0.id == review.index }
                    GameReviewPanel(
                        model: review, palette: app.preferences.tableStyle.circuit,
                        canPractice: choice != nil, prompt: choice?.kind == .payment ? choice?.title : nil,
                        onWatch: { index in
                            let moved = index != match.index
                            // A jump is not a play. Don't animate the hidden table
                            // from the prior frame as this overlay gets dismissed.
                            var jump = Transaction(animation: nil)
                            jump.disablesAnimations = true
                            withTransaction(jump) {
                                match.seek(index)
                                reviewOpen = false
                                returnToReplay = true
                            }
                            if review.phase == .ready {
                                // A new index is scheduled exactly once by onChange.
                                if moved { review.pause() } else { review.seek(index, panel: false) }
                            }
                            else { review.close(); self.review = nil }
                        },
                        onPractice: { index in
                            if let choice = match.choices.first(where: { $0.id == index }) { play(choice) }
                        },
                        onClose: {
                            if returnToReplay {
                                reviewOpen = false
                                review.seek(match.index, panel: false)
                            } else { dismiss() }
                        }
                    )
                } else if let choice = picker {
                    PracticePicker(choices: match.choices, originalWin: source?.viewerWon == true,
                                   selected: choice, select: { picker = $0 }, close: { picker = nil }) {
                        play(choice)
                    }
                } else if let retry, retry.isGameOver, let game = retry.game {
                    retryResult(game)
                }
            }
            .environment(\.cardBackStyle, app.preferences.cardBack)
            .onAppear {
                match.begin()
                if let review, reviewOpen, review.phase == .loading, !review.busy { review.seek() }
            }
            .onChange(of: match.index) {
                if retry == nil && !reviewOpen && scenePhase == .active {
                    review?.seek(match.index, panel: false, debounce: true)
                }
            }
            .onChange(of: scenePhase) {
                guard let review, retry == nil else { return }
                if scenePhase != .active {
                    if review.busy { resumeReview = true; review.pause() }
                } else if resumeReview {
                    resumeReview = false
                    if review.phase == .loading { review.seek() }
                    else { review.seek(reviewOpen ? review.index : match.index, panel: reviewOpen) }
                }
            }
            .onDisappear {
                match.end()
                retry?.stop()
                review?.close()
            }
            .sheet(isPresented: $showLog) {
                EventLogSheet(events: match.game?.history ?? [], playerNames: match.game?.players.map(\.name) ?? [], playerNamesByID: Dictionary(uniqueKeysWithValues: match.game?.players.map { ($0.id, $0.name) } ?? []))
                    .presentationDetents([.medium, .large])
                    .presentationBackground(.ultraThinMaterial)
            }
    }

    private func play(_ choice: PracticeDecision) {
        guard let state = match.position(at: choice) else { return }
        picker = nil
        match.revealedPlayerId = state.players.first { $0.controller == .human }?.id
        match.seek(choice.id)
        startRetry(state, from: choice)
    }

    private func startRetry(_ state: GameState, from choice: PracticeDecision? = nil) {
        review?.pause()
        reviewOpen = false
        returnToReplay = true
        retry?.stop()
        match.seek(match.index)
        origin = choice
        let practice = LocalMatch(
            game: state, mode: .practice, isRetry: true, store: app.store,
            preferences: { [app] in app.preferences }, updatePreferences: { _ in },
            onFeedback: { [app] in app.feedback($0) }
        )
        if let source, let choice {
            practice.onPracticeFinished = { [store = app.store] finished in
                if let result = PracticeResult(source: source, decision: choice, finished: finished) {
                    store.savePractice(result)
                }
            }
        }
        retry = practice
        practice.start()
    }

    private func closeRetry() {
        retry?.stop()
        retry = nil
        origin = nil
        review?.seek(match.index, panel: false)
    }

    private func retryResult(_ game: GameState) -> some View {
        let won = game.players.first { $0.id == game.winnerId }?.controller == .human
        let palette = app.preferences.tableStyle.circuit
        return ZStack {
            Rectangle().fill(.ultraThinMaterial).ignoresSafeArea()
            VStack(spacing: 12) {
                Label("PRACTICE", systemImage: "arrow.triangle.branch")
                    .font(.caption.weight(.black)).tracking(1.1).foregroundStyle(palette.accent)
                Text(won ? "You won" : "You lost")
                    .font(.system(.largeTitle, design: .rounded, weight: .black))
                    .accessibilityIdentifier("practice.outcome")
                if let origin { Text(origin.label).font(.headline) }
                Text("Original \(source?.viewerWon == true ? "win" : "loss") unchanged · No stats counted")
                    .font(.footnote.weight(.medium)).foregroundStyle(palette.secondary)
                    .multilineTextAlignment(.center)
                HStack(spacing: 10) {
                    if let origin {
                        Button("Try again") { play(origin) }
                            .buttonStyle(PrimaryButtonStyle(tint: palette.accent))
                            .accessibilityIdentifier("practice.again")
                    }
                    Button("Back to Replay", action: closeRetry)
                        .buttonStyle(SecondaryButtonStyle())
                        .accessibilityIdentifier("retry.return")
                }
                .frame(maxWidth: 400)
            }
            .padding(22)
            .background(palette.night.opacity(0.97), in: RoundedRectangle(cornerRadius: 24))
            .foregroundStyle(palette.text)
            .padding(.horizontal, 14)
        }
        .accessibilityAddTraits(.isModal)
    }

    private var practiceButton: some View {
        Button {
            let pausedAt = match.isPlaying ? nil : match.index
            match.seek(match.index)
            picker = PracticeDecision.suggested(in: match.choices, pausedAt: pausedAt)
        } label: {
            ViewThatFits(in: .horizontal) {
                Label("Play It Again", systemImage: "arrow.triangle.branch").fixedSize()
                Image(systemName: "arrow.triangle.branch")
            }
            .font(.subheadline.bold())
            .padding(.horizontal, 12).frame(minWidth: 44, minHeight: 44)
            .foregroundStyle(app.preferences.tableStyle.circuit.night)
            .background(app.preferences.tableStyle.circuit.accent, in: Capsule())
        }
        .accessibilityIdentifier("replay.practice")
        .accessibilityLabel("Play It Again")
    }

    private var playTitle: String { match.isPlaying ? "Pause" : (match.index >= match.last ? "Watch Again" : "Play") }
    private var playIcon: String { match.isPlaying ? "pause.fill" : "play.fill" }

    private var bar: some View {
        VStack(spacing: 6) {
            HStack(spacing: 6) {
                roundButton("xmark", label: "Close replay") { dismiss() }
                    .accessibilityIdentifier("replay.close")
                roundButton("backward.frame.fill", label: "Previous move") { match.step(-1) }
                    .disabled(match.index == 0)
                Button {
                    match.playOrPause()
                } label: {
                    ViewThatFits(in: .horizontal) {
                        Label(playTitle, systemImage: playIcon).fixedSize()
                        Image(systemName: playIcon)
                    }
                        .font(.subheadline.weight(.bold))
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .dealGlass(interactive: true, in: Capsule())
                }
                .accessibilityLabel(playTitle)
                .accessibilityIdentifier("replay.play")
                roundButton("forward.frame.fill", label: "Next move") { match.step(1) }
                    .disabled(match.index >= match.last)
                roundButton("list.bullet", label: "Game log") { showLog = true }
                    .accessibilityIdentifier("replay.log")
                Button("\(match.speed)x") { match.nextSpeed() }
                    .font(.subheadline.weight(.heavy))
                    .foregroundStyle(.white)
                    .frame(width: 44, height: 44)
                    .dealGlass(interactive: true, in: Capsule())
                    .accessibilityLabel("Playback speed \(match.speed) times")
                if !match.choices.isEmpty { practiceButton }
            }
            HStack(spacing: 8) {
                if let review {
                    GameReviewBar(model: review, index: match.index, palette: app.preferences.tableStyle.circuit) {
                        match.seek(match.index)
                        returnToReplay = true
                        reviewOpen = true
                        review.seek(match.index)
                    }
                } else { handPicker }
                if let modeLabel {
                    Text(modeLabel)
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(SoftWhite(0.85))
                        .lineLimit(1)
                        .accessibilityLabel("Original mode: \(modeLabel)")
                        .accessibilityIdentifier("replay.mode")
                }
                Slider(
                    value: Binding(get: { Double(match.index) }, set: { match.seek(Int($0)) }),
                    in: 0...Double(max(match.last, 1)),
                    step: 1
                )
                .accessibilityLabel("Replay position")
                .accessibilityIdentifier("replay.slider")
                Text("Move \(match.index) of \(match.last)")
                    .font(.caption2.weight(.semibold).monospacedDigit())
                    .foregroundStyle(SoftWhite(0.8))
                    .accessibilityIdentifier("replay.position")
                if isSideways && !match.choices.isEmpty { retryButton }
            }
            if !isSideways && match.retryStart != nil { retryButton.frame(maxWidth: .infinity, alignment: .leading) }
        }
    }

    /// A phone on its side has no height to spare, so Retry This Turn joins the slider's row.
    /// It stays there, dimmed on moves it can't retry, so the slider never resizes mid-drag.
    private var isSideways: Bool { heightClass == .compact }

    private var retryButton: some View {
        let state = match.retryStart
        return Button("Retry This Turn", systemImage: "arrow.counterclockwise") {
            if let state { startRetry(state) }
        }
        .font(.caption.weight(.bold))
        .foregroundStyle(.white)
        .lineLimit(1)
        .fixedSize(horizontal: true, vertical: false)
        .padding(.horizontal, 12)
        .frame(minHeight: 44)
        .dealGlass(interactive: true, in: Capsule())
        .opacity(state == nil ? 0.4 : 1)
        .disabled(state == nil)
        .accessibilityIdentifier("replay.retry")
    }

    private var handPicker: some View {
        let players = match.game?.players ?? []
        let shown = players.first { $0.id == match.revealedPlayerId }?.name ?? "Follow Play"
        return Menu {
            Button("Follow Play", systemImage: "arrow.triangle.turn.up.right.circle") { match.revealedPlayerId = nil }
            ForEach(Array(players.enumerated()), id: \.element.id) { index, player in
                Button(player.name, systemImage: match.revealedPlayerId == player.id ? "checkmark" : "eye") {
                    match.revealedPlayerId = player.id
                }
                .accessibilityIdentifier("replay.hand.\(index)")
            }
        } label: {
            Label(shown, systemImage: "eye.fill")
                .font(.caption.weight(.bold))
                .foregroundStyle(.white)
                .lineLimit(1)
                .frame(maxWidth: 120)
                .padding(.horizontal, 10)
                .frame(height: 44)
                .dealGlass(interactive: true, in: Capsule())
        }
        .accessibilityLabel("Whose hand to show: \(shown)")
        .accessibilityIdentifier("replay.hand")
    }

    private func roundButton(_ symbol: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.subheadline.weight(.bold))
                .foregroundStyle(.white)
                .frame(width: 44, height: 44)
                .dealGlass(interactive: true, in: Circle())
        }
        .accessibilityLabel(label)
    }
}
