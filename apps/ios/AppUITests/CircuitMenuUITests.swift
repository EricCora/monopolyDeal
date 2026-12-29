#if targetEnvironment(simulator)
import XCTest

/// Walk the real portrait menus, then the landscape pause/settings surfaces.
/// No production room, shared keychain entry, outgoing invite or physical phone.
final class CircuitMenuUITests: XCTestCase {
    func testLargestTextKeepsTheHomeTitleAboveAppearance() {
        let app = XCUIApplication()
        app.launchArguments = [
            "-storeDirectory", "uitest-\(UUID().uuidString)",
            "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"
        ]
        app.launch()
        defer { app.terminate() }
        let heading = app.descendants(matching: .any)["home.wordmark"].firstMatch
        let appearance = app.buttons["home.appearance"]
        XCTAssertTrue(heading.waitForExistence(timeout: 20))
        XCTAssertTrue(appearance.waitForExistence(timeout: 5))
        XCTAssertEqual(heading.label, "Monopoly Deal")
        XCTAssertGreaterThanOrEqual(heading.frame.minX, app.frame.minX)
        XCTAssertLessThanOrEqual(heading.frame.maxX, app.frame.maxX)
        XCTAssertGreaterThanOrEqual(appearance.frame.minY, heading.frame.maxY - 1)
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = "Circuit-Largest-Home"
        shot.lifetime = .keepAlways
        add(shot)
    }

    func testLobbyAddBotFitsBesideThePlayerCount() throws {
        continueAfterFailure = false
        let server = try XCTUnwrap(ProcessInfo.processInfo.environment["DEAL_TEST_SERVER_URL"])
        guard ["127.0.0.1", "localhost"].contains(URL(string: server)?.host ?? "") else {
            return XCTFail("Requires the isolated loopback server")
        }
        XCUIDevice.shared.orientation = .portrait
        let app = XCUIApplication()
        app.launchArguments = [
            "-serverURL", server, "-circuitMenus", "YES", "-route", "online",
            "-storeDirectory", "uitest-\(UUID().uuidString)",
            "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryL"
        ]
        app.launch()
        defer { app.terminate() }
        let host = app.buttons["online.host"]
        XCTAssertTrue(host.waitForExistence(timeout: 20))
        host.tap()
        let button = app.buttons["room.addBot"]
        XCTAssertTrue(button.waitForExistence(timeout: 15))
        button.tap()
        let count = app.staticTexts["PLAYERS · 2 OF 5"]
        XCTAssertTrue(count.waitForExistence(timeout: 10))
        XCTAssertTrue(button.isHittable)
        XCTAssertEqual(button.label, "Add a Bot")
        // AX converts screen pixels to points, e.g. 43.99999999999997 for 44 pt.
        XCTAssertEqual(button.frame.height, 44, accuracy: 0.0001)
        XCTAssertLessThan(button.frame.width, 134)
        XCTAssertLessThan(count.frame.maxX, button.frame.minX)
        XCTAssertEqual(count.frame.midY, button.frame.midY, accuracy: 1)
        XCTAssertLessThanOrEqual(button.frame.maxX, app.frame.maxX)
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = "Carbon-Lobby-Add-Bot"
        shot.lifetime = .keepAlways
        add(shot)
    }

