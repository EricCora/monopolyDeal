import Foundation

/// Results attributable to this device in retained history, independent of the chart filters.
public struct PlayerProgress: Sendable {
    public var games = 0
    public var wins = 0
    public var streak = 0
    public var best = 0
    public var dailyStreak = 0
    public var week: [(day: Date, met: Bool)] = []
    public var opponents: [String: (wins: Int, games: Int)] = [:]
    public var favorite: String?

    public init(_ history: [MatchRecord], now: Date = Date(), calendar: Calendar = .current) {
        var days = Set<String>()
        var colors: [String: Int] = [:]
        for match in history.sorted(by: { $0.endedAt < $1.endedAt }) {
            guard let won = match.viewerWon else { continue }
            games += 1
            if let difficulty = match.practiceDifficulty {
                opponents[difficulty.rawValue, default: (0, 0)].games += 1
                if won { opponents[difficulty.rawValue, default: (0, 0)].wins += 1 }
            }
            guard won else { streak = 0; continue }
            wins += 1
            streak += 1
            best = max(streak, best)
            for color in Set(match.winningSets ?? []) { colors[color, default: 0] += 1 }
            let day = DailyChallenge.dayString(Date(timeIntervalSince1970: match.startedAt / 1000), calendar: calendar)
            if match.mode == .daily_challenge && match.turnCount <= DailyChallenge(day: day).targetTurns {
                days.insert(day)
            }
        }
        favorite = colors.keys.sorted().max { colors[$0, default: 0] < colors[$1, default: 0] }
        func met(_ day: Date) -> Bool { days.contains(DailyChallenge.dayString(day, calendar: calendar)) }
        week = (-6...0).compactMap { calendar.date(byAdding: .day, value: $0, to: now) }.map { ($0, met($0)) }
        var offset = met(now) ? 0 : -1
        while let day = calendar.date(byAdding: .day, value: offset, to: now), met(day) {
            dailyStreak += 1
            offset -= 1
        }
    }
}
