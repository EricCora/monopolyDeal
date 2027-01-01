import DealEngine
import DealNearby
import DealOnline
import DealStats
import Foundation
import Observation
import SwiftUI

/// Setup choices for a new local game. Mirrors `SetupViewModel`.
struct GameSetup {
    var variant = GameVariant.classic
    var playerCount = 2
    var names = ["Player 1", "Player 2", "Player 3", "Player 4", "Player 5"]
    var controllers = Array(repeating: PlayerController.human, count: 5)
    var difficulties = Array(repeating: BotDifficulty.easy, count: 5)
    /// A stable id per seat, in seat order, so a seat keeps its identity when the turn order changes.
    var seatIds = [1, 2, 3, 4, 5]
    var winCompleteSets = 3
    var maxHandAtEndTurn = 7
    var maxPlaysPerTurn = 3
    var speedMode = false
    var speedSeconds = 45
    var bestOfThree = false

    var ruleset: Ruleset {
        Ruleset(
            winCompleteSets: min(5, max(2, winCompleteSets)),
            maxHandAtEndTurn: min(12, max(4, maxHandAtEndTurn)),
            maxPlaysPerTurn: min(6, max(1, maxPlaysPerTurn))
        )
    }

    /// Gives a seat that becomes a bot a random name, and "Player N" back when it stops being one.
    mutating func setController(_ controller: PlayerController, at index: Int) {
        controllers[index] = controller
        let others = names.indices.filter { $0 != index }.map { names[$0] }
        names[index] = BotNames.seatName(names[index], at: index, for: controller, taken: others)
    }

    /// The seats in play, top (first to move) first.
    var seats: [SetupSeat] { seatIds.prefix(playerCount).map(SetupSeat.init) }

    /// Puts the seats in play in a new turn order, each with its own name, controller and bot level.
    /// `order` must name every seat in play once. Seats past the player count stay where they are.
    @discardableResult
    mutating func reorder(_ order: [Int]) -> Bool {
        let inPlay = Array(seatIds.prefix(playerCount))
        guard order.count == inPlay.count, Set(order).count == order.count, order != inPlay else { return false }
        let from = order.compactMap { inPlay.firstIndex(of: $0) }
        guard from.count == order.count else { return false }
        func permute<T>(_ values: [T]) -> [T] {
            var next = values
            for (position, index) in from.enumerated() { next[position] = values[index] }
            return next
        }
        seatIds = permute(seatIds)
        names = permute(names)
        controllers = permute(controllers)
        difficulties = permute(difficulties)
        return true
    }

    /// Moves the seat at `index` one place up (`by: -1`) or down (`by: 1`) in the turn order.
    @discardableResult
    mutating func move(_ index: Int, by step: Int) -> Bool {
        var order = Array(seatIds.prefix(playerCount))
        let target = index + step
        guard order.indices.contains(index), order.indices.contains(target) else { return false }
        order.swapAt(index, target)
        return reorder(order)
    }

    var players: [PlayerConfig] {
        let starting = BotNames.startingNames((0..<playerCount).map { (names[$0], controllers[$0]) })
        return (0..<playerCount).map { index in
            PlayerConfig(
                id: "p\(index + 1)",
                name: starting[index],
                controller: controllers[index],
                botDifficulty: difficulties[index]
            )
        }
    }
}

/// One seat on the New Game screen, for dragging into a new turn order.
struct SetupSeat: Hashable, Identifiable {
    var id: Int
}

enum AppRoute: Hashable {
    case setup, saved, stats, settings, online, nearby, school
}

/// App-wide state: navigation, stored data, and the game in progress.
@MainActor
@Observable
final class AppModel {
    let store: DealStore
    var preferences: Preferences {
        didSet { store.savePreferences(preferences) }
    }
    var path: [AppRoute] = []
    var setup = GameSetup()
    var localMatch: LocalMatch?
    var undoSwitch: SavedSlot?
    var pendingSwitch: (() -> Void)?
    var switchFailed = false
    var onlineMatch: OnlineMatch?
    var activeGame: ActiveGame?
    var savedSlots: [SavedSlot] = []
    var history: [MatchRecord] = []
    var lifetime = LifetimeStats()
    var achievements = AchievementState()
    var dailyChallenge: DailyChallenge
    /// Home offers a guided first game to someone who has never played here.
    var firstGameOffer = false
    var firstGameTips = false
    var pendingJoinCode: String?
    var replayRematchMatch: Double?
    var storedRoom: RoomSession?
    var onlineError: String?
    var onlineBusy = false
    /// Hosting a nearby table on this phone.
    var nearbyHost: NearbyHostMatch?
    /// A seat at another phone's nearby table, while it's on screen.
    var nearbyGuest: NearbyGuestMatch?
    /// Lists the tables close by. It keeps this phone's seat while the table is off screen.
    var nearbyBrowser: NearbyGuest?
    /// A table this phone was hosting, to continue.
    var savedNearbyTable: NearbyTable?
    /// A finished game opened from a save, shown straight on the results screen.
    var viewedSummary: ViewedSummary?
    /// A saved game opened from the Stats screen, to watch it back.
    var replayToWatch: ReplayRequest?

