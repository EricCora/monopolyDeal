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

        let friends = app.buttons["home.online"]
        XCTAssertTrue(friends.waitForExistence(timeout: 10))
        friends.tap()
        let nearby = app.buttons["friends.nearby"]
        for _ in 0..<4 where !nearby.isHittable { app.swipeUp() }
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

        // Each seat says its place in the turn order (the number before its name; VoiceOver reads "1st").
        XCTAssertEqual(onScreen().map { $0.value as? String }, ["1st", "2nd", "3rd"])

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
        // The local-network alert can appear after the touch above and swallow the drag, so answer it first.
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        for title in ["Allow", "OK"] where springboard.alerts.buttons[title].waitForExistence(timeout: 1) {
            springboard.alerts.buttons[title].tap()
        }
        // A synthesized drag sometimes never picks the row up (it failed in 2 of 3 iPhone simulator runs
        // on 2026-12-05, on master too, with the roster unchanged), so one more drag is allowed. A real move is still required.
        func movedToTop(within seconds: TimeInterval) -> Bool {
            let deadline = Date().addingTimeInterval(seconds)
            while Date() < deadline {
                if onScreen().first?.label == lastBot { return true }
                RunLoop.current.run(until: Date().addingTimeInterval(0.25))
            }
            return onScreen().first?.label == lastBot
        }
        from.press(forDuration: 1.0, thenDragTo: to, withVelocity: .slow, thenHoldForDuration: 1.0)
        if !movedToTop(within: 5) {
            let retry = XCTAttachment(screenshot: app.screenshot())
            retry.name = "first drag didn't move it"
            retry.lifetime = .keepAlways
            add(retry)
            // The recording of a failed run shows the row lifted but not carried by the slow drag, so this one moves at normal speed.
            from.press(forDuration: 1.0, thenDragTo: to, withVelocity: .default, thenHoldForDuration: 1.0)
        }
        XCTAssertTrue(movedToTop(within: 5), "the dragged bot reaches the top")
        XCTAssertEqual(onScreen()[1].label, host)
        XCTAssertEqual(onScreen().map { $0.value as? String }, ["1st", "2nd", "3rd"], "The places follow the new order")

        let screenshotAfter = XCTAttachment(screenshot: app.screenshot())
        screenshotAfter.name = "after"
        screenshotAfter.lifetime = .keepAlways
        add(screenshotAfter)
    }

    /// Local play too: on New Game, the card's turn order menu moves a player up, with their name and Bot setting.
    /// (Holding and dragging the card does the same move. Synthesized drags proved unreliable on the iPad simulator,
    /// so this test uses the menu.)
    func testNewGameMovesAPlayerUpTheTurnOrder() throws {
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
        // Make the third seat a bot, so its controller has to travel with it.
        app.buttons["setup.controller.2"].tap()
        app.buttons["Bot"].firstMatch.tap()
        let last = app.textFields["setup.name.2"]
        XCTAssertTrue(last.waitForExistence(timeout: 5))
        let botName = last.value as? String ?? ""
        XCTAssertFalse(botName.isEmpty)
        XCTAssertNotEqual(botName, "Player 3")

        for index in [2, 1] {
            app.buttons["setup.move.\(index)"].tap()
            let up = app.buttons["Move Up"]
            XCTAssertTrue(up.waitForExistence(timeout: 3))
            up.tap()
        }

        let moved = NSPredicate { _, _ in app.textFields["setup.name.0"].value as? String == botName }
        expectation(for: moved, evaluatedWith: nil)
        waitForExpectations(timeout: 5)
        XCTAssertEqual(app.textFields["setup.name.1"].value as? String, "Player 1")
        XCTAssertEqual(app.textFields["setup.name.2"].value as? String, "Player 2")
        let shown = { (index: Int) -> String in
            let picker = app.buttons["setup.controller.\(index)"]
            return "\(picker.label) \(picker.value as? String ?? "")"
        }
        XCTAssertTrue(shown(0).contains("Bot"), shown(0))
        XCTAssertTrue(shown(1).contains("Human"), shown(1))

        // The cards still take typing after a move.
        let second = app.textFields["setup.name.1"]
        second.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
        app.typeText("X")
        XCTAssertEqual(second.value as? String, "Player 1X")

        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = "new game after move"
        shot.lifetime = .keepAlways
        add(shot)
    }
}
