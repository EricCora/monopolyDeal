import DealEngine
import DealOnline
import DealStats
import SwiftUI

/// One game from the history: how it went, its log, and a way to watch it back.
struct MatchDetailView: View {
    @Environment(AppModel.self) private var app
    var match: MatchRecord

    @State private var replay: StoredReplay?
    @State private var loaded = false
    @State private var practice: PracticeResult?
    @State private var turns: [LogTurn] = []
    @State private var reviewAvailable = false

    private var modeLabel: String {
        guard let code = match.roomCode else { return match.mode.label }
        return RoomClient.isTurnRoom(code) ? "Turn-by-Turn" : "Live Online"
    }

    var body: some View {
        ZStack {
            TableBackground(style: app.preferences.tableStyle)
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(match.winnerName.map { "\($0) won" } ?? "No winner")
                            .font(.title2.weight(.black))
                            .foregroundStyle(.white)
                        Text(match.players.joined(separator: ", "))
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(SoftWhite(0.85))
                        Text("\(modeLabel) · \(match.turnCount) turns · \(formatDuration(match.durationSec)) · \(match.endedDate.formatted(date: .abbreviated, time: .shortened))")
                            .font(.caption)
                            .foregroundStyle(SoftWhite(0.65))
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    if let practice {
                        VStack(alignment: .leading, spacing: 5) {
                            Label("Last practice · \(practice.won ? "You won" : "You lost")", systemImage: "arrow.triangle.branch")
                                .font(.subheadline.bold()).foregroundStyle(app.preferences.tableStyle.circuit.accent)
                            Text("\(practice.decision) · Not counted in stats")
                                .font(.caption).foregroundStyle(SoftWhite(0.85))
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(12).glassPanel()
                        .accessibilityElement(children: .combine)
                        .accessibilityIdentifier("match.practice")
                    }
                    if let seats = match.playerActions, !seats.isEmpty {
                        SectionTitle(text: "Actions by player")
                        VStack(spacing: 6) {
                            ForEach(seats) { seat in
                                HStack {
                                    Text(seat.name).lineLimit(1)
                                    Spacer()
                                    Text("\(seat.actionsByType.values.reduce(0, +)) actions")
                                }
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(.white)
                                .accessibilityElement(children: .combine)
                            }
                        }
                        .padding(12)
                        .glassPanel()
                    }
                    if let replay {
                        Button {
                            app.replayToWatch = ReplayRequest(log: replay.log, source: match, modeLabel: modeLabel)
                        } label: {
                            Label("Watch Replay", systemImage: "play.rectangle.fill")
                        }
                        .buttonStyle(PrimaryButtonStyle())
                        .accessibilityIdentifier("match.replay")
                        if reviewAvailable {
                            Button {
                                app.replayToWatch = ReplayRequest(log: replay.log, source: match, modeLabel: modeLabel, review: true)
                            } label: {
                                Label("Review Match", systemImage: "chart.line.uptrend.xyaxis")
                            }
                            .buttonStyle(SecondaryButtonStyle())
                            .accessibilityIdentifier("match.review")
                        }
                        SectionTitle(text: "Game Log")
                        ForEach(turns) { LogTurnCard(turn: $0) }
                    } else if loaded {
                        Label("This game has no replay. It was played before replays were saved, or it's older than the last \(DealStore.maxReplays) games.", systemImage: "info.circle")
                            .font(.footnote)
                            .foregroundStyle(SoftWhite(0.8))
                            .accessibilityIdentifier("match.noReplay")
                    }
                }
                .padding(18)
                .frame(maxWidth: 620)
                .frame(maxWidth: .infinity)
            }
        }
        .navigationTitle("Match")
        .navigationBarTitleDisplayMode(.inline)
        .onChange(of: app.replayToWatch?.id, initial: true) {
            practice = app.store.latestPractice(for: match)
        }
        .task {
            replay = app.store.replays().first { $0.id == match.id }
            loaded = true
            guard let replay else { return }
            let log = replay.log
            let source = match
            let eligible = replay.endedAt == source.endedAt && GameReviewModel.eligible(log, source: source)
            let result = await Task.detached(priority: .userInitiated) {
                let positions = log.positions()
                let final = positions.last ?? log.initial
                let turns = GameLogModel.turns(final.history, playerNames: final.players.map(\.name), finished: true, variant: final.resolvedVariant, you: Wording.youName(final.players))
                return (turns, eligible && !log.practiceDecisions(in: positions, source: source).isEmpty)
            }.value
            guard !Task.isCancelled else { return }
            turns = result.0
            reviewAvailable = result.1
        }
    }
}
