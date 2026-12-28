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
}
