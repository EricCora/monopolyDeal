import XCTest

/// Short picker headlines, the rent Cancel, the skipped Accept and the log's wording.
final class PromptChooserUITests: XCTestCase {
    private var app = XCUIApplication()

    override func setUp() {
        continueAfterFailure = false
    }

    private func launch(_ name: String) {
        app.terminate()
        app = XCUIApplication()
        app.launchArguments = [
            "-seed", "11", "-clubTablePreview", "-counterCase", name, "-botDelayMs", "60",
            "-storeDirectory", "uitest-\(UUID().uuidString)",
        ]
        app.launch()
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    private func text(containing words: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
    }

    func testPickersHaveShortHeadlines() {
        for (name, headline) in [("sly-pick", "Steal a property"), ("forced-pick", "Swap properties"), ("breaker-pick", "Steal a set")] {
            launch(name)
            XCTAssertTrue(text(containing: headline).waitForExistence(timeout: 20), name)
            XCTAssertTrue(app.buttons["table.menu"].exists, name)
            sleep(1)
            shot("headline-\(name)")
        }
    }

    func testTheRentCardCanBeTakenBackBeforeAPayerIsChosen() {
        launch("anyrent-hand")
        let card = app.buttons["hand.0"]
        XCTAssertTrue(card.waitForExistence(timeout: 20))
        card.tap()
        let charge = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Charge Red ")).firstMatch
        XCTAssertTrue(charge.waitForExistence(timeout: 8))
        charge.tap()
        let cancel = app.buttons["action.cancelRent"]
        XCTAssertTrue(cancel.waitForExistence(timeout: 8))
        XCTAssertTrue(cancel.isHittable)
        XCTAssertGreaterThanOrEqual(cancel.frame.height, 44)
        sleep(1)
        shot("rent-cancel")
        cancel.tap()
        XCTAssertTrue(card.waitForExistence(timeout: 8))
        XCTAssertFalse(cancel.exists)
    }

    /// Reported from the code on 2026-12-31: "Charge Red $3" with "Earns $3" underneath.
    func testARentChoiceSaysItsAmountOnce() {
        launch("anyrent-hand")
        let card = app.buttons["hand.0"]
        XCTAssertTrue(card.waitForExistence(timeout: 20))
        card.tap()
        let charges = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Charge "))
        XCTAssertTrue(charges.firstMatch.waitForExistence(timeout: 8))
        let labels = charges.allElementsBoundByIndex.map(\.label)
        XCTAssertGreaterThan(labels.count, 1, "The amount was doubled only on a color that earns less than another")
        shot("rent-amounts")
        for label in labels {
            XCTAssertEqual(label.components(separatedBy: "$").count - 1, 1, label)
        }
    }

    func testAnAcceptWithNothingToDecideIsSkippedAndSaysSo() {
        launch("sly-skip")
        let notice = app.descendants(matching: .any)["skip.notice"]
        XCTAssertTrue(notice.waitForExistence(timeout: 20))
        XCTAssertFalse(app.buttons["counter.allow"].exists)
        shot("skip-sly")
        XCTAssertTrue(text(containing: "took your").waitForExistence(timeout: 20))
        shot("skip-sly-loss")
    }

    func testTheLogNamesThePropertyThatPaid() {
        launch("debt-skip")
        let auto = app.buttons["payment.auto"]
        XCTAssertTrue(auto.waitForExistence(timeout: 20))
        XCTAssertFalse(app.buttons["counter.allow"].exists)
        sleep(1) // The payment panel is still sliding in when its button appears.
        auto.tap()
        let submit = app.buttons["payment.submit"]
        XCTAssertTrue(submit.isEnabled)
        submit.tap()
        let confirm = app.buttons["confirm.play"]
        if confirm.waitForExistence(timeout: 2) { confirm.tap() }
        app.buttons["table.status"].firstMatch.tap()
        XCTAssertTrue(text(containing: "Brown property + $4").waitForExistence(timeout: 8))
        XCTAssertFalse(text(containing: "Action resolved").exists)
        sleep(1)
        shot("log-payment")
    }
}
