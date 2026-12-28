import DealEngine
import Foundation

/// A plan is written before either file changes. Reapplying it after termination
/// replaces the same slot, including when Undo exchanged two played games.
struct GameSwitch: Codable {
    let active: ActiveGame
    let log: GameLog?
    let options: MatchOptions
    let insert: SavedSlot?
    let removeId: String?
    /// The game being left, as last saved. Nil when there was none.
    var from: Double?
    /// The slot this switch empties, so an abandoned switch can put it back.
    var taken: SavedSlot?
}

extension DealStore {
    public func switchGame(to game: GameState, mode: MatchMode, log: GameLog?, options: MatchOptions,
                           exchanging slot: SavedSlot? = nil, discard: Bool = false,
                           name: (GameState) -> String) throws -> SavedSlot? {
        try recoverSwitch()
        let slots = savedSlots()
        if let slot, !slots.contains(slot) { throw CocoaError(.fileReadUnknown) }
        let now = floor(Date.now.timeIntervalSince1970 * 1000)
        var insert: SavedSlot?
        if !discard, let current = loadActiveGame(), worthKeeping(current.gameState) {
            guard slot != nil || slots.count < Self.maxSavedSlots else { throw SaveError.slotsFull }
            let state = current.gameState
            let saved = slots.contains { $0.id != slot?.id && $0.gameState == state }
            insert = saved ? nil : SavedSlot(id: slot?.id ?? UUID().uuidString, name: name(state), createdAt: now,
                               updatedAt: now, gameState: state, matchMode: current.matchMode,
                               log: activeReplay(for: state), options: matchOptions(for: state), parked: true)
        }
        var match = options
        match.gameCreatedAt = game.createdAt
        let plan = GameSwitch(active: ActiveGame(timestamp: now, gameState: game, matchMode: mode),
                              log: log, options: match, insert: insert, removeId: slot?.id,
                              from: loadActiveGame()?.timestamp, taken: slot)
        try JSONEncoder().encode(plan).write(to: url("gameSwitch"), options: .atomic)
        try recoverSwitch()
        return insert
    }

    /// Unfinished, and either started or part of a best-of-3 that has been.
    private func worthKeeping(_ game: GameState) -> Bool {
        !Engine.isGameOver(game).done && (!game.history.isEmpty || (matchOptions(for: game).series?.gameNumber ?? 1) > 1)
    }

    /// The switch failed, and the player carried on with the game they were in.
    private func overtaken(_ plan: GameSwitch) -> Bool {
        guard let from = plan.from else { return false }
        guard let active = loadActiveGame() else { return true }
        return active.timestamp != from && active.gameState != Engine.normalizeGameState(plan.active.gameState)
    }

    func recoverSwitch() throws {
        let path = url("gameSwitch")
        guard FileManager.default.fileExists(atPath: path.path) else { return }
        guard let plan = try? JSONDecoder().decode(GameSwitch.self, from: Data(contentsOf: path)) else {
            // Unreadable, so it can never be finished. Left in place it would block every new game.
            try FileManager.default.removeItem(at: path)
            return
        }
        let encoder = JSONEncoder()
        if overtaken(plan) {
            if let taken = plan.taken {
                try encoder.encode([taken] + savedSlots().filter { $0.id != taken.id }).write(to: url("savedGames"), options: .atomic)
            }
            try FileManager.default.removeItem(at: path)
            return
        }
        if plan.insert != nil || plan.removeId != nil {
            var slots = savedSlots().filter { $0.id != plan.insert?.id && $0.id != plan.removeId }
            if let insert = plan.insert { slots.insert(insert, at: 0) }
            guard slots.count <= Self.maxSavedSlots else { throw SaveError.slotsFull }
            try encoder.encode(slots).write(to: url("savedGames"), options: .atomic)
        }
        try encoder.encode(plan.active).write(to: url("activeGame"), options: .atomic)
        try encoder.encode(plan.options).write(to: url("matchOptions"), options: .atomic)
        if let log = plan.log {
            try encoder.encode(log).write(to: url("activeReplay"), options: .atomic)
        } else if FileManager.default.fileExists(atPath: url("activeReplay").path) {
            try FileManager.default.removeItem(at: url("activeReplay"))
        }
        try FileManager.default.removeItem(at: path)
    }
}
