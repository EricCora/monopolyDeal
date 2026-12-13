import DealEngine
import Foundation

// Cosmetic choices are available from the first launch. Actual achievements are separate.

public enum CardBackStyle: String, Codable, CaseIterable, Hashable, Sendable {
    case classic_red, ocean_blue, forest_green, midnight_gold, neon_grid

    public var label: String {
        switch self {
        case .classic_red: "Classic Red"
        case .ocean_blue: "Ocean Blue"
        case .forest_green: "Forest Green"
        case .midnight_gold: "Midnight Gold"
        case .neon_grid: "Neon Grid"
        }
    }
}

// Preserve existing result and preferences call sites without consulting personal stats.
extension TableTheme {
    public func isUnlocked(_ counters: AchievementState.Counters) -> Bool { true }
}

extension CardBackStyle {
    public func isUnlocked(_ counters: AchievementState.Counters) -> Bool { true }
}

public enum Unlockables {
    public static func newlyUnlocked(before: AchievementState.Counters, after: AchievementState.Counters) -> [String] { [] }
}

// MARK: Replays

/// An opening state and its moves, which rebuild the game exactly because the engine is deterministic.
public struct GameLog: Codable, Hashable, Sendable {
    public var initial: GameState
    public var actions: [Action]

    public init(initial: GameState, actions: [Action] = []) {
        self.initial = initial
        self.actions = actions
    }

    /// Every position of the game. A move that won't apply ends the replay there.
    public func positions() -> [GameState] {
        // A redacted/corrupt log cannot safely enter the engine's card lookups.
        guard (2...5).contains(initial.players.count),
              initial.players.indices.contains(initial.currentPlayerIndex),
              Set(initial.players.map(\.id)).count == initial.players.count else { return [] }
        let known: (String) -> Bool = { Catalog.lookup($0, initial.resolvedVariant) != nil }
        guard initial.drawPile.allSatisfy(known), initial.discardPile.allSatisfy(known),
              initial.players.allSatisfy({ player in
                  player.hand.allSatisfy(known) && player.bank.allSatisfy(known) &&
                  PropertyColor.allCases.allSatisfy { player.properties[$0].allSatisfy { known($0.cardId) } }
              }) else { return [] }
        var result = [initial]
        var state = initial
        for action in actions {
            let ids = [action.cardId, action.giveCardId, action.takeCardId, action.actionCardId].compactMap { $0 }
            guard ids.allSatisfy(known), (action.cards ?? []).allSatisfy(known), (action.pick ?? []).allSatisfy(known) else { break }
            let next = Engine.applyPresentedAction(state, action)
            if next.error != nil { break }
            state = next.state
            result.append(state)
        }
        return result
    }

    /// The recorded draw step for the sole human's turn in a complete local replay.
    public static func retryTurnStart(in positions: [GameState], actionCount: Int, at index: Int) -> GameState? {
        guard positions.indices.contains(index), let last = positions.last,
              positions.count == actionCount + 1, Engine.isGameOver(last).done else { return nil }
        let current = positions[index]
        let humans = current.players.filter { $0.controller != .bot }
        guard !Engine.isGameOver(current).done, humans.count == 1,
              current.players[current.currentPlayerIndex].id == humans[0].id else { return nil }
        return positions[...index].reversed()
            .prefix(while: { $0.turnCount == current.turnCount })
            .first(where: { $0.turn.phase == .draw && $0.pending == nil })
    }
}

public struct StoredReplay: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var endedAt: Double
    public var title: String
    public var initial: GameState
    public var actions: [Action]

    public init(id: String, endedAt: Double, title: String, log: GameLog) {
        self.id = id
        self.endedAt = endedAt
        self.title = title
        initial = log.initial
        actions = log.actions
    }

    public var log: GameLog { GameLog(initial: initial, actions: actions) }
}

// MARK: Match options

public struct MatchSeries: Codable, Hashable, Sendable {
    public var bestOf: Int
    public var wins: [String: Int]
    public var gameNumber: Int
    public var winnerId: PlayerId?

    public init(bestOf: Int = 3, wins: [String: Int] = [:], gameNumber: Int = 1, winnerId: PlayerId? = nil) {
        self.bestOf = bestOf
        self.wins = wins
        self.gameNumber = gameNumber
        self.winnerId = winnerId
    }

    public func recording(winner: PlayerId) -> MatchSeries {
        guard winnerId == nil else { return self }
        var next = self
        next.wins[winner, default: 0] += 1
        if next.wins[winner, default: 0] * 2 > bestOf { next.winnerId = winner }
        return next
    }

    /// The next game of this series, or game one of a fresh series once this one is won.
    public var next: MatchSeries {
        if winnerId != nil { return MatchSeries(bestOf: bestOf) }
        var next = self
        next.gameNumber += 1
        return next
    }
}

/// Speed and series, tied to the game they were chosen for.
public struct MatchOptions: Codable, Hashable, Sendable {
    public var speed = false
    /// How long a Speed turn lasts: 30, 45 or 60.
    public var speedSeconds: Int?
    public var series: MatchSeries?
    public var gameCreatedAt: Double = 0

    public init(speed: Bool = false, speedSeconds: Int? = nil, series: MatchSeries? = nil) {
        self.speed = speed
        self.speedSeconds = speedSeconds
        self.series = series
    }
}