    func testMenuReview() throws {
        let server = try XCTUnwrap(ProcessInfo.processInfo.environment["DEAL_TEST_SERVER_URL"])
        guard ["127.0.0.1", "localhost"].contains(URL(string: server)?.host ?? "") else {
            return XCTFail("Requires the isolated loopback server")
        }
        let phone = UIDevice.current.userInterfaceIdiom == .phone
        let app = XCUIApplication()
        let shared = ["-serverURL", server, "-circuitMenus", "YES"]
        let elements = app.descendants(matching: .any)
        let launch: ([String]) -> Void = { args in
            app.launchArguments = shared + ["-storeDirectory", "uitest-\(UUID().uuidString)"] + args
            app.launch()
        }
        let capture: (String) -> Void = { name in
            Thread.sleep(forTimeInterval: 0.85)
            let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            attachment.name = "Menu-\(name)"
            attachment.lifetime = .keepAlways
            self.add(attachment)
        }
        let tap: (String) -> Bool = { identifier in
            let item = elements[identifier].firstMatch
            guard item.waitForExistence(timeout: 7), item.isHittable else {
                capture("Missing-\(identifier)")
                XCTFail("Cannot tap \(identifier)")
                return false
            }
            item.tap()
            return true
        }
        defer { app.terminate() }
        XCTContext.runActivity(named: "Portrait entry and appearance") { _ in
            launch([])
            guard app.buttons["home.newGame"].waitForExistence(timeout: 25) else { return XCTFail("No Home") }
            Thread.sleep(forTimeInterval: 0.7)
            capture("Home")
            if phone {
                XCTAssertLessThan(app.frame.width, app.frame.height)
                XCTAssertTrue(app.buttons["home.appearance"].label.contains("Carbon"))
            }
            guard tap(phone ? "home.appearance" : "home.settings") else { return }
            XCTAssertTrue(app.buttons["appearance.style.carbon"].waitForExistence(timeout: 5))
            XCTAssertTrue(app.buttons["appearance.style.carbon"].isSelected)
            capture("Appearance")
            guard tap("appearance.style.harbor"), tap("appearance.back.midnight_gold") else { return }
            XCTAssertTrue(app.buttons["appearance.style.harbor"].isSelected)
            XCTAssertTrue(app.buttons["appearance.back.midnight_gold"].isSelected)
            capture("Harbor")
            guard tap("appearance.style.carbon"), tap("appearance.back.classic_red") else { return }
            app.navigationBars["Settings"].buttons.firstMatch.tap()
            guard tap("home.newGame") else { return }
            capture("Local")
            app.navigationBars["Pass and Play"].buttons.firstMatch.tap()
            guard tap("home.online") else { return }
            capture("Friends")
            XCTAssertTrue(app.buttons["friends.nearby"].exists)
            guard tap("online.host") else { return }
            guard app.buttons["room.addBot"].waitForExistence(timeout: 15) else {
                capture("RoomError")
                return XCTFail("Loopback room not ready")
            }
            for _ in 0..<2 {
                guard tap("room.addBot") else { return }
                Thread.sleep(forTimeInterval: 0.6)
            }
            guard tap("room.ready") else { return }
            capture("Lobby")
            XCTAssertTrue(app.buttons["room.start"].isEnabled)
        }
        XCTContext.runActivity(named: "Landscape table and appearance") { _ in
            launch(["-seed", "11", "-clubTablePreview"])
            let seat = phone ? "circuit.seat.p5" : "Jordan's table"
            guard app.buttons[seat].waitForExistence(timeout: 25) else { return XCTFail("Missing table") }
            if phone { XCTAssertGreaterThan(app.frame.width, app.frame.height) }
            capture("Table")
            XCTAssertEqual(app.otherElements.matching(identifier: "table.deck").count, 1)
            XCTAssertEqual(app.otherElements["table.deck"].label, "9 cards in the deck")
            XCTAssertEqual(app.buttons.matching(identifier: "table.discards").count, 1)
            XCTAssertTrue(app.buttons["table.discards"].label.hasPrefix("Discard pile,"))
            XCTAssertFalse(app.buttons["circuit.settings"].exists)
            // SwiftUI can expose a closed Menu action as an existing AX element.
            // What must be absent is a Settings button the player can activate.
            let settingsButtons = app.buttons.matching(NSPredicate(format: "label == %@", "Settings"))
            XCTAssertFalse(settingsButtons.allElementsBoundByIndex.contains(where: \.isHittable))
            guard tap("table.menu") else { return }
            XCTAssertEqual(settingsButtons.allElementsBoundByIndex.filter(\.isHittable).count, 1)
            capture("Menu")
            guard tap("table.settings") else { return }
            XCTAssertTrue(app.switches["settings.reducedEffects"].waitForExistence(timeout: 5))
            XCTAssertTrue(app.switches["settings.reducedEffects"].isHittable)
            capture("MatchSettings")
            guard tap("settings.appearance") else { return }
            capture("MatchAppearance")
            guard tap("appearance.style.harbor") else { return }
            XCTAssertTrue(app.buttons["appearance.style.harbor"].isSelected)
            capture("MatchHarbor")
            app.navigationBars["Appearance"].buttons.firstMatch.tap()
            guard tap("table.settings.done") else { return }
            capture("HarborTable")
            XCTAssertEqual(app.buttons["table.bank"].label, "Bank, 19 dollars")
            XCTAssertTrue(elements["hand.6"].exists)
        }
        XCTContext.runActivity(named: "Nearby entry only") { _ in
            launch(["-route", "nearby"])
            XCTAssertTrue(app.buttons["nearby.host"].waitForExistence(timeout: 20))
            capture("Nearby")
        }
    }
}
#endif
