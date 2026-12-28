import DealEngine
import DealStats
import XCTest

final class FirstGameTests: XCTestCase {
    func testTheOfferIsOnlyForABrandNewPlayer() {
        func offer(offered: Bool = false, active: Bool = false, saved: Int = 0, finished: Int = 0) -> Bool {
            FirstGameTip.shouldOffer(offered: offered, activeGame: active, savedGames: saved, finishedGames: finished)
        }
        XCTAssertTrue(offer())
        XCTAssertFalse(offer(offered: true))
        XCTAssertFalse(offer(active: true))
        XCTAssertFalse(offer(saved: 1))
        XCTAssertFalse(offer(finished: 1))
    }

    func testAStoredOnlineRoomCountsAsHavingPlayed() {
        XCTAssertFalse(FirstGameTip.shouldOffer(offered: false, activeGame: false, savedGames: 0, finishedGames: 0, hasRoom: true))
    }

    func testTipsSpeakOnlyToThePlayerAboutTheirOwnMoment() {
        let game = Engine.createGame(GameConfig(players: [
            PlayerConfig(id: "p1", name: "You"), PlayerConfig(id: "p2", name: "Bot", controller: .bot),
        ], seed: 1))
        XCTAssertEqual(FirstGameTip.at(game, viewerId: "p1"), .draw)
        XCTAssertNil(FirstGameTip.at(game, viewerId: "p2"))
    }
    func testTheOfferIsRemembered() {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let store = DealStore(directory: folder)
        XCTAssertFalse(store.firstGameOffered())
        store.markFirstGameOffered()
        XCTAssertTrue(DealStore(directory: folder).firstGameOffered())
    }

    func testAFinishedLessonIsRememberedOnce() {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        let store = DealStore(directory: folder)
        XCTAssertEqual(store.finishedLessons(), [])
        store.markLessonFinished("rent")
        store.markLessonFinished("rent")
        XCTAssertEqual(DealStore(directory: folder).finishedLessons(), ["rent"])
    }
}
