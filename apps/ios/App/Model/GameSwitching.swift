import DealEngine
import DealStats
import Foundation

extension AppModel {
    func isCurrentDaily(_ game: GameState) -> Bool {
        !Engine.isGameOver(game).done &&
        DailyChallenge.dayString(Date(timeIntervalSince1970: game.createdAt / 1000)) == store.dailyChallenge().day &&
        !store.matchHistory().contains { $0.surface == .local && $0.startedAt == game.createdAt }
    }

    func undoGameSwitch() {
        guard let slot = undoSwitch else { return }
        switchTo(slot.gameState, mode: slot.matchMode ?? .hot_seat, options: slot.options ?? MatchOptions(),
                 log: slot.log, exchanging: slot)
        if !switchFailed { undoSwitch = nil }
    }

    func switchTo(_ game: GameState, mode: MatchMode, options: MatchOptions, log: GameLog?,
                  fresh: Bool = false, exchanging: SavedSlot? = nil, discard: Bool = false) {
        localMatch?.saveNow()
        do {
            undoSwitch = try store.switchGame(to: game, mode: mode, log: log, options: options,
                                              exchanging: exchanging, discard: discard, name: slotName)
            savedSlots = store.savedSlots()
            if fresh {
                preferences.gamePaused = false
                preferences.pausedGameId = nil
            }
            open(game, mode: mode, options: options, log: log)
        } catch SaveError.slotsFull {
            pendingSwitch = { [weak self] in
                self?.switchTo(game, mode: mode, options: options, log: log, fresh: fresh, discard: true)
            }
        } catch {
            switchFailed = true
        }
    }
}