    struct ViewedSummary: Identifiable {
        let id = UUID()
        var game: GameState
        var summary: PostGameSummary
    }

    let client: RoomClient
    private let launch = LaunchOptions()

    init() {
        // A throwaway save folder means a test run, which starts with god mode off.
        if LaunchOptions().storeDirectory != nil { UserDefaults.standard.removeObject(forKey: GodMode.storageKey); UserDefaults.standard.removeObject(forKey: GodMode.ownerKey) }
        let store = DealStore(directory: LaunchOptions().storeDirectory ?? DealStore.defaultDirectory())
        self.store = store
        preferences = store.preferences()
        dailyChallenge = store.dailyChallenge()
        client = RoomClient(
            baseURL: LaunchOptions().serverURL ?? RoomClient.productionURL,
            turnBaseURL: LaunchOptions().serverURL ?? RoomClient.productionTurnURL
        )
        storedRoom = SessionVault.load()
        savedNearbyTable = NearbyVault.loadTable()
        reloadStoredData()
        if launch.resumeOnLaunch { resumeActive() }
        // A build installed from the report banner reopens the game that was saved for it.
        if UserDefaults.standard.bool(forKey: "report.resumeAfterInstall") {
            UserDefaults.standard.removeObject(forKey: "report.resumeAfterInstall")
            if !launch.resumeOnLaunch { resumeActive() }
        }
        if let route = launch.route { path = [route] }
        #if DEBUG
        // For reviewing themes: `-tableStyle neon_arcade -reducedEffects YES`.
        if let raw = UserDefaults.standard.string(forKey: "tableStyle"), let style = TableTheme(rawValue: raw) { preferences.tableStyle = style }
        if UserDefaults.standard.object(forKey: "reducedEffects") != nil { preferences.reducedEffects = UserDefaults.standard.bool(forKey: "reducedEffects") }
        if UserDefaults.standard.object(forKey: "landscapeTable") != nil { preferences.landscapeTable = UserDefaults.standard.bool(forKey: "landscapeTable") }
        autoplayRemaining = launch.autoplayGames
        if autoplayRemaining > 0 { startFromSetupForAutoplay() }
        if let room = UserDefaults.standard.string(forKey: "autoplayOnlineRoom") {
            preferences.onlineName = "iPhone Auto"
            Task { await joinRoom(code: room) }
        }
        if let role = UserDefaults.standard.string(forKey: "autoplayNearby") { startNearbyAutoplay(role) }
        #endif
        #if DEBUG && targetEnvironment(simulator)
        if LaunchOptions().circuitMenuPreview && preferences.onlineName.isEmpty {
            preferences.onlineName = "Alex"
        }
        if ClubFixture.enabled {
            if let raw = UserDefaults.standard.string(forKey: "circuitPalette"), let style = TableTheme(rawValue: raw) {
                preferences.tableStyle = style
            }
            let (table, log) = ClubFixture.replay()
            preferences.landscapeTable = true
            open(table, mode: .practice, log: log)
        }
        #endif
    }

    func reloadStoredData() {
        activeGame = store.loadActiveGame()
        savedSlots = store.savedSlots()
        history = store.matchHistory()
        lifetime = store.lifetimeStats()
        achievements = store.achievements()
        dailyChallenge = store.dailyChallenge()
        // Saves, history or an online room mean this player isn't new. That is remembered, so
        // deleting them later doesn't bring the offer back.
        let newPlayer = FirstGameTip.shouldOffer(
            offered: false, activeGame: activeGame != nil, savedGames: savedSlots.count,
            finishedGames: history.count + lifetime.players.count,
            hasRoom: storedRoom != nil && !launch.ignoresStoredRoom)
        let offered = store.firstGameOffered()
        if !newPlayer && !offered { store.markFirstGameOffered() }
        firstGameOffer = newPlayer && !offered && !launch.suppressesFirstGameOffer
    }

