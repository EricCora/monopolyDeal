import DealEngine
import Foundation

/// Changes what is shown, never what is saved: replays parse the engine's messages. Mirrors `wording.ts`.
public enum Wording {
    static let chainResolved = "Action resolved after counter chain."

    public static func cards(_ count: Int) -> String { "\(count) \(count == 1 ? "card" : "cards")" }

    /// The one human's name, if nobody picked it: "You", or a numbered seat. Nil when the name should stay.
    public static func youName(_ players: [PlayerState]) -> String? {
        let humans = players.filter { $0.controller != .bot }
        guard humans.count == 1, humans[0].name.wholeMatch(of: /You|Player \d+/) != nil else { return nil }
        return humans[0].name
    }

    /// Who won the series, or nil while it is still being played.
    public static func seriesHeadline(winner: String?, you: String?) -> String? {
        winner.map { $0 == you || $0 == "You" ? "You take the series" : "\($0) takes the series" }
    }

    public static func say(_ message: String, you: String?) -> String {
        phrase(message.replacingOccurrences(of: "_", with: " "), you: you)
    }

    /// `say` for the log, which leaves color ids to whoever draws the line.
    static func phrase(_ message: String, you: String?) -> String {
        var text = message
            .replacingOccurrences(of: chainResolved, with: "Just Say No was overruled. The action went through.")
            .replacingOccurrences(of: #"\b1 cards\b"#, with: "1 card", options: .regularExpression)
        guard let you else { return text }
        // Names here are "You" or "Player N", so nothing needs escaping. Last first, so earlier ranges stay put.
        guard let pattern = try? NSRegularExpression(pattern: "\\b\(you)\\b('s)?( wins| gets)?") else { return text }
        for match in pattern.matches(in: text, range: NSRange(text.startIndex..., in: text)).reversed() {
            guard let range = Range(match.range, in: text) else { continue }
            let before = text[..<range.lowerBound]
            let opens = before.isEmpty || [". ", ": ", "· "].contains { before.hasSuffix($0) }
            var word = match.range(at: 1).location == NSNotFound ? "you" : "your"
            if opens { word = "Y" + word.dropFirst() }
            if let verb = Range(match.range(at: 2), in: text) { word += text[verb].dropLast() }
            text.replaceSubrange(range, with: word)
        }
        return text
    }
}

public extension PostGameSummary {
    /// The results screen's copy. Records and share data keep the seats' real names.
    func personalized(_ seats: [PlayerState]) -> PostGameSummary {
        let you = Wording.youName(seats)
        func say(_ text: String) -> String { Wording.say(text, you: you) }
        var copy = self
        if let winnerName, winnerName == you { copy.winnerName = "You" }
        copy.finalSwing = say(finalSwing)
        copy.winningMove = say(winningMove)
        copy.momentumShift = say(momentumShift)
        for index in copy.players.indices where copy.players[index].name == you { copy.players[index].name = "You" }
        // Every response window ends in this line, whether or not anyone said no.
        copy.recentEvents = recentEvents.filter { $0.message != Wording.chainResolved }.map { event in
            var shown = event
            shown.message = say(event.message)
            return shown
        }
        return copy
    }
}
