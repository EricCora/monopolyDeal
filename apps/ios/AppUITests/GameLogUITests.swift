import XCTest

/// The game log has a Done button, so it can be closed without knowing to swipe it away.
final class GameLogUITests: XCTestCase {
    func testLandscapeGameLogHasADoneButton() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-seed", "11", "-botDelayMs", "60", "-landscapeTable", "YES",
                               "-storeDirectory", "uitest-\(UUID().uuidString)"]
        app.launch()
        let practice = app.buttons["home.practice"]
        XCTAssertTrue(practice.waitForExistence(timeout: 20))
        practice.tap()
        let easy = app.buttons["Classic, Easy"].firstMatch
        XCTAssertTrue(easy.waitForExistence(timeout: 5))
        easy.tap()
        XCTAssertTrue(app.buttons["action.draw"].waitForExistence(timeout: 10))
        waitForPhoneTableToTurn(app)
        app.buttons["table.menu"].tap()
        app.buttons["Game Log"].firstMatch.tap()
        let done = app.buttons["log.done"]
        XCTAssertTrue(done.waitForExistence(timeout: 5))
        XCTAssertGreaterThanOrEqual(done.frame.height, 44)
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = "game-log-done"
        shot.lifetime = .keepAlways
        add(shot)
        done.tap()
        XCTAssertTrue(done.waitForNonExistence(timeout: 5))
        XCTAssertTrue(app.buttons["action.draw"].isHittable)
    }

    func testTheReplaysGameLogClosesWithDone() {
        continueAfterFailure = false
        let app = XCUIApplication()
        // The bot draws and plays both Dark Blue properties on its first turn.
        app.launchArguments = ["-seed", "116", "-winSets", "1", "-botDelayMs", "60",
                               "-storeDirectory", "uitest-\(UUID().uuidString)"]
        app.launch()
        let practice = app.buttons["home.practice"]
        XCTAssertTrue(practice.waitForExistence(timeout: 20))
        practice.tap()
        let easy = app.buttons["Classic, Easy"].firstMatch
        XCTAssertTrue(easy.waitForExistence(timeout: 5))
        easy.tap()
        XCTAssertTrue(app.buttons["action.draw"].waitForExistence(timeout: 10))
        waitForPhoneTableToTurn(app)
        app.buttons["action.draw"].tap()
        app.buttons["action.pass"].tap()
        let watch = app.buttons["postgame.replay"]
        XCTAssertTrue(watch.waitForExistence(timeout: 15))
        for _ in 0..<3 where !watch.isHittable { app.swipeUp() }
        watch.tap()
        let log = app.buttons["replay.log"]
        XCTAssertTrue(log.waitForExistence(timeout: 10))
        log.tap()
        let done = app.buttons["log.done"]
        XCTAssertTrue(done.waitForExistence(timeout: 5))
        XCTAssertGreaterThanOrEqual(done.frame.height, 44)
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = "replay-log-done"
        shot.lifetime = .keepAlways
        add(shot)
        done.tap()
        XCTAssertTrue(done.waitForNonExistence(timeout: 5))
        XCTAssertTrue(log.isHittable)
    }
}