    func dismissFirstGame() {
        store.markFirstGameOffered()
        firstGameOffer = false
    }

    /// An ordinary Easy practice game, with tips.
    func startFirstGame() {
        dismissFirstGame()
        startPractice()
        firstGameTips = true
    }

    func feedback(_ tone: Feedback.Tone) {
        Feedback.play(tone, haptics: preferences.hapticsEnabled, sound: preferences.playsSound(inTestRun: LaunchOptions().storeDirectory != nil))
    }

    #if DEBUG
    /// Self-play for soak tests. Launch with `-autoplayGames 3 -autoplayVariant no_mercy`.
    private var autoplayRemaining = 0

    private func startFromSetupForAutoplay() {
        setup.variant = launch.autoplayVariant
        setup.playerCount = launch.autoplayPlayers
        // Bots in every other seat keep you at the bottom of the table, for screenshots.
        if UserDefaults.standard.bool(forKey: "autoplayBots") {
            for index in 1..<setup.playerCount { setup.controllers[index] = .bot }
        }
        startFromSetup()
    }

    private func autoplayFinishedGame() {
        autoplayRemaining -= 1
        guard autoplayRemaining > 0 else { return }
        Task {
            try? await Task.sleep(for: .seconds(1.5))
            startFromSetupForAutoplay()
        }
    }
    #endif

    // MARK: Local games

    func open(_ game: GameState, mode: MatchMode, options: MatchOptions = MatchOptions(), log: GameLog?) {
        firstGameTips = false
        // Any game at the table ends the first-game offer for good.
        dismissFirstGame()
        localMatch?.stop()
        let match = LocalMatch(
            game: game,
            mode: mode,
            options: options,
            log: log,
            store: store,
            preferences: { [weak self] in self?.preferences ?? Preferences() },
            updatePreferences: { [weak self] change in
                if var prefs = self?.preferences {
                    change(&prefs)
                    self?.preferences = prefs
                }
            },
            onFeedback: { [weak self] tone in self?.feedback(tone) }
        )
        if let delay = launch.botDelay { match.botDelay = delay }
        if let seconds = options.speedSeconds { match.speedTurnSeconds = Double(seconds) }
        if let seconds = launch.speedTurnSeconds { match.speedTurnSeconds = seconds }
        localMatch = match
        #if DEBUG
        if autoplayRemaining > 0 {
            match.autoplayAll = true
            match.onFinished = { [weak self] in self?.autoplayFinishedGame() }
        }
        #endif
        match.start()
    }

    private func newGame(players: [PlayerConfig], variant: GameVariant = .classic, seed: Int? = nil, ruleset: Ruleset? = nil, mode: MatchMode, options: MatchOptions = MatchOptions()) {
        let game = Engine.createGame(GameConfig(players: players, seed: seed ?? launch.seed, variant: variant, ruleset: ruleset ?? launch.ruleset))
        switchTo(game, mode: mode, options: options, log: GameLog(initial: game), fresh: true)
    }

    func startFromSetup() {
        let hasBot = setup.players.contains { $0.controller == .bot }
        let ruleset = setup.variant == .classic && preferences.customRulesEnabled ? setup.ruleset : nil
        let options = MatchOptions(speed: setup.speedMode, speedSeconds: setup.speedSeconds, series: setup.bestOfThree ? MatchSeries() : nil)
        newGame(players: setup.players, variant: setup.variant, ruleset: ruleset, mode: hasBot ? .practice : .hot_seat, options: options)
    }

    func startPractice(variant: GameVariant = .classic, hard: Bool = false) {
        newGame(players: [
            PlayerConfig(id: "p1", name: "You", controller: .human, botDifficulty: .easy),
            PlayerConfig(id: "p2", name: "House Bot", controller: .bot, botDifficulty: hard ? .hard : .easy),
        ], variant: variant, mode: .practice)
    }

