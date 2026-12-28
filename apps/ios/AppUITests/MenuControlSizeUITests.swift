import XCTest

/// Menu controls are at least 44 by 44 points.
final class MenuControlSizeUITests: XCTestCase {
    private var app: XCUIApplication!

    private func launch(_ arguments: [String]) {
        app = XCUIApplication()
        app.launchArguments = ["-storeDirectory", "uitest-\(UUID().uuidString)", "-botDelayMs", "60"] + arguments
        app.launch()
    }

    private func assertTarget(_ element: XCUIElement, _ name: String, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(element.waitForExistence(timeout: 10), "\(name) is missing", file: file, line: line)
        // Half a point of slack: frames come back rounded to the screen's pixels.
        XCTAssertGreaterThanOrEqual(element.frame.width, 43.5, "\(name) width", file: file, line: line)
        XCTAssertGreaterThanOrEqual(element.frame.height, 43.5, "\(name) height", file: file, line: line)
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    private func startEasyPractice() {
        let practice = app.buttons["home.practice"]
        XCTAssertTrue(practice.waitForExistence(timeout: 20))
        practice.tap()
        let easy = app.buttons["Classic, Easy"].firstMatch
        XCTAssertTrue(easy.waitForExistence(timeout: 5))
        easy.tap()
        XCTAssertTrue(app.buttons["action.draw"].waitForExistence(timeout: 10))
        waitForPhoneTableToTurn(app)
    }

    func testTurnOrderControl() {
        launch(["-route", "setup"])
        assertTarget(app.buttons["setup.move.0"], "Turn order")
        shot("setup-turn-order")
    }

    func testReplayControls() {
        continueAfterFailure = true
        // The bot draws and plays both Dark Blue properties on its first turn.
        launch(["-seed", "116", "-winSets", "1"])
        startEasyPractice()
        app.buttons["action.draw"].tap()
        app.buttons["action.pass"].tap()
        let watch = app.buttons["postgame.replay"]
        XCTAssertTrue(watch.waitForExistence(timeout: 15))
        for _ in 0..<3 where !watch.isHittable { app.swipeUp() }
        watch.tap()
        XCTAssertTrue(app.buttons["replay.play"].waitForExistence(timeout: 10))
        for name in ["Close replay", "Previous move", "Next move", "Game log"] {
            assertTarget(app.buttons[name].firstMatch, name)
        }
        assertTarget(app.buttons["replay.play"], "Play")
        assertTarget(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Playback speed'")).firstMatch, "Speed")
        assertTarget(app.buttons["replay.hand"], "Hand picker")
        shot("replay-controls")
    }

    func testCoachHintCloseButton() {
        launch(["-seed", "11"])
        let settings = app.buttons["home.settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 20))
        for _ in 0..<3 where !settings.isHittable { app.swipeUp() }
        settings.tap()
        let coach = app.switches["settings.coach"]
        for _ in 0..<6 where !(coach.exists && coach.isHittable) { app.swipeUp() }
        coach.coordinate(withNormalizedOffset: CGVector(dx: 0.92, dy: 0.5)).tap()
        XCTAssertEqual(coach.value as? String, "1")
        app.navigationBars.buttons["BackButton"].tap()
        for _ in 0..<3 where !app.buttons["home.practice"].isHittable { app.swipeDown() }
        startEasyPractice()
        app.buttons["action.draw"].tap()
        let ask = app.buttons["action.coach"]
        XCTAssertTrue(ask.waitForExistence(timeout: 5))
        ask.tap()
        let close = app.buttons["Close hint"]
        assertTarget(close, "Close hint")
        shot("coach-hint")
        close.tap()
        XCTAssertTrue(close.waitForNonExistence(timeout: 5))
    }
}
