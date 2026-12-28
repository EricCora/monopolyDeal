import XCTest

/// The guided first game and the action cards in Rules.
final class WalkthroughUITests: XCTestCase {
    private var app: XCUIApplication!
    private let folder = "uitest-\(UUID().uuidString)"

    private func launch(_ arguments: [String] = []) {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["-storeDirectory", folder, "-botDelayMs", "60", "-seed", "11"] + arguments
        app.launch()
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    func testTheFirstGameIsOfferedOnceAndRunsTips() {
        launch(["-firstGameOffer", "YES"])
        let start = app.buttons["walkthrough.start"]
        XCTAssertTrue(start.waitForExistence(timeout: 20))
        shot("first-game-offer")
        start.tap()
        XCTAssertTrue(app.buttons["action.draw"].waitForExistence(timeout: 10))
        waitForPhoneTableToTurn(app)
        let tip = app.staticTexts["walkthrough.tip"]
        XCTAssertTrue(tip.waitForExistence(timeout: 5))
        XCTAssertTrue(tip.label.contains("drawing 2 cards"), tip.label)
        shot("first-game-tip-draw")
        app.buttons["action.draw"].tap()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "identifier == 'walkthrough.tip' AND label CONTAINS '3 plays'")).firstMatch.waitForExistence(timeout: 5))
        shot("first-game-tip-play")
        app.buttons["walkthrough.stop"].tap()
        XCTAssertTrue(tip.waitForNonExistence(timeout: 5))

        app.terminate()
        app.launch()
        XCTAssertTrue(app.buttons["home.practice"].waitForExistence(timeout: 20))
        XCTAssertFalse(app.buttons["walkthrough.start"].exists)
    }

    func testRulesExplainActionCardsAndReopenTheWalkthrough() {
        launch(["-firstGameOffer", "YES"])
        let later = app.buttons["walkthrough.dismiss"]
        XCTAssertTrue(later.waitForExistence(timeout: 20))
        later.tap()
        XCTAssertTrue(later.waitForNonExistence(timeout: 5))
        let rules = app.buttons["home.rules"]
        for _ in 0..<3 where !rules.isHittable { app.swipeUp() }
        rules.tap()
        let reopen = app.buttons["rules.walkthrough"]
        XCTAssertTrue(reopen.waitForExistence(timeout: 5))
        let passGo = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Draw 2 cards.' AND label CONTAINS 'Pass Go'")).firstMatch
        for _ in 0..<8 where !passGo.exists { app.swipeUp() }
        XCTAssertTrue(passGo.exists)
        shot("rules-action-cards")
        for _ in 0..<10 where !reopen.isHittable { app.swipeDown(velocity: .fast) }
        reopen.tap()
        XCTAssertTrue(app.staticTexts["walkthrough.tip"].waitForExistence(timeout: 10))
    }
}