    func startDailyChallenge() {
        let challenge = store.dailyChallenge()
        if let game = store.loadActiveGame(), game.matchMode == .daily_challenge, isCurrentDaily(game.gameState) {
            resumeActive()
            return
        }
        if let slot = store.savedSlots().first(where: { $0.matchMode == .daily_challenge && isCurrentDaily($0.gameState) }) {
            loadSlot(slot)
            return
        }
        newGame(players: [
            PlayerConfig(id: "p1", name: "You", controller: .human, botDifficulty: .easy),
            PlayerConfig(id: "p2", name: "Daily Rival", controller: .bot, botDifficulty: .easy),
        ], seed: challenge.seed, mode: .daily_challenge)
    }

    func resumeActive() {
        guard let saved = store.loadActiveGame() else { return }
        openSaved(saved.gameState, mode: saved.matchMode ?? .hot_seat, clearsActive: true)
    }

    func loadSlot(_ slot: SavedSlot) {
        if Engine.isGameOver(slot.gameState).done {
            openSaved(slot.gameState, mode: slot.matchMode ?? .hot_seat, clearsActive: false)
        } else {
            switchTo(slot.gameState, mode: slot.matchMode ?? .hot_seat, options: slot.options ?? store.matchOptions(for: slot.gameState),
                     log: slot.log ?? store.activeReplay(for: slot.gameState), exchanging: slot.parked == true ? slot : nil)
        }
    }

    private func openSaved(_ game: GameState, mode: MatchMode, clearsActive: Bool) {
        if Engine.isGameOver(game).done {
            viewedSummary = ViewedSummary(game: game, summary: PostGame.summary(game, lifetime: store.lifetimeStats()))
            if clearsActive { store.clearActiveGame() }
            reloadStoredData()
            return
        }
        open(game, mode: mode, options: store.matchOptions(for: game), log: store.activeReplay(for: game))
    }

    func rematch() {
        guard let match = localMatch, let game = match.game else { return }
        let players = game.players.map {
            PlayerConfig(id: $0.id, name: $0.name, controller: $0.controller ?? .human, botDifficulty: $0.botDifficulty ?? .easy)
        }
        let ruleset = game.variant == .classic ? game.ruleset : nil
        let options = MatchOptions(speed: match.options.speed, speedSeconds: match.options.speedSeconds, series: match.options.series?.next)
        newGame(players: players, variant: game.resolvedVariant, ruleset: ruleset, mode: match.mode == .daily_challenge ? .practice : match.mode, options: options)
    }

    /// Saves the game in progress before a new build replaces the app, so it can reopen there.
    func prepareForInstall() {
        localMatch?.saveNow()
        if localMatch != nil { UserDefaults.standard.set(true, forKey: "report.resumeAfterInstall") }
    }

    /// Where the player is, for problem reports.
    var currentScreenName: String {
        if localMatch != nil { return "local game (\(localMatch?.mode.rawValue ?? ""))" }
        if onlineMatch != nil { return "online game" }
        if nearbyHost != nil || nearbyGuest != nil { return "nearby game" }
        if replayToWatch != nil { return "replay" }
        if viewedSummary != nil { return "results" }
        return path.last.map { "\($0)" } ?? "home"
    }

    func closeLocalMatch() {
        localMatch?.saveNow()
        localMatch?.stop()
        localMatch = nil
        undoSwitch = nil
        firstGameTips = false
        reloadStoredData()
    }

    // MARK: Save slots

    func slotName(for game: GameState) -> String {
        let names = game.players.map(\.name)
        let prefix = names.count > 1 ? "\(names[0]) vs \(names.dropFirst().joined(separator: ", "))" : names.first ?? "Saved Game"
        let trimmed = prefix.count > 54 ? "\(prefix.prefix(54))..." : prefix
        return "\(trimmed) - Turn \(game.turnCount)"
    }

    /// Saves the running game to a new slot. Returns false when all five are full.
    func saveToNewSlot() -> Bool {
        guard let match = localMatch, let game = match.game else { return false }
        do {
            savedSlots = try store.upsertSlot(name: slotName(for: game), state: game, mode: match.mode, log: match.log, options: match.options)
            return true
        } catch {
            return false
        }
    }

    func overwriteSlot(_ slot: SavedSlot) {
        guard let match = localMatch, let game = match.game else { return }
        savedSlots = (try? store.upsertSlot(id: slot.id, name: slot.name, state: game, mode: match.mode, log: match.log, options: match.options)) ?? savedSlots
        forgetSwitch(slot)
    }

    /// Once the player changes the slot themselves, Undo no longer applies to it.
    private func forgetSwitch(_ slot: SavedSlot) {
        if undoSwitch?.id == slot.id { undoSwitch = nil }
    }

