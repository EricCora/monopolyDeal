import XCTest

/// Seeded first-party solo recording. The bot's Double Rent on turn 4 is the
/// 28th action; opening its practice copy must use the position before it.
final class GameReviewUITests: XCTestCase {
    /// Classic, normal three-set rules. Drive a real recording rather than
    /// injecting review results or assuming a finished game earned a grade.
    func testDefaultClassicReviewShowsQualifiedOddsAndCoverage() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = [
            "-seed", "40", "-botDelayMs", "25", "-autoplayGames", "1",
            "-autoplayBots", "YES", "-landscapeTable", "YES", "-autoplayPlayers", "2",
            "-storeDirectory", "uitest-review-\(UUID().uuidString)"
        ]
        app.launch()
        let review = app.buttons["postgame.review"]
        XCTAssertTrue(review.waitForExistence(timeout: 90))
        review.tap()
        let elements = app.descendants(matching: .any)
        let score = elements.matching(identifier: "review.accuracy").firstMatch
        let ready = NSPredicate(format: "label CONTAINS 'Accuracy withheld' AND (label CONTAINS '1/' OR label CONTAINS '2/') AND label CONTAINS 'graded'")
        let evaluated = XCTNSPredicateExpectation(predicate: ready, object: score)
        XCTAssertEqual(XCTWaiter.wait(for: [evaluated], timeout: 50), .completed)
        XCTAssertTrue(score.label.contains("Need 3"), score.label)
        XCTAssertFalse(score.label.contains("%"), score.label)
        let original = elements.matching(identifier: "review.played").firstMatch
        XCTAssertTrue(original.waitForExistence(timeout: 5))
        XCTAssertTrue(original.label.contains("%"), original.label)
        XCTAssertTrue(elements.matching(identifier: "review.chart").firstMatch.exists)
        XCTAssertTrue(app.buttons["review.compare"].isHittable)
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = "07 · Classic two-player, qualified model and accuracy coverage"
        shot.lifetime = .keepAlways
        add(shot)
        app.buttons["review.close"].tap()
        XCTAssertTrue(review.waitForExistence(timeout: 8))
    }

    func testPaymentReviewScrubPracticeAndHistory() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = [
            "-seed", "3446", "-botDelayMs", "35", "-winSets", "1", "-autoplayGames", "1",
            "-autoplayBots", "YES", "-landscapeTable", "YES", "-route", "stats",
            "-storeDirectory", "uitest-review-\(UUID().uuidString)"
        ]
        app.launch()
        func shot(_ name: String) {
            // The phone rotates to show a replay. App-window snapshots can
            // continue using the portrait menu's crop after that transition.
            let item = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            item.name = name
            item.lifetime = .keepAlways
            add(item)
        }
        func tap(_ id: String, timeout: TimeInterval = 10) {
            let button = app.buttons[id].firstMatch
            XCTAssertTrue(button.waitForExistence(timeout: timeout), "Missing \(id)")
            button.tap()
        }
        func element(_ id: String) -> XCUIElement {
            app.descendants(matching: .any).matching(identifier: id).firstMatch
        }
        XCTAssertTrue(app.buttons["postgame.review"].waitForExistence(timeout: 55))
        let official = app.staticTexts["postgame.winner"].label
        shot("01 · Optional review, original results")
        tap("postgame.review")
        XCTAssertTrue(element("review.samples").waitForExistence(timeout: 35))
        XCTAssertTrue(element("review.position").label.localizedCaseInsensitiveContains("Turn 4"))
        XCTAssertTrue(element("review.position").label.localizedCaseInsensitiveContains("Move 28"))
        XCTAssertTrue(element("review.played").waitForExistence(timeout: 35))
        XCTAssertTrue(element("review.played").label.localizedCaseInsensitiveContains("Hotel"))
        XCTAssertTrue(element("review.accuracy").label.localizedCaseInsensitiveContains("Simulation only"))
        XCTAssertTrue(element("review.played").label.contains("/48"))
        XCTAssertTrue(element("review.alternative").label.localizedCaseInsensitiveContains("Utility"))
        XCTAssertTrue(element("review.samples").label.localizedCaseInsensitiveContains("simulations"))
        if UIDevice.current.userInterfaceIdiom == .phone {
            XCTAssertGreaterThan(app.frame.width, app.frame.height)
            for name in ["review.watch", "review.practice", "review.compare", "review.close"] {
                let control = app.buttons[name].firstMatch
                XCTAssertTrue(control.isHittable, "\(name) outside visible screen: \(control.frame)")
                XCTAssertGreaterThanOrEqual(control.frame.height, 43.99)
                XCTAssertGreaterThanOrEqual(control.frame.width, 43.99)
                XCTAssertTrue(app.frame.insetBy(dx: -1, dy: -1).contains(control.frame), "\(name) outside \(app.frame): \(control.frame)")
            }
        }
        shot("02 · Turn 4 payment, tested moves and intervals")
        tap("review.compare")
        XCTAssertTrue(element("review.comparisons").waitForExistence(timeout: 4))
        shot("02b · Alternative choices and paired intervals")
        tap("review.compare")
        tap("review.all")
        XCTAssertTrue(app.buttons["review.row.1"].waitForExistence(timeout: 6))
        shot("02c · All decisions, with original turns and trial wins")
        tap("review.row.1")
        XCTAssertTrue(element("review.position").label.localizedCaseInsensitiveContains("Move 2"))
        tap("review.all")
        let payment = app.buttons["review.row.27"].firstMatch
        for _ in 0..<4 where !payment.isHittable { app.swipeUp() }
        XCTAssertTrue(payment.isHittable)
        payment.tap()
        XCTAssertTrue(element("review.position").label.localizedCaseInsensitiveContains("Move 28"))
        tap("review.previous")
        XCTAssertFalse(element("review.position").label.localizedCaseInsensitiveContains("Move 28"))
        tap("review.next")
        XCTAssertTrue(element("review.position").label.localizedCaseInsensitiveContains("Move 28"))
        tap("review.info")
        XCTAssertTrue(element("review.method").waitForExistence(timeout: 5))
        shot("03 · Model, coverage and limits")
        tap("review.info")
        tap("review.watch")
        XCTAssertTrue(app.staticTexts["replay.position"].waitForExistence(timeout: 6))
        XCTAssertTrue(app.staticTexts["replay.position"].label.hasPrefix("Move 27 of "))
        XCTAssertFalse(app.buttons["replay.hand"].exists)
        XCTAssertTrue(app.buttons["replay.review"].waitForExistence(timeout: 6))
        XCTAssertTrue(app.buttons["replay.review"].label.contains("/48"))
        shot("04 · Exact position, human perspective")
        tap("replay.review")
        XCTAssertTrue(element("review.played").waitForExistence(timeout: 6))
        tap("review.practice")
        XCTAssertTrue(app.buttons["payment.submit"].waitForExistence(timeout: 8))
        XCTAssertFalse(app.buttons["payment.submit"].isEnabled)
        XCTAssertFalse(app.buttons["replay.review"].exists)
        tap("payment.card.4")
        tap("payment.submit")
        let result = app.staticTexts["practice.outcome"]
        XCTAssertTrue(result.waitForExistence(timeout: 12))
        XCTAssertEqual(result.label, "You lost")
        shot("05 · Alternate outcome, no stats counted")
        tap("retry.return")
        XCTAssertTrue(app.staticTexts["replay.position"].waitForExistence(timeout: 6))
        XCTAssertTrue(app.staticTexts["replay.position"].label.hasPrefix("Move 27 of "))
        tap("replay.close")
        XCTAssertTrue(app.staticTexts["postgame.winner"].waitForExistence(timeout: 5))
        XCTAssertEqual(app.staticTexts["postgame.winner"].label, official)
        tap("postgame.done")
        let row = app.buttons["stats.match"].firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 8))
        for _ in 0..<6 where !row.isHittable { app.swipeUp() }
        XCTAssertEqual(app.buttons.matching(identifier: "stats.match").count, 1)
        row.tap()
        let again = app.buttons["match.review"]
        XCTAssertTrue(again.waitForExistence(timeout: 8))
        for _ in 0..<4 where !again.isHittable { app.swipeUp() }
        again.tap()
        XCTAssertTrue(element("review.played").waitForExistence(timeout: 35))
        XCTAssertTrue(element("review.played").label.localizedCaseInsensitiveContains("Hotel"))
        shot("06 · Original payment restored from History")
        tap("review.close")
        XCTAssertTrue(again.waitForExistence(timeout: 8))
    }
}
