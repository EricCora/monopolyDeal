import Foundation

/// What the table and Home say about the daily goal. Mirrors src/stats/dailyStatus.ts.
public extension DailyChallenge {
    /// The goal is gone once the turn count passes the target.
    func goalLine(turn: Int) -> String {
        turn > targetTurns ? "Daily goal missed" : "Win by turn \(targetTurns)"
    }

    /// Finished at least one of today's daily games without reaching the goal. A saved day
    /// other than today says nothing.
    func triedToday(now: Date = Date()) -> Bool {
        day == Self.dayString(now) && !completed && attempts > 0
    }
}
