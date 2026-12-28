import DealEngine
import DealSchool
import Observation
import SwiftUI

struct TableSchoolView: View {
    @Environment(AppModel.self) private var app
    @State private var puzzle: SchoolPuzzle?
    @State private var finished: Set<String> = []

    var body: some View {
        ZStack {
            TableBackground(style: app.preferences.tableStyle)
                .ignoresSafeArea()
            VStack(spacing: 12) {
                ForEach(SchoolPuzzle.allCases) { item in
                    Button {
                        puzzle = item
                    } label: {
                        HomeRow(title: item.title, detail: item.instruction,
                                icon: finished.contains(item.id) ? "checkmark.circle.fill" : "book", accent: app.preferences.tableStyle.accent)
                    }
                    .buttonStyle(HomePressStyle())
                    .glassPanel(cornerRadius: 16)
                    .accessibilityIdentifier("school.\(item.id)")
                    .accessibilityValue(finished.contains(item.id) ? "Finished" : "")
                }
            }
            .padding()
            .frame(maxWidth: 560)
        }
        .navigationTitle("Table School")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.visible, for: .navigationBar)

        .onAppear { finished = app.store.finishedLessons() }
        .fullScreenCover(item: $puzzle, onDismiss: { finished = app.store.finishedLessons() }) { item in
            SchoolTableView(puzzle: item) { puzzle = nil }
        }
    }
}

private struct SchoolTableView: View {
    @Environment(AppModel.self) private var app
    private let lesson: String
    @State private var session: SchoolSession
    let onLeave: () -> Void

    init(puzzle: SchoolPuzzle, onLeave: @escaping () -> Void) {
        _session = State(initialValue: SchoolSession(puzzle))
        self.onLeave = onLeave
        lesson = puzzle.id
    }

    var body: some View {
        TableView(session: session, extras: nil, onLeave: onLeave)
            // A lesson is finished once its explanation shows.
            .onChange(of: session.why) { _, why in
                if why != nil { app.store.markLessonFinished(lesson) }
            }
            .overlay(alignment: .bottom) {
                if let why = session.why {
                    VStack(alignment: .leading, spacing: 10) {
                        Text(why)
                            .accessibilityIdentifier("school.why")
                        HStack {
                            Button("Retry") { session.retry() }
                                .buttonStyle(.borderedProminent)
                                .accessibilityIdentifier("school.retry")
                            Button("Back to Table School", action: onLeave)
                                .buttonStyle(.bordered)
                        }
                    }
                    .padding(14)
                    .frame(maxWidth: 580, alignment: .leading)
                    .glassPanel(cornerRadius: 24, tint: Color.black.opacity(0.60))
                    .padding(8)
                    .accessibilityElement(children: .contain)
                    .onAppear { AccessibilityNotification.Announcement(why).post() }
                }
            }
    }
}

/// School owns its snapshot and has no match store, bot, or clock.
@MainActor
@Observable
final class SchoolSession: TableSession {
    private let puzzle: SchoolPuzzle
    private let initial: GameState
    private(set) var game: GameState?
    private(set) var why: String?
    var errorMessage: String?

    init(_ puzzle: SchoolPuzzle) {
        self.puzzle = puzzle
        let initial = puzzle.opening()
        self.initial = initial
        game = initial
    }

    var viewerId: PlayerId? { SchoolPuzzle.viewerId }
    var prompt: TurnPrompt? { why == nil ? game.map(Engine.nextPrompt) : nil }
    var legalActions: [LegalAction] {
        guard why == nil, let game else { return [] }
        return Engine.getLegalActions(game, SchoolPuzzle.viewerId)
    }
    var title: String { puzzle.tableTitle }
    var instruction: String { why == nil ? puzzle.instruction : "Puzzle complete" }
    var isPaused: Bool { false }
    var canPause: Bool { false }
    var pauseMessage: String? { nil }
    var pauseDeadline: Date? { nil }
    var canUndo: Bool { false }
    var thinkingPlayerId: PlayerId? { nil }
    var showsCoach: Bool { false }

    func perform(_ action: Action) {
        guard why == nil, let game, let result = puzzle.choose(action, in: game) else { return }
        switch result {
        case .resolved(let next, let explanation):
            self.game = next
            why = explanation
            errorMessage = nil
        case .rejected(let message):
            errorMessage = message
        }
    }

    /// The script closes the counter chain before the table redraws. Neither puzzle gives out new hand cards.
    func counterActor(for cardId: String) -> PlayerId? {
        initial.players.first { $0.hand.contains(cardId) }?.id
    }

    func retry() {
        game = initial
        why = nil
        errorMessage = nil
    }

    func undo() {}
    func resetTurn() {}
    func togglePause() {}
}
