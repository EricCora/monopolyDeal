@testable import DealOnline
import Foundation
import XCTest

/// Turn-by-turn rooms run on Vercel Blob's free quota, so a request that changes nothing
/// shouldn't be sent. And a room lost mid-match shouldn't read as a mistyped code.
@MainActor
final class RoomConnectionCostTests: XCTestCase {
    private static let roomEnded = "This room is no longer available. Create or join a new room to continue."

    override func setUp() {
        super.setUp()
        RecordingServer.reset()
    }

    private func connection(code: String) -> RoomConnection {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [RecordingServer.self]
        let client = RoomClient(baseURL: URL(string: "https://rooms.test")!, configuration: configuration)
        let session = RoomSession(roomCode: code, seatId: "a", resumeToken: "t", playerId: "a", sessionToken: "t", playerName: "Ann", reconnectDeadlineMs: 0)
        return RoomConnection(client: client, session: session)
    }

    private static func view(code: String) throws -> Data {
        let view: [String: Any] = [
            "roomCode": code, "status": "active", "started": true, "presetId": "standard",
            "hostPlayerId": "a", "yourPlayerId": "a", "players": [], "legalActions": [],
            "paused": false, "revision": 4, "turnSnapshotCount": 0, "checkpointSlots": [], "canStart": false,
            "canRematch": false, "reconnectDeadlineMs": 0, "serverTime": 1_000, "activityFeed": [],
            "chatMessages": [], "typingPlayerIds": [], "lastEventId": 2,
        ]
        return try JSONSerialization.data(withJSONObject: view)
    }

    func testUnconfirmedLeaveCanBeRetriedWithTheSameSeat() async {
        let room = connection(code: "ABCDE")
        RecordingServer.replies["leave"] = (503, Data("{}".utf8))
        let first = await room.leave(abandon: true)
        XCTAssertFalse(first)
        XCTAssertNil(room.endedReason)
        RecordingServer.replies["leave"] = (200, Data("{}".utf8))
        let second = await room.leave(abandon: true)
        XCTAssertTrue(second)
        XCTAssertEqual(RecordingServer.paths, ["leave", "leave"])
    }

    func testTypingInATurnRoomSendsNothing() async throws {
        RecordingServer.replies["typing"] = (200, Data("{}".utf8))
        RecordingServer.replies["state"] = (200, try Self.view(code: "ABCDEF"))
        await connection(code: "ABCDEF").setTyping(true)
        XCTAssertEqual(RecordingServer.paths, [])
    }

    func testTypingInALiveRoomStillSends() async throws {
        RecordingServer.replies["typing"] = (200, Data("{}".utf8))
        RecordingServer.replies["state"] = (200, try Self.view(code: "ABCDE"))
        await connection(code: "ABCDE").setTyping(true)
        XCTAssertTrue(RecordingServer.paths.contains("typing"))
    }

    func testARoomLostFromUnderASeatSaysTheRoomEnded() async throws {
        RecordingServer.replies["reconnect"] = (200, try JSONSerialization.data(withJSONObject: ["roomCode": "ABCDE", "seatId": "a", "status": "ok"]))
        RecordingServer.replies["state"] = (404, try JSONSerialization.data(withJSONObject: ["error": "room_not_found"]))
        let room = connection(code: "ABCDE")
        await room.connect()
        room.stop()
        XCTAssertEqual(room.endedReason, Self.roomEnded)
    }

    func testAClosedRoomOnReconnectSaysTheRoomEnded() async throws {
        RecordingServer.replies["reconnect"] = (200, try JSONSerialization.data(withJSONObject: ["roomCode": "ABCDE", "seatId": "a", "status": "room_closed"]))
        let room = connection(code: "ABCDE")
        await room.connect()
        room.stop()
        XCTAssertEqual(room.endedReason, Self.roomEnded)
    }

    func testReturningToTheAppWithoutLeavingItSendsNothing() async throws {
        RecordingServer.replies["reconnect"] = (200, try JSONSerialization.data(withJSONObject: ["roomCode": "ABCDEF", "seatId": "a", "status": "ok"]))
        RecordingServer.replies["state"] = (200, try Self.view(code: "ABCDEF"))
        let room = connection(code: "ABCDEF")
        await room.becameActive()
        room.stop()
        XCTAssertEqual(RecordingServer.paths, [])
    }

    func testReturningFromTheBackgroundReconnects() async throws {
        RecordingServer.replies["reconnect"] = (200, try JSONSerialization.data(withJSONObject: ["roomCode": "ABCDEF", "seatId": "a", "status": "ok"]))
        RecordingServer.replies["state"] = (200, try Self.view(code: "ABCDEF"))
        let room = connection(code: "ABCDEF")
        room.enteredBackground()
        await room.becameActive()
        room.stop()
        XCTAssertTrue(RecordingServer.paths.contains("reconnect"))

        // Only once: a second return without another trip to the background sends nothing.
        RecordingServer.reset()
        RecordingServer.replies["state"] = (200, try Self.view(code: "ABCDEF"))
        await room.becameActive()
        room.stop()
        XCTAssertEqual(RecordingServer.paths, [])
    }
}

/// Answers each route with a canned reply and records which routes were asked for.
private final class RecordingServer: URLProtocol {
    nonisolated(unsafe) static var replies: [String: (Int, Data)] = [:]
    nonisolated(unsafe) static var paths: [String] = []
    private static let lock = NSLock()

    static func reset() {
        lock.lock()
        defer { lock.unlock() }
        replies = [:]
        paths = []
    }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        let path = request.url?.lastPathComponent ?? ""
        Self.lock.lock()
        Self.paths.append(path)
        let (status, body) = Self.replies[path] ?? (404, Data("{\"error\":\"not_found\"}".utf8))
        Self.lock.unlock()
        let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: nil)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: body)
        client?.urlProtocolDidFinishLoading(self)
    }
}