    func renameSlot(_ slot: SavedSlot, name: String) {
        savedSlots = store.renameSlot(id: slot.id, name: name)
        forgetSwitch(slot)
    }

    /// Deletes a slot and returns where it was, so Undo can put it back there.
    @discardableResult
    func deleteSlot(_ slot: SavedSlot) -> Int {
        let index = savedSlots.firstIndex { $0.id == slot.id } ?? 0
        savedSlots = store.deleteSlot(id: slot.id)
        forgetSwitch(slot)
        return index
    }

    /// Puts a deleted slot back unchanged. False when all slots have filled up since.
    func restoreSlot(_ slot: SavedSlot, at index: Int) -> Bool {
        guard let slots = store.restoreSlot(slot, at: index) else { return false }
        savedSlots = slots
        return true
    }

    /// Deletes the autosaved game in progress, so Continue Playing goes away. Returns it for Undo.
    func deleteActiveGame() -> ActiveGame? {
        let deleted = store.loadActiveGame()
        store.clearActiveGame()
        activeGame = nil
        return deleted
    }

    func restoreActiveGame(_ game: ActiveGame) {
        store.restoreActiveGame(game)
        activeGame = game
    }

    func clearStats() {
        store.clearStats()
        reloadStoredData()
    }

    // MARK: Online

    private func attach(_ session: RoomSession, remember: Bool = true) async {
        // A spectator holds no seat, so there's nothing to come back to.
        if remember {
            SessionVault.save(session)
            storedRoom = session
            dismissFirstGame()
        }
        let connection = RoomConnection(client: client, session: session)
        connection.onSessionChange = { [weak self, weak connection] updated in
            guard remember, let self, let connection, self.onlineMatch?.connection === connection else { return }
            SessionVault.save(updated)
            self.storedRoom = updated
        }
        let match = OnlineMatch(
            connection: connection,
            store: store,
            preferences: { [weak self] in self?.preferences ?? Preferences() },
            onFeedback: { [weak self] tone in self?.feedback(tone) }
        )
        roomActionError = nil
        onlineMatch = match
        await connection.connect()
        guard onlineMatch === match else { return }
        if connection.endedReason != nil {
            onlineError = connection.endedReason
            onlineMatch = nil
            if remember { forgetStoredRoom() }
        } else if connection.view == nil {
            onlineError = connection.lastError?.errorDescription ?? OnlineError.networkUnavailable.errorDescription
            connection.stop()
            onlineMatch = nil
        }
    }

    private func onlineName() -> String {
        let trimmed = preferences.onlineName.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? "Player" : String(trimmed.prefix(28))
    }

    func hostRoom() async {
        onlineBusy = true
        onlineError = nil
        defer { onlineBusy = false }
        do {
            await attach(try await client.createRoom(playerName: onlineName()))
            // New live rooms start with bots on. The server's default stays off for older clients.
            await onlineMatch?.connection.run { client, session, revision in
                try await client.setOptions(session, botFill: true, expectedRevision: revision)
            }
        } catch {
            onlineError = error.localizedDescription
        }
    }

    /// A room that lasts for days. Players take their turns when they like.
    func hostTurnRoom() async {
        onlineBusy = true
        onlineError = nil
        defer { onlineBusy = false }
        do {
            await attach(try await client.createTurnRoom(playerName: onlineName()))
        } catch {
            onlineError = error.localizedDescription
        }
    }

    /// Takes a place at the table with every hand hidden.
    func watchRoom(code rawCode: String) async {
        let code = rawCode.uppercased().filter { $0.isLetter || $0.isNumber }
        guard !code.isEmpty else { return }
        onlineBusy = true
        onlineError = nil
        defer { onlineBusy = false }
        do {
            await attach(try await client.watchRoom(code: String(code.prefix(8)), playerName: onlineName()), remember: false)
        } catch {
            onlineError = error.localizedDescription
        }
    }

    func joinRoom(code rawCode: String) async {
        let code = rawCode.uppercased().filter { $0.isLetter || $0.isNumber }
        guard !code.isEmpty, !onlineBusy, onlineMatch == nil else { return }
        // Typing a code again is still a return, even with a different name.
        // Never allocate a second seat on a failed or unconfirmed reconnect.
        if storedRoom?.roomCode == code {
            await resumeStoredRoom(applyEditedName: true)
            return
        }
        onlineBusy = true
        onlineError = nil
        defer { onlineBusy = false }
        do {
            await attach(try await client.joinRoom(code: String(code.prefix(8)), playerName: onlineName()))
        } catch {
            onlineError = error.localizedDescription
        }
    }

