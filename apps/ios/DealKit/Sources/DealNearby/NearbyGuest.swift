import DealEngine
import Foundation
import Observation

/// What a joining phone keeps, so it can take its seat back after a drop or a relaunch.
public struct NearbyGuestSession: Codable, Hashable, Sendable {
    public var tableId: String
    public var hostName: String
    public var seatToken: String

    public init(tableId: String, hostName: String, seatToken: String = UUID().uuidString) {
        self.tableId = tableId
        self.hostName = hostName
        self.seatToken = seatToken
    }
}

/// A seat at someone else's nearby table. Lists the tables close by, joins one, and
/// rejoins by itself whenever the host shows up again after a drop.
@MainActor
@Observable
public final class NearbyGuest {
    public private(set) var tables: [NearbyTableAd] = []
    public private(set) var view: NearbyView?
    public private(set) var link: NearbyLinkState = .idle
    public private(set) var session: NearbyGuestSession?
    /// Set when the host turned this phone away. The seat is gone.
    public private(set) var refusal: NearbyRefusal?
    /// Why the last move was refused.
    public var lastRejection: String?
    public var onSessionChange: ((NearbyGuestSession?) -> Void)?
    /// How far the host's clock is ahead of this phone's, in milliseconds.
    public private(set) var hostClockOffsetMs: Double = 0

    /// The name this phone sits down with. It can change until the game starts.
    public var name: String
    private let transport: NearbyGuestTransport
    private var acceptNextView = true
    /// Looking for tables. Off in the background, so a drop then doesn't start a reconnect.
    private var active = false
    private var retryTask: Task<Void, Never>?
    private var deckWaiter: CheckedContinuation<[String]?, Never>?

    public static let retryInterval: Duration = .seconds(3)

    public init(transport: NearbyGuestTransport, name: String, session: NearbyGuestSession? = nil) {
        self.transport = transport
        self.name = name
        self.session = session
        transport.onTablesChange = { [weak self] tables in self?.tablesChanged(tables) }
        transport.onLinkChange = { [weak self] state in self?.linkChanged(state) }
        transport.onReceive = { [weak self] data in self?.receive(data) }
    }

    public var isSeated: Bool { session != nil && refusal == nil }

    /// The table this phone's seat is at, if it's in range right now.
    private var ourTable: NearbyTableAd? { session.flatMap { session in tables.first { $0.tableId == session.tableId } } }

    // MARK: Lifecycle

    /// Looks for tables, and rejoins this phone's own as soon as it's found. Safe to call again after a drop.
    public func start() {
        active = true
        transport.startBrowsing()
        if let ourTable, link != .connected { connect(ourTable) }
    }

    /// Lists the tables close by without rejoining one, for the screen that picks a table.
    public func browse() {
        transport.startBrowsing()
    }

    /// Drops the link to the host but keeps listing tables. The seat waits until `join` or `start`.
    public func stepAway() {
        active = false
        retryTask?.cancel()
        retryTask = nil
        transport.stop()
        finishActionWait()
        link = .disconnected
        transport.startBrowsing()
    }

    /// Stops listening, as when the app goes to the background.
    public func stop() {
        active = false
        retryTask?.cancel()
        retryTask = nil
        transport.stop()
        tables = []
        finishActionWait()
        link = .disconnected
    }

    public func join(_ table: NearbyTableAd) {
        refusal = nil
        active = true
        if session?.tableId != table.tableId {
            session = NearbyGuestSession(tableId: table.tableId, hostName: table.hostName)
            onSessionChange?(session)
            view = nil
        }
        connect(table)
    }

