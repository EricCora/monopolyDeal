import XCTest

/// The guided first game, the action cards in Rules and the Table School ticks.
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

    func testAnOrdinaryGameEndsTheOfferEvenAfterItsSaveIsDeleted() {
        launch(["-firstGameOffer", "YES"])
        XCTAssertTrue(app.buttons["walkthrough.start"].waitForExistence(timeout: 20))
        let practice = app.buttons["home.practice"]
        for _ in 0..<3 where !practice.isHittable { app.swipeUp() }
        practice.tap()
        app.buttons["Classic, Easy"].firstMatch.tap()
        let draw = app.buttons["action.draw"]
        XCTAssertTrue(draw.waitForExistence(timeout: 10))
        waitForPhoneTableToTurn(app)
        // A move makes the app autosave.
        draw.tap()
        XCTAssertTrue(app.buttons["action.pass"].waitForExistence(timeout: 5))
        sleep(1)

        app.terminate()
        app.launch()
        let saved = app.buttons["home.saved"]
        XCTAssertTrue(saved.waitForExistence(timeout: 20))
        for _ in 0..<3 where !saved.isHittable { app.swipeUp() }
        saved.tap()
        app.buttons["saves.inProgress.more"].tap()
        app.buttons["Delete"].firstMatch.tap()
        XCTAssertTrue(app.buttons["saves.undo"].waitForExistence(timeout: 5))
        app.navigationBars.buttons.element(boundBy: 0).tap()
        XCTAssertTrue(practice.waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["home.continue"].exists)
        XCTAssertFalse(app.buttons["walkthrough.start"].exists, "The offer came back to someone who has played")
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

    func testAFinishedLessonKeepsItsTick() {
        launch(["-landscapeTable", "YES"])
        let school = app.buttons["home.school"]
        XCTAssertTrue(school.waitForExistence(timeout: 20))
        if !school.isHittable { app.swipeUp() }
        school.tap()
        let lesson = app.buttons["school.rent"]
        XCTAssertTrue(lesson.waitForExistence(timeout: 5))
        XCTAssertNotEqual(lesson.value as? String, "Finished")
        lesson.tap()
        let pay = app.buttons["payment.submit"]
        XCTAssertTrue(pay.waitForExistence(timeout: 10))
        app.buttons["payment.card.0"].tap()
        pay.tap()
        XCTAssertTrue(app.staticTexts["school.why"].waitForExistence(timeout: 5))
        app.buttons["Back to Table School"].tap()
        XCTAssertTrue(lesson.waitForExistence(timeout: 10))
        XCTAssertEqual(lesson.value as? String, "Finished")
        XCTAssertNotEqual(app.buttons["school.justSayNo"].value as? String, "Finished")
        shot("school-tick")
    }
}