    func resumeStoredRoom(applyEditedName: Bool = false) async {
        guard let storedRoom, !onlineBusy, onlineMatch == nil else { return }
        let name = onlineName()
        onlineBusy = true
        onlineError = nil
        defer { onlineBusy = false }
        await attach(storedRoom)
        guard let match = onlineMatch, let view = match.view, !view.hasEnded,
              view.status != "active", let confirmed = view.yourSeat?.name else { return }
        // A different server name wins over an old draft after a lost response.
        if applyEditedName, name != storedRoom.playerName, confirmed == storedRoom.playerName {
            await saveLobbyName(name, in: match)
        } else if name == storedRoom.playerName && name != confirmed {
            preferences.onlineName = confirmed
        }
    }

    var roomActionError: String?

    func editLobbyName(_ name: String, in match: OnlineMatch) async {
        guard !onlineBusy, onlineMatch === match else { return }
        onlineBusy = true
        defer { onlineBusy = false }
        await saveLobbyName(name, in: match)
    }

    private func saveLobbyName(_ name: String, in match: OnlineMatch) async {
        let saved = await match.connection.renameSelf(name)
        guard onlineMatch === match else { return }
        if let confirmed = match.view?.yourSeat?.name { preferences.onlineName = confirmed }
        if !saved {
            roomActionError = "Couldn’t confirm the name change. Check your seat and try Edit name again."
        }
    }

    @ObservationIgnored private var wakingServer = false

    /// The free room server sleeps when idle and can take most of a minute to wake. Pinging it
    /// as the Online screen opens starts that while the player is still choosing what to do.
    /// One request to the room server, never to turn-room storage.
    func wakeOnlineServer() {
        guard !wakingServer else { return }
        wakingServer = true
        Task {
            _ = await client.health()
            wakingServer = false
        }
    }

    /// Exit Match: step away but keep the seat for the grace period.
    func exitRoom() async {
        if let match = onlineMatch, let view = match.view, !view.isSpectator, !view.hasEnded {
            var saved = match.connection.session
            if RoomClient.isTurnRoom(view.roomCode) {
                saved.reconnectDeadlineMs = view.reconnectDeadlineMs
            } else {
                // The active view's reconnect window is the live grace duration;
                // started bot-fill rooms instead retain the seat at the server for seven days.
                let seconds = view.started && view.options?.botFill == true
                    ? 7 * 24 * 60 * 60.0
                    : max(0, (view.reconnectDeadlineMs - view.serverTime) / 1000)
                saved.homeReturnUntil = .now.addingTimeInterval(seconds)
            }
            SessionVault.save(saved)
            storedRoom = saved
        }
        onlineMatch?.connection.stop()
        onlineMatch = nil
        reloadStoredData()
    }

    func roomToReturnTo(at now: Date) -> RoomSession? {
        guard let storedRoom, !storedRoom.playerId.hasPrefix("s") else { return nil }
        let deadline = RoomClient.isTurnRoom(storedRoom.roomCode)
            ? Date(timeIntervalSince1970: storedRoom.reconnectDeadlineMs / 1000)
            : storedRoom.homeReturnUntil
        return deadline.map { $0 > now } == true ? storedRoom : nil
    }

    /// Forget Room: give the seat up for good.
    func forgetRoom() async {
        guard let match = onlineMatch, !onlineBusy else { return }
        onlineBusy = true
        defer { onlineBusy = false }
        let left = await match.connection.leave(abandon: true)
        guard onlineMatch === match else { return }
        guard left else {
            roomActionError = "Couldn’t confirm you left. Your seat is saved. Try Forget Room again."
            return
        }
        onlineMatch = nil
        if !match.isSpectating { forgetStoredRoom() }
        reloadStoredData()
    }

    func releaseStoredRoom() async {
        guard let storedRoom, !onlineBusy, onlineMatch == nil else { return }
        onlineBusy = true
        onlineError = nil
        defer { onlineBusy = false }
        let connection = RoomConnection(client: client, session: storedRoom)
        guard await connection.leave(abandon: true) else {
            onlineError = "Couldn’t confirm you left. Your seat is saved. Try again."
            return
        }
        if self.storedRoom == storedRoom { forgetStoredRoom() }
    }

