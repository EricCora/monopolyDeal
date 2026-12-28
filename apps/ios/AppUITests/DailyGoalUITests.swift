import XCTest

/// The daily goal says when it's gone, at the table and on Home.
final class DailyGoalUITests: XCTestCase {
    private var app: XCUIApplication!

    private func startDaily(winSets: Int) {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["-storeDirectory", "uitest-\(UUID().uuidString)", "-botDelayMs", "60", "-winSets", "\(winSets)"]
        app.launch()
        let daily = app.buttons.matching(NSPredicate(format: "identifier IN {'home.playDeal', 'home.daily'}")).firstMatch
        XCTAssertTrue(daily.waitForExistence(timeout: 20))
        daily.tap()
        XCTAssertTrue(app.buttons["action.draw"].waitForExistence(timeout: 10))
        waitForPhoneTableToTurn(app)
    }

    /// Draws and ends the turn without playing anything, until `done`.
    private func pass(until done: () -> Bool) {
        for _ in 0..<300 {
            if done() { return }
            let look = ScreenLook(app)
            if let id = look.firstButton(["action.draw", "confirm.play", "chooser.0", "payment.submit", "payment.auto", "counter.allow", "prompt.0", "action.pass"]) {
                app.buttons[id].tap()
            } else if look.first(matching: "hand\\.[0-9]+", value: "playable") != nil {
                // Too many cards: with End Turn gone, the lit cards are the ones to throw away.
                app.descendants(matching: .any).matching(NSPredicate(format: "identifier MATCHES 'hand\\\\.[0-9]+' AND value == 'playable'")).firstMatch.tap()
            } else {
                Thread.sleep(forTimeInterval: 0.2)
            }
        }
        XCTFail("The game never got there")
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    func testTheTableSaysTheGoalWasMissed() {
        // Five sets to win, so the game is still going after the goal's last turn.
        startDaily(winSets: 5)
        let goal = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Win by turn'")).firstMatch
        XCTAssertTrue(goal.waitForExistence(timeout: 5))
        let missed = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Daily goal missed'")).firstMatch
        pass { missed.exists || app.staticTexts["postgame.winner"].exists }
        XCTAssertTrue(missed.exists)
        // The results screen has its own "missed" line. This one has to be the table's.
        XCTAssertFalse(app.staticTexts["postgame.winner"].exists, "The table said nothing before the game ended")
        shot("daily-goal-missed")
    }

    func testHomeSaysTriedTodayAfterALoss() {
        // One set wins, and only the rival plays cards.
        startDaily(winSets: 1)
        pass { app.staticTexts["postgame.winner"].exists }
        app.buttons["postgame.done"].tap()
        let daily = app.buttons["home.daily"]
        XCTAssertTrue(daily.waitForExistence(timeout: 10))
        XCTAssertTrue((daily.value as? String ?? "").contains("Tried today"), daily.value as? String ?? "")
        for _ in 0..<3 where !daily.isHittable { app.swipeUp() }
        shot("home-tried-today")
    }
}
