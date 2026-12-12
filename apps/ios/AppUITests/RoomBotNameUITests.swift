import XCTest

/// The host renames a bot in an online room's lobby, as they can on New Game.
final class RoomBotNameUITests: XCTestCase {
    func testTheHostRenamesABotInTheRoomLobby() throws {
        continueAfterFailure = false
        let server = try XCTUnwrap(ProcessInfo.processInfo.environment["DEAL_TEST_SERVER_URL"], "Set TEST_RUNNER_DEAL_TEST_SERVER_URL.")
        let app = XCUIApplication()
        app.launchArguments = ["-serverURL", server, "-route", "online", "-storeDirectory", "uitest-\(UUID().uuidString)"]
        app.launch()
        let name = app.textFields["online.name"]
        XCTAssertTrue(name.waitForExistence(timeout: 20))
        name.tap()
        name.typeText("Eric")
        // The system's first-run keyboard tip can cover the screen.
        let tip = app.buttons["Continue"]
        if tip.waitForExistence(timeout: 1) { tip.tap() }
        if app.keyboards.firstMatch.exists { app.typeText("\n") }
        let host = app.buttons["online.host"]
        for _ in 0..<4 where !host.isHittable { app.swipeUp() }
        host.tap()
        let addBot = app.buttons["room.addBot"]
        for _ in 0..<8 where !addBot.isHittable { app.swipeUp() }
        XCTAssertTrue(addBot.waitForExistence(timeout: 20))
        addBot.tap()

        let botName = app.textFields["room.botName"]
        XCTAssertTrue(botName.waitForExistence(timeout: 10))
        for _ in 0..<4 where !botName.isHittable { app.swipeUp() }
        let oldName = botName.value as? String ?? ""
        XCTAssertFalse(oldName.isEmpty)
        // Tap the field's right end, so the cursor sits after the name, and wait for the keyboard.
        // The keyboard can still be up from the name field, so check the bot's field holds the focus.
        let focused = NSPredicate(format: "hasKeyboardFocus == true")
        for _ in 0..<3 where !focused.evaluate(with: botName) {
            botName.coordinate(withNormalizedOffset: CGVector(dx: 0.97, dy: 0.5)).tap()
            _ = app.keyboards.firstMatch.waitForExistence(timeout: 3)
        }
        // One key at a time: a burst of deletes can drop keys while SwiftUI redraws the field.
        for _ in 0..<(oldName.count + 2) { app.typeText(XCUIKeyboardKey.delete.rawValue) }
        let cleared = NSPredicate { _, _ in (botName.value as? String ?? "").isEmpty || botName.value as? String == "Bot name" }
        expectation(for: cleared, evaluatedWith: nil)
        waitForExpectations(timeout: 5)
        app.typeText("Grandma")
        app.typeText("\n")

        // The server takes the new name and every place that lists the bot shows it.
        let renamed = NSPredicate(format: "value == %@", "Grandma")
        expectation(for: renamed, evaluatedWith: botName)
        waitForExpectations(timeout: 10)
        XCTAssertTrue(app.staticTexts["Grandma"].waitForExistence(timeout: 10), "The player list should show the new name")
        XCTAssertFalse(app.staticTexts[oldName].exists)
    }
}

extension RoomBotNameUITests {
    func testEditNameThenJoinSameCodeKeepsHostSeat() throws {
        continueAfterFailure = false
        let server = try XCTUnwrap(ProcessInfo.processInfo.environment["DEAL_TEST_SERVER_URL"])
        let app = XCUIApplication()
        app.launchArguments = ["-serverURL", server, "-route", "online", "-storeDirectory", "uitest-\(UUID().uuidString)"]
        app.launch()
        let name = app.textFields["online.name"]
        XCTAssertTrue(name.waitForExistence(timeout: 20))
        name.tap()
        name.typeText("Sam")
        if app.buttons["Continue"].waitForExistence(timeout: 1) { app.buttons["Continue"].tap() }
        if app.keyboards.firstMatch.exists { app.typeText("\n") }
        let host = app.buttons["online.host"]
        for _ in 0..<5 where !host.isHittable { app.swipeUp() }
        host.tap()
        let edit = app.buttons["room.editName"]
        XCTAssertTrue(edit.waitForExistence(timeout: 20))
        let code = app.staticTexts["room.code"].label
        edit.tap()
        let field = app.alerts.textFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.5)).tap()
        app.typeText("my")
        app.alerts.buttons["Save"].tap()
        let roster = app.descendants(matching: .any).matching(identifier: "room.player")
        let me = roster.firstMatch
        expectation(for: NSPredicate(format: "label CONTAINS %@", "Sammy"), evaluatedWith: me)
        waitForExpectations(timeout: 10)
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = "Own name saved in the lobby"
        shot.lifetime = .keepAlways
        add(shot)
        app.buttons["room.exit"].tap()
        XCTAssertTrue(name.waitForExistence(timeout: 8))
        for _ in 0..<4 where !name.isHittable { app.swipeDown() }
        XCTAssertEqual(name.value as? String, "Sammy")
        name.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.5)).tap()
        app.typeText(" B\n")
        let input = app.textFields["online.code"]
        for _ in 0..<4 where !input.isHittable { app.swipeUp() }
        input.tap()
        input.typeText(code + "\n")
        XCTAssertTrue(app.buttons["room.editName"].waitForExistence(timeout: 15))
        expectation(for: NSPredicate(format: "label CONTAINS %@", "Sammy B"), evaluatedWith: me)
        waitForExpectations(timeout: 10)
        XCTAssertTrue(app.buttons["room.start"].exists, "A new seat would not be the host")
        XCTAssertEqual(app.staticTexts["room.code"].label, code)
        XCTAssertEqual(roster.count, 1)
    }
}
