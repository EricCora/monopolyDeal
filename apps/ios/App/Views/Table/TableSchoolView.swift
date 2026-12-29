import DealEngine
import DealSchool
import Observation
import SwiftUI

struct TableSchoolView: View {
    @Environment(AppModel.self) private var app
    @State private var drill: SchoolDrill?
    @State private var finished: Set<String> = []

    var body: some View {
        ZStack {
            TableBackground(style: app.preferences.tableStyle)
                .ignoresSafeArea()
            ScrollView {
                VStack(spacing: 12) {
                    ForEach(SchoolDrill.all) { item in
                        Button {
                            drill = item
                        } label: {
                            HomeRow(title: item.title, detail: item.instruction,
                                    icon: finished.contains(item.id) ? "checkmark.circle.fill" : "book", accent: app.preferences.tableStyle.accent)
                        }
                        .buttonStyle(HomePressStyle())
                        .glassPanel(cornerRadius: 16)
                        .accessibilityIdentifier("school.\(item.id)")
                        .accessibilityValue(finished.contains(item.id) ? "Finished" : "")
                    }
                    Button {
                        app.startFirstGame()
                    } label: {
                        HomeRow(title: "Guided first game", detail: "A whole easy game with short tips", icon: "graduationcap", accent: app.preferences.tableStyle.accent)
                    }
                    .buttonStyle(HomePressStyle())
                    .glassPanel(cornerRadius: 16)
                    .accessibilityIdentifier("school.walkthrough")
                }
                .padding()
                .frame(maxWidth: 560)
                .frame(maxWidth: .infinity)
            }
        }
        .navigationTitle("Table School")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.visible, for: .navigationBar)

        .onAppear { finished = app.store.finishedLessons() }
        .fullScreenCover(item: $drill, onDismiss: { finished = app.store.finishedLessons() }) { item in
            SchoolTableView(drill: item) { drill = nil }
        }
    }
}

private struct SchoolTableView: View {
    @Environment(AppModel.self) private var app
    private let lesson: String
    @State private var session: SchoolSession
    let onLeave: () -> Void

    init(drill: SchoolDrill, onLeave: @escaping () -> Void) {
        _session = State(initialValue: SchoolSession(drill))
        self.onLeave = onLeave
        lesson = drill.id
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
                        Label(session.succeeded ? "Goal met" : "Not this time",
                              systemImage: session.succeeded ? "checkmark.circle.fill" : "arrow.counterclockwise.circle.fill")
                            .font(.headline)
                            .foregroundStyle(session.succeeded ? Color.green : Color.orange)
                            .accessibilityIdentifier("school.outcome")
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

/// A rent or Just Say No puzzle, or a one-goal lesson.
struct SchoolDrill: Identifiable {
    let id: String
    let title: String
    let tableTitle: String
    let instruction: String
    let opening: GameState
    let choose: (Action, GameState) -> SchoolLesson.Outcome?

    static var all: [SchoolDrill] {
        SchoolPuzzle.allCases.map { puzzle in
            SchoolDrill(id: puzzle.id, title: puzzle.title, tableTitle: puzzle.tableTitle, instruction: puzzle.instruction, opening: puzzle.opening()) { action, game in
                switch puzzle.choose(action, in: game) {
                case .resolved(let next, let why)?:
                    // Both puzzles are about keeping your one complete set.
                    .finished(next, succeeded: Engine.countCompleteSets(next.players[1], .classic) > 0, why: why)
                case .rejected(let message)?: .rejected(message)
                case nil: nil
                }
            }
        } + SchoolLesson.all.map { lesson in
            SchoolDrill(id: lesson.id, title: lesson.title, tableTitle: lesson.title, instruction: lesson.instruction, opening: lesson.opening(), choose: lesson.choose)
        }
    }
}

/// School owns its snapshot and has no match store, bot, or clock.
@MainActor
@Observable
final class SchoolSession: TableSession {
    private let drill: SchoolDrill
    private let initial: GameState
    private(set) var game: GameState?
    private(set) var why: String?
    private(set) var succeeded = false
    var errorMessage: String?

    init(_ drill: SchoolDrill) {
        self.drill = drill
        initial = drill.opening
        game = drill.opening
    }

    var viewerId: PlayerId? { SchoolPuzzle.viewerId }
    var prompt: TurnPrompt? { why == nil ? game.map(Engine.nextPrompt) : nil }
    var legalActions: [LegalAction] {
        guard why == nil, let game else { return [] }
        return Engine.getLegalActions(game, SchoolPuzzle.viewerId)
    }
    var title: String { drill.tableTitle }
    var instruction: String { why == nil ? drill.instruction : "Lesson complete" }
    var isPaused: Bool { false }
    var canPause: Bool { false }
    var pauseMessage: String? { nil }
    var pauseDeadline: Date? { nil }
    var canUndo: Bool { false }
    var thinkingPlayerId: PlayerId? { nil }
    var showsCoach: Bool { false }

    func perform(_ action: Action) {
        guard why == nil, let game, let result = drill.choose(action, game) else { return }
        switch result {
        case .playing(let next):
            self.game = next
            errorMessage = nil
        case .finished(let next, let met, let explanation):
            self.game = next
            succeeded = met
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
