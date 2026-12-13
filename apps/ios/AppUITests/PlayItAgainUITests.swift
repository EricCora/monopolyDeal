import XCTest

/// A real, seeded, one-set game. No prebuilt state, injected choices or mocked bot moves.
final class PlayItAgainUITests: XCTestCase {
    func testDoubleRentForkKeepsOneOfficialWin() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = [
            "-seed", "3446", "-botDelayMs", "35", "-winSets", "1", "-autoplayGames", "1",
            "-autoplayBots", "YES", "-landscapeTable", "YES", "-route", "stats",
            "-storeDirectory", "uitest-\(UUID().uuidString)"
        ]
        app.launch()
        func shot(_ name: String) {
            let item = XCTAttachment(screenshot: app.screenshot())
            item.name = name
            item.lifetime = .keepAlways
            add(item)
        }
        func tap(_ id: String) {
            let button = app.buttons[id].firstMatch
            XCTAssertTrue(button.waitForExistence(timeout: 8), "Missing \(id)")
            button.tap()
        }
        func outcome(_ expected: String) {
            let result = app.staticTexts["practice.outcome"]
            XCTAssertTrue(result.waitForExistence(timeout: 12))
            XCTAssertEqual(result.label, expected)
            shot(expected)
        }
        XCTAssertTrue(app.buttons["postgame.replay"].waitForExistence(timeout: 55))
        let official = app.staticTexts["postgame.winner"].label
        shot("Original result")
        tap("postgame.replay")
        tap("replay.practice")
        XCTAssertTrue(app.staticTexts["practice.title"].waitForExistence(timeout: 8))
        XCTAssertEqual(app.staticTexts["practice.title"].label, "Double Rent · $2")
        shot("Play It Again")
        tap("practice.start")
        XCTAssertTrue(app.buttons["payment.submit"].waitForExistence(timeout: 8))
        XCTAssertFalse(app.buttons["payment.submit"].isEnabled)
        shot("Original payment decision")
        tap("payment.card.0") // The Hotel is in the bank.
        shot("Keep the Utility")
        tap("payment.submit")
        tap("action.draw")
        let debt = app.descendants(matching: .any).matching(
            NSPredicate(format: "identifier == 'hand.1' AND value == 'playable'")
        ).firstMatch
        XCTAssertTrue(debt.waitForExistence(timeout: 5))
        debt.tap()
        let collect = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'chooser.' AND label CONTAINS[c] 'Use on'")).firstMatch
        XCTAssertTrue(collect.waitForExistence(timeout: 6))
        shot("Collect the debt")
        collect.tap()
        outcome("You won")

        tap("practice.again")
        XCTAssertTrue(app.buttons["payment.submit"].waitForExistence(timeout: 8))
        XCTAssertFalse(app.buttons["payment.submit"].isEnabled)
        tap("payment.card.4") // Give up the Utility, completing the bot's set.
        shot("Give up the Utility")
        tap("payment.submit")
        outcome("You lost")
        tap("retry.return")
        XCTAssertTrue(app.staticTexts["replay.position"].waitForExistence(timeout: 5))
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
        let latest = app.descendants(matching: .any)["match.practice"]
        XCTAssertTrue(latest.waitForExistence(timeout: 8))
        XCTAssertTrue(latest.label.contains("You lost"))
        XCTAssertTrue(latest.label.contains("Double Rent"))
        shot("Original win with latest practice loss")
    }
}
