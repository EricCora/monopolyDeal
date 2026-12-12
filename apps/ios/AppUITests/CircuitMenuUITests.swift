#if targetEnvironment(simulator)
import XCTest

/// Walk the real portrait menus, then the landscape pause/settings surfaces.
/// No production room, shared keychain entry, outgoing invite or physical phone.
final class CircuitMenuUITests: XCTestCase {
    func testMenuReview() throws {
        let server = try XCTUnwrap(ProcessInfo.processInfo.environment["DEAL_TEST_SERVER_URL"])
        guard ["127.0.0.1", "localhost"].contains(URL(string: server)?.host ?? "") else {
            return XCTFail("Requires the isolated loopback server")
        }
        let phone = UIDevice.current.userInterfaceIdiom == .phone
        let app = XCUIApplication()
        let shared = ["-serverURL", server, "-circuitMenus", "YES"]
        let elements = app.descendants(matching: .any)
        func launch(_ args: [String]) {
            app.launchArguments = shared + ["-storeDirectory", "uitest-\(UUID().uuidString)"] + args
            app.launch()
        }
        func capture(_ name: String) {
            Thread.sleep(forTimeInterval: 0.85)
            let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            attachment.name = "Menu-\(name)"
            attachment.lifetime = .keepAlways
            add(attachment)
        }
        func tap(_ identifier: String, scroll: Bool = false) -> Bool {
            let item = elements[identifier].firstMatch
            if scroll {
                for _ in 0..<3 where !item.exists || !item.isHittable { app.swipeUp() }
            }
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
            app.navigationBars["New Game"].buttons.firstMatch.tap()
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
            guard tap("table.menu") else { return }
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
