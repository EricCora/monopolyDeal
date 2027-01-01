import DealEngine
import Foundation

public struct ActiveGame: Codable, Hashable, Sendable {
    public var version = 1
    public var timestamp: Double
    public var gameState: GameState
    public var matchMode: MatchMode?
}

public struct SavedSlot: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var name: String
    public var createdAt: Double
    public var updatedAt: Double
    public var gameState: GameState
    public var matchMode: MatchMode?
    public var log: GameLog?
    public var options: MatchOptions?
    /// Set aside by switching games, not saved by hand: loading it takes it back out of the list.
    public var parked: Bool?
}

private struct RecoverableSavedSlots: Decodable {
    let slots: [SavedSlot]

    init(from decoder: Decoder) throws {
        var container = try decoder.unkeyedContainer()
        var slots: [SavedSlot] = []
        while !container.isAtEnd {
            // Advance past this element before decoding it so a bad slot cannot hide the others.
            let slotDecoder = try container.superDecoder()
            if let slot = try? SavedSlot(from: slotDecoder) { slots.append(slot) }
        }
        self.slots = slots
    }
}

public enum TableTheme: String, Codable, CaseIterable, Hashable, Sendable {
    case carbon, harbor, christmas, christmas_pink, premium_tabletop, classic_green, neon_arcade, sunset_lounge, royal_velvet, midnight_vault

    public var label: String {
        switch self {
        case .carbon: "Carbon"
        case .harbor: "Harbor"
        case .christmas: "Christmas"
        case .christmas_pink: "Pink Christmas"
        case .premium_tabletop: "Premium Tabletop"
        case .classic_green: "Classic Felt"
        case .neon_arcade: "Neon Arcade"
        case .sunset_lounge: "Sunset Lounge"
        case .royal_velvet: "Royal Velvet"
        case .midnight_vault: "Midnight Vault"
        }
    }
}

public struct Preferences: Codable, Hashable, Sendable {
    public var tableStyle = TableTheme.carbon
    public var cardBack = CardBackStyle.classic_red
    public var reducedEffects = false
    public var confirmRiskyActions = true
    public var soundEnabled = true
    public var hapticsEnabled = true
    public var coachEnabled = false
    public var hardCoach = false
    public var customRulesEnabled = false
    public var onlineName = ""
    public var gamePaused = false
    public var pausedGameId: String?
    /// What was on the turn clock when the game was paused, in seconds, so closing the app doesn't refill it.
    public var pausedClockUsed: Double?
    public var pausedClockRemaining: Double?
    /// On a phone, the game table turns sideways. Off keeps it upright.
    public var landscapeTable = true

    public init() {}

    /// A test run is silent: a simulator plays through the speakers of whoever's Mac it runs on.
    public func playsSound(inTestRun: Bool) -> Bool { soundEnabled && !inTestRun }

    private enum CodingKeys: String, CodingKey {
        case tableStyle, cardBack, reducedEffects, confirmRiskyActions, soundEnabled, hapticsEnabled, coachEnabled
        case hardCoach, customRulesEnabled, onlineName, gamePaused, pausedGameId, pausedClockUsed, pausedClockRemaining, landscapeTable
    }

    /// Every field falls back to its default, so a newer build can add settings freely.
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        tableStyle = (try? c.decodeIfPresent(TableTheme.self, forKey: .tableStyle)) ?? .carbon
        cardBack = (try? c.decodeIfPresent(CardBackStyle.self, forKey: .cardBack)) ?? .classic_red
        reducedEffects = (try? c.decodeIfPresent(Bool.self, forKey: .reducedEffects)) ?? false
        confirmRiskyActions = (try? c.decodeIfPresent(Bool.self, forKey: .confirmRiskyActions)) ?? true
        soundEnabled = (try? c.decodeIfPresent(Bool.self, forKey: .soundEnabled)) ?? true
        hapticsEnabled = (try? c.decodeIfPresent(Bool.self, forKey: .hapticsEnabled)) ?? true
        coachEnabled = (try? c.decodeIfPresent(Bool.self, forKey: .coachEnabled)) ?? false
        hardCoach = (try? c.decodeIfPresent(Bool.self, forKey: .hardCoach)) ?? false
        customRulesEnabled = (try? c.decodeIfPresent(Bool.self, forKey: .customRulesEnabled)) ?? false
        onlineName = (try? c.decodeIfPresent(String.self, forKey: .onlineName)) ?? ""
        gamePaused = (try? c.decodeIfPresent(Bool.self, forKey: .gamePaused)) ?? false
        pausedGameId = try? c.decodeIfPresent(String.self, forKey: .pausedGameId)
        pausedClockUsed = try? c.decodeIfPresent(Double.self, forKey: .pausedClockUsed)
        pausedClockRemaining = try? c.decodeIfPresent(Double.self, forKey: .pausedClockRemaining)
        landscapeTable = (try? c.decodeIfPresent(Bool.self, forKey: .landscapeTable)) ?? true
    }
}

