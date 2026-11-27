import XCTest

/// The host holds a player in the lobby and drags them to change the turn order.
final class TurnOrderUITests: XCTestCase {
    func testTheHostHoldsABotAndDragsItToTheTop() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-storeDirectory", "uitest-\(UUID().uuidString)"]
        addUIInterruptionMonitor(withDescription: "Local network") { alert in
            for title in ["Allow", "OK"] where alert.buttons[title].exists {
                alert.buttons[title].tap()
                return true
            }
            return false
        }
        app.launch()

        let nearby = app.buttons["home.nearby"]
        XCTAssertTrue(nearby.waitForExistence(timeout: 10))
        nearby.tap()
        let name = app.textFields["nearby.name"]
        XCTAssertTrue(name.waitForExistence(timeout: 5))
        if (name.value as? String ?? "").isEmpty || name.value as? String == "Name" {
            for _ in 0..<3 where !app.keyboards.firstMatch.exists {
                name.tap()
                _ = app.keyboards.firstMatch.waitForExistence(timeout: 3)
            }
            app.typeText("Eric\n")
        }
        // A table left open by an earlier run comes back as Continue.
        let resume = app.buttons["nearby.continue"]
        if resume.waitForExistence(timeout: 2) { resume.tap() } else { app.buttons["nearby.host"].tap() }
        // Any touch lets the local-network alert's monitor run. Not `app.tap()`: that taps the middle of the
        // screen, which on iPad is Close Table, and its dialog then swallowed the drag (seen 2026-11-29).
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.01)).tap()
        let addBot = app.buttons["nearby.addBot"]
        XCTAssertTrue(addBot.waitForExistence(timeout: 15))

        let seats = app.descendants(matching: .any).matching(identifier: "nearby.seat")
        while seats.count < 3 {
            addBot.tap()
            let easy = app.buttons["Easy Bot"]
            XCTAssertTrue(easy.waitForExistence(timeout: 3))
            easy.tap()
        }
        XCTAssertTrue(seats.element(boundBy: 2).waitForExistence(timeout: 5))
        // The seats as the screen shows them, top first. The query's order isn't the screen's (seen 2026-11-29:
        // Ivy, Eric, Theo for a roster showing Eric, Ivy, Theo), and the host's row reports a frame as tall
        // as the whole roster, so rows are placed by their top edge.
        func onScreen() -> [XCUIElement] { seats.allElementsBoundByIndex.sorted { $0.frame.minY < $1.frame.minY } }
        let host = onScreen()[0].label
        let lastBot = onScreen()[onScreen().count - 1].label
        XCTAssertTrue(host.contains("Host"), host)
        XCTAssertNotEqual(lastBot, host)

        let screenshotBefore = XCTAttachment(screenshot: app.screenshot())
        screenshotBefore.name = "before"
        screenshotBefore.lifetime = .keepAlways
        add(screenshotBefore)

        // Drop it on the middle of the first row: it lands in that row's place.
        let rows = onScreen()
        let rowHeight = rows.map(\.frame.height).min() ?? 30
        let first = rows[0].frame
        let origin = app.coordinate(withNormalizedOffset: .zero)
        let from = rows[rows.count - 1].coordinate(withNormalizedOffset: CGVector(dx: 0.35, dy: 0.5))
        let to = origin.withOffset(CGVector(dx: first.minX + first.width * 0.35, dy: first.minY + rowHeight / 2))
        from.press(forDuration: 1.0, thenDragTo: to, withVelocity: .slow, thenHoldForDuration: 1.0)

        let moved = NSPredicate { _, _ in onScreen().first?.label == lastBot }
        expectation(for: moved, evaluatedWith: nil)
        waitForExpectations(timeout: 5)
        XCTAssertEqual(onScreen()[1].label, host)

        let screenshotAfter = XCTAttachment(screenshot: app.screenshot())
        screenshotAfter.name = "after"
        screenshotAfter.lifetime = .keepAlways
        add(screenshotAfter)
    }

    /// Local play too: on New Game, hold a player card and drag it to the top.
    func testNewGameHoldsAPlayerAndDragsItToTheTop() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-storeDirectory", "uitest-\(UUID().uuidString)"]
        app.launch()

        let newGame = app.buttons["home.newGame"]
        XCTAssertTrue(newGame.waitForExistence(timeout: 20))
        newGame.tap()
        let three = app.segmentedControls["setup.count"].buttons["3"]
        XCTAssertTrue(three.waitForExistence(timeout: 5))
        three.tap()
        let last = app.textFields["setup.name.2"]
        XCTAssertTrue(last.waitForExistence(timeout: 5))
        XCTAssertEqual(last.value as? String, "Player 3")

        // Hold the avatar, beside the name, so the name field doesn't take the touch.
        let from = last.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0.5)).withOffset(CGVector(dx: -24, dy: 0))
        let to = app.textFields["setup.name.0"].coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0.5)).withOffset(CGVector(dx: -24, dy: 0))
        from.press(forDuration: 1.0, thenDragTo: to, withVelocity: .slow, thenHoldForDuration: 1.0)

        let moved = NSPredicate { _, _ in app.textFields["setup.name.0"].value as? String == "Player 3" }
        expectation(for: moved, evaluatedWith: nil)
        waitForExpectations(timeout: 5)
        XCTAssertEqual(app.textFields["setup.name.1"].value as? String, "Player 1")
        XCTAssertEqual(app.textFields["setup.name.2"].value as? String, "Player 2")

        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = "new game after drag"
        shot.lifetime = .keepAlways
        add(shot)
    }
}