    /// Gives the seat up for good. During a game a bot takes it over.
    public func leave() {
        send(.leave)
        forgetSeat()
        // Closing the link at once could drop the message, so the link closes a moment later.
        retryTask?.cancel()
        retryTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(600))
            self?.stepAway()
        }
    }

    private func forgetSeat() {
        finishActionWait()
        session = nil
        onSessionChange?(nil)
        view = nil
    }

    private func connect(_ table: NearbyTableAd) {
        guard link != .connecting else { return }
        finishActionWait()
        link = .connecting
        acceptNextView = true
        transport.connect(to: table)
    }

    // MARK: Moves

    var actionReplyTimeout: Duration = .seconds(4)
    private var actionWait: Task<Void, Never>?
    public var actionInFlight: Bool { actionWait != nil }

    private func finishActionWait() {
        actionWait?.cancel()
        actionWait = nil
    }

    public func perform(_ action: Action) {
        guard let view, link == .connected, !actionInFlight,
              let data = try? NearbyCoding.encode(NearbyGuestMessage.perform(action, revision: view.revision)) else { return }
        // Install before sending, since a loopback reply can be synchronous.
        // Each wait owns its cancellation flag. No suspension between checking
        // it and clearing the handle on the main actor, even on a late wake.
        actionWait = Task { [weak self, delay = actionReplyTimeout] in
            try? await Task.sleep(for: delay)
            guard !Task.isCancelled else { return }
            self?.actionWait = nil // Never resend. The next tap still carries the displayed revision.
        }
        transport.send(data)
    }

    public func undo() {
        guard let view else { return }
        send(.undo(revision: view.revision))
    }

    public func resetTurn() {
        guard let view else { return }
        send(.resetTurn(revision: view.revision))
    }

    /// God mode: the deck, next card first, on this seat's turn. Nil if the host won't show it.
    public func peekDeck() async -> [String]? {
        guard let view, link == .connected else { return nil }
        finishDeckWait(nil)
        return await withCheckedContinuation { continuation in
            deckWaiter = continuation
            send(.peekDeck(revision: view.revision))
            Task { [weak self] in
                try? await Task.sleep(for: .seconds(4))
                self?.finishDeckWait(nil)
            }
        }
    }

    private func finishDeckWait(_ pile: [String]?) {
        let waiter = deckWaiter
        deckWaiter = nil
        waiter?.resume(returning: pile)
    }

    private func send(_ message: NearbyGuestMessage) {
        guard link == .connected, let data = try? NearbyCoding.encode(message) else { return }
        transport.send(data)
    }

    // MARK: Transport

    private func tablesChanged(_ next: [NearbyTableAd]) {
        tables = next
        if active, let ourTable, link == .disconnected || link == .idle { connect(ourTable) }
    }

    private func linkChanged(_ state: NearbyLinkState) {
        if state != .connected { finishActionWait() }
        link = state
        switch state {
        case .connected:
            retryTask?.cancel()
            retryTask = nil
            if let session {
                send(.join(NearbyJoinRequest(name: name, seatToken: session.seatToken)))
            }
        case .disconnected:
            guard isSeated, active else { return }
            // The host may still be listed, for example when only the link dropped. Try again shortly.
            retryTask?.cancel()
            retryTask = Task { [weak self] in
                try? await Task.sleep(for: NearbyGuest.retryInterval)
                guard let self, !Task.isCancelled, self.link == .disconnected, let table = self.ourTable else { return }
                self.connect(table)
            }
        case .idle, .connecting:
            break
        }
    }

    private func receive(_ data: Data) {
        guard let message = try? NearbyCoding.decode(NearbyHostMessage.self, data) else { return }
        switch message {
        case .seated:
            acceptNextView = true
        case .refused(let reason):
            refusal = reason
            forgetSeat()
            stepAway()
        case .view(let next):
            // Messages from one host arrive in order, but a host restored from its save
            // can be a revision behind what this phone last saw, so a rejoin takes what it's given.
            if acceptNextView || next.revision >= (view?.revision ?? 0) || next.tableId != view?.tableId {
                if acceptNextView || next.revision != view?.revision { finishActionWait() }
                acceptNextView = false
                view = next
                hostClockOffsetMs = next.hostTime - Date().timeIntervalSince1970 * 1000
            }
        case .rejected(let message):
            finishActionWait()
            lastRejection = message
        case .deck(let pile, _):
            finishDeckWait(pile.isEmpty ? nil : pile)
        }
    }
}