public enum SaveError: Error, Equatable { case slotsFull }

/// JSON files in the app's support folder, one per kind of record. A file that can't be
/// read is treated as empty rather than blocking the app.
public final class DealStore: @unchecked Sendable {
    public static let maxSavedSlots = 5
    public static let maxHistory = 50

    private let directory: URL
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()

    public init(directory: URL) {
        self.directory = directory
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        try? recoverSwitch()
    }

    public static func defaultDirectory() -> URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return base.appendingPathComponent("MonopolyDeal", isDirectory: true)
    }

    func url(_ name: String) -> URL { directory.appendingPathComponent("\(name).v1.json") }

    private func load<T: Decodable>(_ type: T.Type, _ name: String) -> T? {
        guard let data = try? Data(contentsOf: url(name)) else { return nil }
        return try? decoder.decode(type, from: data)
    }

    private func save<T: Encodable>(_ value: T, _ name: String) {
        guard let data = try? encoder.encode(value) else { return }
        try? data.write(to: url(name), options: [.atomic])
    }

    private func remove(_ name: String) {
        try? FileManager.default.removeItem(at: url(name))
    }

    private static func nowMs() -> Double { (Date().timeIntervalSince1970 * 1000).rounded(.down) }

    // MARK: Active game

    public func saveActiveGame(_ state: GameState, mode: MatchMode) {
        save(ActiveGame(timestamp: Self.nowMs(), gameState: Engine.normalizeGameState(state), matchMode: mode), "activeGame")
    }

    public func loadActiveGame() -> ActiveGame? {
        guard var active = load(ActiveGame.self, "activeGame"), active.version == 1 else { return nil }
        active.gameState = Engine.normalizeGameState(active.gameState)
        return active
    }

    public func clearActiveGame() { remove("activeGame") }

    /// Puts back a game in progress exactly as it was saved, for Undo after a delete.
    public func restoreActiveGame(_ active: ActiveGame) { save(active, "activeGame") }

    // MARK: Save slots

    public func savedSlots() -> [SavedSlot] {
        (load(RecoverableSavedSlots.self, "savedGames")?.slots ?? [])
            .sorted { $0.updatedAt > $1.updatedAt }
            .prefix(Self.maxSavedSlots)
            .map {
                var slot = $0
                slot.gameState = Engine.normalizeGameState(slot.gameState)
                return slot
            }
    }

    @discardableResult
    public func upsertSlot(id: String? = nil, name: String, state: GameState, mode: MatchMode, log: GameLog? = nil, options: MatchOptions? = nil) throws -> [SavedSlot] {
        var slots = savedSlots()
        let now = Self.nowMs()
        if let id, let index = slots.firstIndex(where: { $0.id == id }) {
            let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty { slots[index].name = trimmed }
            slots[index].updatedAt = now
            slots[index].gameState = Engine.normalizeGameState(state)
            slots[index].matchMode = mode
            slots[index].log = log
            slots[index].options = options
            slots[index].parked = nil
        } else {
            if slots.count >= Self.maxSavedSlots { throw SaveError.slotsFull }
            slots.append(SavedSlot(id: "slot_\(Int(now))_\(UUID().uuidString.prefix(6))", name: name, createdAt: now, updatedAt: now, gameState: Engine.normalizeGameState(state), matchMode: mode, log: log, options: options))
        }
        save(slots, "savedGames")
        return savedSlots()
    }

    @discardableResult
    public func renameSlot(id: String, name: String) -> [SavedSlot] {
        var slots = savedSlots()
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        if let index = slots.firstIndex(where: { $0.id == id }), !trimmed.isEmpty {
            slots[index].name = trimmed
            slots[index].parked = nil
            slots[index].updatedAt = Self.nowMs()
            save(slots, "savedGames")
        }
        return savedSlots()
    }

    @discardableResult
    public func deleteSlot(id: String) -> [SavedSlot] {
        let slots = savedSlots().filter { $0.id != id }
        save(slots, "savedGames")
        return slots
    }

    /// Puts a deleted slot back unchanged at its old position, for Undo. Returns nil, and changes
    /// nothing, when all slots have filled up since.
    @discardableResult
    public func restoreSlot(_ slot: SavedSlot, at index: Int) -> [SavedSlot]? {
        var slots = savedSlots().filter { $0.id != slot.id }
        if slots.count >= Self.maxSavedSlots { return nil }
        slots.insert(slot, at: min(max(index, 0), slots.count))
        save(slots, "savedGames")
        return savedSlots()
    }

    // MARK: Stats

    public func matchHistory() -> [MatchRecord] { load([MatchRecord].self, "matchHistory") ?? [] }
    public func lifetimeStats() -> LifetimeStats { load(LifetimeStats.self, "lifetimeStats") ?? LifetimeStats() }
    public func achievements() -> AchievementState { load(AchievementState.self, "achievements") ?? AchievementState() }
    public func dailyChallenge() -> DailyChallenge {
        var challenge = DailyChallenge.current(load(DailyChallenge.self, "dailyChallenge"))
        if challenge.bestWinTurnCount == nil {
            // The legacy best field includes losses. Recover only today's verifiable wins.
            challenge.bestWinTurnCount = matchHistory().filter {
                $0.mode == .daily_challenge && $0.viewerWon == true
                    && DailyChallenge.dayString(Date(timeIntervalSince1970: $0.startedAt / 1000)) == challenge.day
            }.map(\.turnCount).min()
        }
        return challenge
    }

    public struct RecordedMatch: Sendable {
        public var lifetime: LifetimeStats
        public var unlocked: [AchievementId]
    }

    /// Adds a finished match to history, lifetime stats, achievements and, for a daily
    /// game, the daily challenge. Online and local games both call this.
    @discardableResult
    public func record(_ match: MatchRecord) -> RecordedMatch {
        var history = matchHistory()
        // A local game finished again from an old save starts at the same moment but ends at
        // another, and never counts twice.
        guard !history.contains(where: {
            $0.id == match.id || (match.surface == .local && $0.surface == .local
                && $0.startedAt == match.startedAt && $0.endedAt != match.endedAt)
        }) else {
            return RecordedMatch(lifetime: lifetimeStats(), unlocked: [])
        }
        history.insert(match, at: 0)
        save(Array(history.prefix(Self.maxHistory)), "matchHistory")
        let lifetime = StatsBuilder.applying(match, to: lifetimeStats())
        save(lifetime, "lifetimeStats")
        let previous = achievements()
        let next = previous.applying(match)
        save(next, "achievements")
        if match.mode == .daily_challenge {
            let daily = dailyChallenge()
            if DailyChallenge.dayString(Date(timeIntervalSince1970: match.startedAt / 1000)) == daily.day {
                save(daily.applying(match), "dailyChallenge")
            }
        }
        return RecordedMatch(lifetime: lifetime, unlocked: next.newUnlocks(comparedTo: previous))
    }

    /// Keep practice out of the official record and out of every stats reducer.
    public func latestPractice(for match: MatchRecord) -> PracticeResult? {
        guard match.permitsPractice else { return nil }
        return load([PracticeResult].self, "practiceResults")?.first { $0.matchID == match.id }
    }

    public func savePractice(_ result: PracticeResult) {
        let ids = Set(matchHistory().filter(\.permitsPractice).map(\.id))
        guard ids.contains(result.matchID) else { return }
        let others = (load([PracticeResult].self, "practiceResults") ?? [])
            .filter { $0.matchID != result.matchID && ids.contains($0.matchID) }
        save(Array(([result] + others).prefix(Self.maxHistory)), "practiceResults")
    }

    public func clearStats() {
        remove("practiceResults")
        ["matchHistory", "lifetimeStats", "achievements", "dailyChallenge"].forEach(remove)
    }

    // MARK: Replays

    public static let maxReplays = 50

    public func replays() -> [StoredReplay] { load([StoredReplay].self, "replays") ?? [] }

    public func saveReplay(_ replay: StoredReplay) {
        save(Array(([replay] + replays().filter { $0.id != replay.id }).prefix(Self.maxReplays)), "replays")
    }

    /// The running game's log, if it belongs to this game.
    public func activeReplay(for game: GameState) -> GameLog? {
        guard let log = load(GameLog.self, "activeReplay"), log.initial.createdAt == game.createdAt else { return nil }
        return log
    }

    public func saveActiveReplay(_ log: GameLog?) {
        if let log { save(log, "activeReplay") } else { remove("activeReplay") }
    }

    // MARK: Match options

    public func matchOptions(for game: GameState) -> MatchOptions {
        guard let stored = load(MatchOptions.self, "matchOptions"), stored.gameCreatedAt == game.createdAt else { return MatchOptions() }
        return stored
    }

    public func saveMatchOptions(_ options: MatchOptions, for game: GameState) {
        var stored = options
        stored.gameCreatedAt = game.createdAt
        save(stored, "matchOptions")
    }

    // MARK: Preferences

    public func preferences() -> Preferences { load(Preferences.self, "preferences") ?? Preferences() }
    public func savePreferences(_ preferences: Preferences) { save(preferences, "preferences") }

    // MARK: First game

    public func firstGameOffered() -> Bool { load(Bool.self, "firstGameOffered") ?? false }
    public func markFirstGameOffered() { save(true, "firstGameOffered") }

    // MARK: Table School

    public func finishedLessons() -> Set<String> { load(Set<String>.self, "finishedLessons") ?? [] }
    public func markLessonFinished(_ id: String) { save(finishedLessons().union([id]), "finishedLessons") }
}
