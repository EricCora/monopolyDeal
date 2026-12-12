import XCTest

/// Verify that the primary play effect is legible without losing the banking option.
/// A practice game isolates the deal and never opens a network connection.
final class ExchangeUITests: XCTestCase {
    func testPlayEffectAndBankChoice() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-seed", "3", "-storeDirectory", "uitest-\(UUID().uuidString)"]
        app.launch()
        let capture: (String) -> Void = { name in
            let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            attachment.name = name
            attachment.lifetime = .keepAlways
            self.add(attachment)
        }
        let practice = app.buttons["home.practice"]
        XCTAssertTrue(practice.waitForExistence(timeout: 20))
        XCTAssertTrue(app.buttons["home.online"].exists)
        capture("Exchange-Home")
        practice.tap()
        app.buttons["Classic, Easy"].firstMatch.tap()
        let draw = app.buttons["action.draw"]
        XCTAssertTrue(draw.waitForExistence(timeout: 10))
        waitForPhoneTableToTurn(app)
        draw.tap()
        let cards = app.descendants(matching: .any)
        XCTAssertTrue(cards["hand.6"].waitForExistence(timeout: 5))
        capture("Exchange-Hand")
        // The fifth card in the seed-3 Classic opening hand is Pass Go.
        cards["hand.4"].coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5)).tap()
        let effect = app.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'Draw 2 extra cards'")).firstMatch
        XCTAssertTrue(effect.waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Bank as'")).firstMatch.isHittable)
        capture("Exchange-Chooser")
        effect.tap()
        XCTAssertTrue(cards["hand.7"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["action.pass"].isHittable)
        capture("Exchange-Play")
    }
}