    private func forgetStoredRoom() {
        SessionVault.clear()
        storedRoom = nil
    }

    func handleSeatLost() {
        onlineError = onlineMatch?.connection.endedReason
        onlineMatch?.connection.stop()
        onlineMatch = nil
        forgetStoredRoom()
    }

    func scenePhaseChanged(_ phase: ScenePhase) {
        DevLog.add("scene \(phase)")
        switch phase {
        case .active:
            if let match = onlineMatch { Task { await match.connection.becameActive() } }
            nearbyHost?.start()
            if nearbyGuest != nil {
                nearbyBrowser?.start()
            } else if path.last == .nearby {
                nearbyBrowser?.browse()
            }
            dailyChallenge = store.dailyChallenge()
        case .background:
            onlineMatch?.prepareForReturn()
            onlineMatch?.connection.enteredBackground()
            localMatch?.saveNow()
            // The phone stops listening in the background anyway. The others wait, and rejoin when it's back.
            nearbyHost?.suspend()
            nearbyBrowser?.stop()
        default:
            break
        }
    }

    // MARK: Nearby

    private func nearbyName() -> String {
        let trimmed = preferences.onlineName.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? "Player" : String(trimmed.prefix(Nearby.maxNameLength))
    }

    /// The Nearby screen is showing: list the tables close by.
    func openNearbyScreen() {
        if nearbyBrowser == nil {
            let browser = NearbyGuest(transport: MultipeerGuestTransport(displayName: nearbyName()), name: nearbyName(), session: NearbyVault.loadGuestSession())
            browser.onSessionChange = { NearbyVault.saveGuestSession($0) }
            nearbyBrowser = browser
        }
        nearbyBrowser?.name = nearbyName()
        guard nearbyHost == nil else { return }
        if nearbyGuest == nil { nearbyBrowser?.browse() }
    }

    func closeNearbyScreen() {
        if nearbyGuest == nil { nearbyBrowser?.stop() }
    }

    /// Hosts a new table, or continues the saved one.
    func hostNearby(continuing: Bool) {
        nearbyBrowser?.stop()
        let table = continuing ? savedNearbyTable ?? NearbyTable(hostName: nearbyName()) : NearbyTable(hostName: nearbyName())
        NearbyVault.saveTable(table)
        savedNearbyTable = table
        let match = NearbyHostMatch(
            table: table,
            store: store,
            preferences: { [weak self] in self?.preferences ?? Preferences() },
            onFeedback: { [weak self] tone in self?.feedback(tone) }
        )
        if let delay = launch.botDelay { match.host.botDelay = delay }
        nearbyHost = match
        match.start()
    }

    /// Leaves the table screen. The others wait, and the table can be continued from the Nearby screen.
    func exitNearbyHost() {
        guard let match = nearbyHost else { return }
        match.suspend()
        savedNearbyTable = match.host.table
        nearbyHost = nil
        reloadStoredData()
        if path.last == .nearby { openNearbyScreen() }
    }

    /// Ends the table for everyone.
    func closeNearbyTable() {
        nearbyHost?.host.close()
        nearbyHost = nil
        discardNearbyTable()
        reloadStoredData()
        if path.last == .nearby { openNearbyScreen() }
    }

    func discardNearbyTable() {
        NearbyVault.clearTable()
        savedNearbyTable = nil
    }

    func joinNearby(_ table: NearbyTableAd) {
        guard let browser = nearbyBrowser else { return }
        browser.name = nearbyName()
        nearbyGuest = NearbyGuestMatch(
            guest: browser,
            store: store,
            preferences: { [weak self] in self?.preferences ?? Preferences() },
            onFeedback: { [weak self] tone in self?.feedback(tone) }
        )
        browser.join(table)
    }

    /// Leaves the table screen but keeps the seat, to rejoin from the Nearby screen.
    func exitNearbyGuest() {
        nearbyBrowser?.stepAway()
        nearbyGuest = nil
        reloadStoredData()
    }

    /// Gives the seat up for good. A bot plays it from here.
    func leaveNearbyTable() {
        nearbyBrowser?.leave()
        nearbyGuest = nil
        reloadStoredData()
    }

