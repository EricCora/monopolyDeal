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
        app.buttons["online.host"].tap()
        let addBot = app.buttons["room.addBot"]
        for _ in 0..<8 where !addBot.isHittable { app.swipeUp() }
        XCTAssertTrue(addBot.waitForExistence(timeout: 20))
        addBot.tap()

        let botName = app.textFields["room.botName"]
        XCTAssertTrue(botName.waitForExistence(timeout: 10))
        for _ in 0..<4 where !botName.isHittable { app.swipeUp() }
        let oldName = botName.value as? String ?? ""
        XCTAssertFalse(oldName.isEmpty)
        botName.tap()
        botName.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: oldName.count + 2) + "Grandma\n")

        // The server takes the new name and every place that lists the bot shows it.
        let renamed = NSPredicate(format: "value == %@", "Grandma")
        expectation(for: renamed, evaluatedWith: botName)
        waitForExpectations(timeout: 10)
        XCTAssertTrue(app.staticTexts["Grandma"].waitForExistence(timeout: 10), "The player list should show the new name")
        XCTAssertFalse(app.staticTexts[oldName].exists)
    }
}
