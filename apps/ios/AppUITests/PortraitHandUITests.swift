import XCTest

/// An upright iPhone can't show seven overlapped cards by name, so the hand scrolls instead.
final class PortraitHandUITests: XCTestCase {
    func testTheUprightHandShowsWholeCardsAndSwipingNeverPlaysOne() throws {
        try XCTSkipIf(UIDevice.current.userInterfaceIdiom == .pad, "An iPad fits the whole hand")
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-seed", "11", "-landscapeTable", "NO", "-botDelayMs", "30000",
                               "-storeDirectory", "uitest-\(UUID().uuidString)"]
        app.launch()
        let practice = app.buttons["home.practice"]
        XCTAssertTrue(practice.waitForExistence(timeout: 20))
        practice.tap()
        app.buttons["Classic, Easy"].firstMatch.tap()
        let cards = app.descendants(matching: .any)
        let draw = app.buttons["action.draw"]
        XCTAssertTrue(draw.waitForExistence(timeout: 20))
        XCTAssertTrue(cards["hand.4"].waitForExistence(timeout: 10))
        draw.tap()
        XCTAssertTrue(cards["hand.6"].waitForExistence(timeout: 10))

        // The draw comes into view, and no card covers its neighbour.
        let window = app.windows.firstMatch.frame
        let last = cards["hand.6"].firstMatch
        let shown = expectation(for: NSPredicate { _, _ in last.frame.maxX <= window.maxX + 1 }, evaluatedWith: nil)
        wait(for: [shown], timeout: 5)
        // Some faces have art that widens the reported frame, so measure between card centers
        // and take the narrowest frame as the real card width.
        let frames = (0...6).map { cards["hand.\($0)"].firstMatch.frame }
        let cardWidth = frames.map(\.width).min() ?? 0
        XCTAssertGreaterThan(cardWidth, 80)
        for (left, right) in zip(frames, frames.dropFirst()) {
            XCTAssertGreaterThan(right.midX - left.midX, cardWidth, "Cards overlap: \(left) and \(right)")
        }

        let first = cards["hand.0"].firstMatch
        let before = first.frame.minX
        last.coordinate(withNormalizedOffset: CGVector(dx: -1.5, dy: 0.5))
            .press(forDuration: 0.01, thenDragTo: last.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)))
        XCTAssertGreaterThan(first.frame.minX, before + 60, "A sideways swipe scrolls the hand")
        XCTAssertTrue(cards["hand.6"].exists, "A swipe never plays a card")

        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.lifetime = .keepAlways
        add(shot)
    }
}
