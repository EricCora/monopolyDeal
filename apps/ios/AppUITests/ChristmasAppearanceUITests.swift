#if targetEnvironment(simulator)
import XCTest

/// Enter through Home, then reopen the same isolated profile on a full table.
/// The fixture supplies the deal only; it never sets an appearance preference.
final class ChristmasAppearanceUITests: XCTestCase {
    func testChristmasPersistsThroughTheLiveAppearanceMenu() throws {
        continueAfterFailure = false
        let phone = UIDevice.current.userInterfaceIdiom == .phone
        let app = XCUIApplication()
        let profile = ["-storeDirectory", "uitest-\(UUID().uuidString)", "-circuitMenus", "YES"]
        let capture: (String) -> Void = { name in
            let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            attachment.name = "Christmas-\(name)"
            attachment.lifetime = .keepAlways
            self.add(attachment)
        }
        let tap: (String) -> Void = { id in
            let button = app.buttons[id]
            XCTAssertTrue(button.waitForExistence(timeout: 12), id)
            XCTAssertTrue(button.isHittable, id)
            button.tap()
        }

        app.launchArguments = profile
        app.launch()
        defer { app.terminate() }
        XCTAssertTrue(app.buttons["home.newGame"].waitForExistence(timeout: 25))
        tap(phone ? "home.appearance" : "home.settings")
        let carbon = app.buttons["appearance.style.carbon"]
        let christmas = app.buttons["appearance.style.christmas"]
        XCTAssertTrue(carbon.waitForExistence(timeout: 8))
        XCTAssertTrue(carbon.isSelected)
        tap("appearance.style.christmas")
        XCTAssertTrue(christmas.isSelected)
        XCTAssertTrue(app.buttons["appearance.back.classic_red"].isSelected)
        capture("Appearance")
        app.navigationBars["Settings"].buttons.firstMatch.tap()
        XCTAssertTrue(app.buttons["home.newGame"].waitForExistence(timeout: 8))
        if phone { XCTAssertTrue(app.buttons["home.appearance"].label.contains("Christmas")) }
        // Capture the settled, fully dealt hand rather than its entrance.
        Thread.sleep(forTimeInterval: 1.3)
        capture("Home")
        app.terminate()

        app.launchArguments = profile + ["-seed", "11", "-clubTablePreview"]
        app.launch()
        let seat = phone ? "circuit.seat.p5" : "Jordan's table"
        XCTAssertTrue(app.buttons[seat].waitForExistence(timeout: 25))
        let hand = app.descendants(matching: .any)["hand.6"].firstMatch
        XCTAssertTrue(hand.waitForExistence(timeout: 8))
        if phone { XCTAssertGreaterThan(app.frame.width, app.frame.height) }
        capture("Five-seats")
        XCTAssertFalse(app.buttons["circuit.settings"].exists)
        tap("table.menu")
        tap("table.settings")
        let reduce = app.switches["settings.reducedEffects"]
        XCTAssertTrue(reduce.waitForExistence(timeout: 5))
        XCTAssertTrue(reduce.isHittable)
        let before = try XCTUnwrap(reduce.value as? String)
        if phone {
            // The phone exposes the full row. Tap the trailing switch, not its label.
            reduce.coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 0.5))
                .withOffset(CGVector(dx: -24, dy: 0)).tap()
        } else {
            // The iPad Form reports the whole row. Its inset switch is centered
            // 50pt from the trailing AX edge, verified from the recorded sheet.
            reduce.coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 0.5))
                .withOffset(CGVector(dx: -50, dy: 0)).tap()
        }
        let changed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value != %@", before), object: reduce)
        XCTAssertEqual(XCTWaiter.wait(for: [changed], timeout: 20), .completed,
                       "The visible Reduce Effects switch must actually change its value.")
        tap("settings.appearance")
        XCTAssertTrue(christmas.waitForExistence(timeout: 8))
        XCTAssertTrue(christmas.isSelected)
        tap("appearance.style.harbor")
        XCTAssertTrue(app.buttons["appearance.style.harbor"].isSelected)
        tap("appearance.style.christmas")
        XCTAssertTrue(christmas.isSelected)
        capture("Match-appearance")
        app.navigationBars["Appearance"].buttons.firstMatch.tap()
        tap("table.settings.done")
        XCTAssertTrue(app.buttons[seat].waitForExistence(timeout: 8))
        XCTAssertEqual(app.buttons["table.bank"].label, "Bank, 19 dollars")
        XCTAssertEqual(app.otherElements["table.deck"].label, "9 cards in the deck")
        XCTAssertTrue(hand.isHittable)
        if phone {
            tap(seat)
            XCTAssertEqual(app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'circuit.deed.p5.'")).count, 7)
            capture("Seven-piles")
            tap("circuit.back")
            let double = app.descendants(matching: .any)["hand.4"].firstMatch
            double.coordinate(withNormalizedOffset: CGVector(dx: 0.38, dy: 0.55)).tap()
            XCTAssertTrue(app.buttons["chooser.1"].waitForExistence(timeout: 5))
            capture("Double-rent")
        }
    }
}
#endif