    #if DEBUG
    /// Device tests: `-autoplayNearby host` hosts a table and starts once someone joins,
    /// `-autoplayNearby join` joins the first table found. Each phone plays its own seat.
    private func startNearbyAutoplay(_ role: String) {
        preferences.onlineName = role == "host" ? "Auto Host" : "Auto Guest"
        NearbyVault.saveGuestSession(nil)
        if role == "host" {
            discardNearbyTable()
            hostNearby(continuing: false)
            NearbyAutoplay.watchHost(self)
        } else {
            openNearbyScreen()
            NearbyAutoplay.watchGuest(self)
        }
    }
    #endif

    // MARK: Links

    /// Accepts room invites and rematch links for the saved seat.
    func open(url: URL) {
        if url.scheme == "monopolydeal", url.host() == "rematch" {
            let rawTimestamp = URLComponents(url: url, resolvingAgainstBaseURL: false)?
                .queryItems?.first(where: { $0.name == "match" })?.value
            let timestamp = rawTimestamp.flatMap { Double($0) }
            if path.last != .online { path.append(.online) }
            guard let timestamp, timestamp.isFinite, timestamp > 0, let code = storedRoom?.roomCode,
                  SessionVault.matchesReplay(timestamp, in: code) else {
                onlineError = "Return to the table from a device with your original seat."
                return
            }
            guard onlineMatch == nil || onlineMatch?.connection.session.roomCode == code else {
                onlineError = "Exit your current room before returning to this table."
                return
            }
            replayRematchMatch = timestamp
            if onlineMatch == nil, !onlineBusy { Task { await resumeStoredRoom() } }
            return
        }
        guard let code = RoomInvite.roomCode(from: url) else { return }
        pendingJoinCode = code
        if path.last != .online { path.append(.online) }
    }
}

/// Launch arguments for tests and local development. UserDefaults reads `-name value`
/// arguments automatically, so nothing here affects a normal launch.
struct LaunchOptions {
    private let defaults = UserDefaults.standard

    #if DEBUG && targetEnvironment(simulator)
    var circuitMenuPreview: Bool {
        defaults.bool(forKey: "circuitMenus")
            && defaults.string(forKey: "storeDirectory")?.hasPrefix("uitest-") == true
            && ["127.0.0.1", "localhost"].contains(serverURL?.host ?? "")
    }
    #endif
    /// UI tests start from empty throwaway folders. Only those that ask for the offer see it.
    var suppressesFirstGameOffer: Bool {
        defaults.string(forKey: "storeDirectory")?.hasPrefix("uitest-") == true && !defaults.bool(forKey: "firstGameOffer")
    }
    /// The keychain's room outlives a throwaway folder, so the offer's own tests leave it out.
    var ignoresStoredRoom: Bool {
        defaults.string(forKey: "storeDirectory")?.hasPrefix("uitest-") == true && defaults.bool(forKey: "firstGameOffer")
    }
    var serverURL: URL? { defaults.string(forKey: "serverURL").flatMap(URL.init(string:)) }
    var seed: Int? { defaults.object(forKey: "seed") == nil ? nil : defaults.integer(forKey: "seed") }
    var storeDirectory: URL? {
        defaults.string(forKey: "storeDirectory").map { FileManager.default.temporaryDirectory.appendingPathComponent($0, isDirectory: true) }
    }
    var botDelay: Duration? {
        defaults.object(forKey: "botDelayMs") == nil ? nil : .milliseconds(defaults.integer(forKey: "botDelayMs"))
    }
    var speedTurnSeconds: Double? {
        defaults.object(forKey: "speedTurnSeconds") == nil ? nil : defaults.double(forKey: "speedTurnSeconds")
    }
    var ruleset: Ruleset? {
        defaults.object(forKey: "winSets") == nil ? nil : Ruleset(winCompleteSets: defaults.integer(forKey: "winSets"))
    }
    var resumeOnLaunch: Bool { defaults.bool(forKey: "resumeOnLaunch") }
    var autoplayGames: Int { defaults.integer(forKey: "autoplayGames") }
    var autoplayVariant: GameVariant { defaults.string(forKey: "autoplayVariant") == "no_mercy" ? .no_mercy : .classic }
    var autoplayPlayers: Int { max(2, min(5, defaults.integer(forKey: "autoplayPlayers"))) }
    var route: AppRoute? {
        switch defaults.string(forKey: "route") {
        case "setup": .setup
        case "saved": .saved
        case "stats": .stats
        case "settings": .settings
        case "online": .online
        case "nearby": .nearby
        default: nil
        }
    }
}
