import XCTest

/// Exercises the new front door without creating public rooms or opening Nearby discovery.
final class FriendsHubUITests: XCTestCase {
    func testOneEntrySupportsBothCodeLengthsAndKeepsNearbyOptIn() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-storeDirectory", "uitest-\(UUID().uuidString)"]
        app.launch()

        let friends = app.buttons["home.online"]
        XCTAssertTrue(friends.waitForExistence(timeout: 15))
        XCTAssertTrue(friends.label.contains("Play with friends"))
        XCTAssertFalse(app.buttons["home.nearby"].exists)
        XCTAssertTrue(app.buttons["home.newGame"].exists, "Pass and Play keeps its original entry")
        friends.tap()
        XCTAssertTrue(app.navigationBars["Play with friends"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.textFields["nearby.name"].exists, "Opening the hub does not open discovery")

        let name = app.textFields["online.name"]
        XCTAssertTrue(name.waitForExistence(timeout: 5))
        name.tap()
        name.typeText("Tester")
        let tip = app.buttons["Continue"]
        if tip.waitForExistence(timeout: 1) { tip.tap() }
        if app.keyboards.firstMatch.exists { app.typeText("\n") }

        let code = app.textFields["online.code"]
        let join = app.buttons["online.join"]
        XCTAssertFalse(join.isEnabled)
        code.tap()
        code.typeText("ABCD")
        XCTAssertFalse(join.isEnabled)
        code.typeText("E")
        XCTAssertTrue(join.isEnabled, "A live invite uses five characters")
        code.typeText("F")
        XCTAssertTrue(join.isEnabled, "The same field accepts a six-character turn-room invite")
        code.typeText("G")
        XCTAssertFalse(join.isEnabled, "Do not guess which transport to use for an invalid length")
        app.swipeUp() // Also dismisses the code keyboard without attempting a network request.
        XCTAssertEqual(app.buttons["online.host"].label, "Play now")
        XCTAssertEqual(app.buttons["online.hostTurn"].label, "Take turns later")
        XCTAssertTrue(app.buttons["friends.nearby"].exists)
        XCTAssertFalse(app.textFields["nearby.name"].exists)
    }

    func testSettingsDoesNotOfferDemoSwitches() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-storeDirectory", "uitest-\(UUID().uuidString)"]
        app.launch()

        let settings = app.buttons["home.settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 15))
        settings.tap()
        XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 5))
        for _ in 0..<4 where !app.switches["Sound"].isHittable { app.swipeUp() }
        XCTAssertTrue(app.switches["Sound"].exists, "Regular preferences are still available")
        XCTAssertFalse(app.staticTexts.matching(NSPredicate(format: "label ==[c] %@", "Experience Preview")).firstMatch.exists)
        for label in ["Table Scoreboard", "Rent on the Table", "Card Feedback", "Simpler Home", "Play with Friends Hub", "settings.friendsHub"] {
            XCTAssertFalse(app.switches[label].exists)
        }
        app.navigationBars["Settings"].buttons.firstMatch.tap()
        let friends = app.buttons["home.online"]
        XCTAssertTrue(friends.waitForExistence(timeout: 5))
        XCTAssertTrue(friends.label.contains("Play with friends"))
        XCTAssertFalse(app.buttons["home.nearby"].exists)
    }
}
