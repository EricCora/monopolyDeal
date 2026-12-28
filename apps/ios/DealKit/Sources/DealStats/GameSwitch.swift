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
        if !discard, let current = loadActiveGame(), !current.gameState.history.isEmpty,
           !Engine.isGameOver(current.gameState).done {
            guard slot != nil || slots.count < Self.maxSavedSlots else { throw SaveError.slotsFull }
            let state = current.gameState
            insert = SavedSlot(id: slot?.id ?? UUID().uuidString, name: name(state), createdAt: now,
                               updatedAt: now, gameState: state, matchMode: current.matchMode,
                               log: activeReplay(for: state), options: matchOptions(for: state), parked: true)
        }
        var match = options
        match.gameCreatedAt = game.createdAt
        let plan = GameSwitch(active: ActiveGame(timestamp: now, gameState: game, matchMode: mode),
                              log: log, options: match, insert: insert, removeId: slot?.id)
        try JSONEncoder().encode(plan).write(to: url("gameSwitch"), options: .atomic)
        try recoverSwitch()
        return insert
    }

    func recoverSwitch() throws {
        let path = url("gameSwitch")
        guard FileManager.default.fileExists(atPath: path.path) else { return }
        let plan = try JSONDecoder().decode(GameSwitch.self, from: Data(contentsOf: path))
        let encoder = JSONEncoder()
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
