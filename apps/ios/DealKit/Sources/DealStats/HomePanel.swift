import DealEngine
import Foundation

// What the panel at the top of home shows. Mirrors `src/stats/homePanel.ts`.

public struct HomeSeat: Hashable, Sendable, Identifiable {
    public var id: String
    public var name: String
    public var handCount: Int
    public var bank: Int
    /// Colors the seat has properties in.
    public var colors: [PropertyColor]
    public var completeSets: Int
    public var isTurn: Bool
}

/// Public information only: what anyone at the table can see. Never a hand.
public struct HomeTable: Hashable, Sendable {
    public var headline: String
    public var setsToWin: Int
    public var seats: [HomeSeat]

    public init(_ state: GameState) {
        let variant = state.resolvedVariant
        let current = state.players[state.currentPlayerIndex]
        headline = state.winnerId != nil ? "Game over" : current.name == "You" ? "Your turn" : "\(current.name)'s turn"
        setsToWin = state.ruleset?.winCompleteSets ?? 3
        seats = state.players.map { player in
            HomeSeat(
                id: player.id,
                name: player.name,
                handCount: player.hand.count,
                bank: Engine.totalBankValue(player, variant),
                colors: Engine.propertyColors.filter { !player.properties[$0].isEmpty },
                completeSets: Engine.countCompleteSets(player, variant),
                isTurn: state.winnerId == nil && player.id == current.id
            )
        }
    }
}

public struct HomeRecap: Hashable, Sendable {
    public var headline: String
    public var beat: String
    public var meta: String
    public var when: String
    public var sets: [PropertyColor]

    public init(headline: String, beat: String, meta: String, when: String, sets: [PropertyColor]) {
        self.headline = headline
        self.beat = beat
        self.meta = meta
        self.when = when
        self.sets = sets
    }

    public init(_ record: MatchRecord, now: Date = Date()) {
        var others = record.players
        if let winner = record.winnerName, let seat = others.firstIndex(of: winner) { others.remove(at: seat) }
        let names = Self.listed(others.map { $0 == "You" ? "you" : $0 })
        let variant: String? = switch record.variant {
        case .classic: "Classic"
        case .no_mercy: "No Mercy"
        case nil: nil
        }
        let turns = "\(record.turnCount) \(record.turnCount == 1 ? "turn" : "turns")"
        if let winner = record.winnerName {
            headline = winner == "You" ? "You win!" : "\(winner) wins!"
            beat = "Beat \(names)"
        } else {
            headline = "Nobody wins"
            beat = names
        }
        meta = [variant, turns].compactMap { $0 }.joined(separator: " · ")
        when = Self.whenText(record.endedDate, now: now)
        sets = (record.winningSets ?? []).compactMap(PropertyColor.init(rawValue:))
    }

    private static func listed(_ names: [String]) -> String {
        guard names.count > 1 else { return names.first ?? "" }
        return "\(names.dropLast().joined(separator: ", ")) and \(names[names.count - 1])"
    }

    private static func whenText(_ ended: Date, now: Date) -> String {
        let day = DailyChallenge.dayString(ended)
        if day == DailyChallenge.dayString(now) { return "Today" }
        if let yesterday = Calendar.current.date(byAdding: .day, value: -1, to: now), day == DailyChallenge.dayString(yesterday) {
            return "Yesterday"
        }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "MMM d"
        return formatter.string(from: ended)
    }
}

public enum HomePanel: Hashable, Sendable {
    case table(HomeTable)
    case deal(day: String, hand: [String], targetTurns: Int)
    case recap(HomeRecap)

    /// The first seat's opening hand in a daily challenge.
    public static func openingHand(seed: Int) -> [String] {
        Engine.createGame(GameConfig(players: [
            PlayerConfig(id: "p1", name: "You"),
            PlayerConfig(id: "p2", name: "Daily Rival", controller: .bot),
        ], seed: seed)).players[0].hand
    }

    /// The first that applies: the game in progress; the last game, once any game has finished
    /// today; today's daily hand. `history` is newest first.
    public static func select(activeGame: GameState?, history: [MatchRecord], daily: DailyChallenge, now: Date = Date()) -> HomePanel {
        if let activeGame { return .table(HomeTable(activeGame)) }
        let today = DailyChallenge.dayString(now)
        if let last = history.first, history.contains(where: { DailyChallenge.dayString($0.endedDate) == today }) {
            return .recap(HomeRecap(last, now: now))
        }
        return .deal(day: daily.day, hand: openingHand(seed: daily.seed), targetTurns: daily.targetTurns)
    }
}
