import XCTest

/// A real three-player replay on a phone held sideways, paused where Retry This Turn shows.
/// The controls, both rivals, your sets and your hand all have to fit in the height.
final class ReplayLayoutUITests: XCTestCase {
    func testANoMercyReplayFitsSideways() throws {
        try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .phone, "Landscape phone table")
        try check("large-phone", ["-autoplayVariant", "no_mercy"])
    }

    func testAReplayFitsSidewaysOnASmallerPhone() throws {
        try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .phone, "Landscape phone table")
        // The safe area of an 874x402 pt iPhone held sideways.
        try check("small-phone", ["-tableFrame", "750x382"], height: 382)
    }

    private func check(_ name: String, _ extra: [String], height: CGFloat? = nil) throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = [
            "-seed", "40", "-botDelayMs", "25", "-autoplayGames", "1", "-autoplayBots", "YES",
            "-autoplayPlayers", "3", "-landscapeTable", "YES", "-storeDirectory", "uitest-\(UUID().uuidString)"
        ] + extra
        app.launch()
        defer { app.terminate() }
        let replay = app.buttons["postgame.replay"]
        XCTAssertTrue(replay.waitForExistence(timeout: 90), name)
        replay.tap()
        let slider = app.sliders["replay.slider"]
        XCTAssertTrue(slider.waitForExistence(timeout: 8), name)
        // Seeking pauses the replay. Then step to the player's own turn, with cards in hand and on the table.
        slider.coordinate(withNormalizedOffset: CGVector(dx: 0.02, dy: 0.5))
            .press(forDuration: 0.1, thenDragTo: slider.coordinate(withNormalizedOffset: CGVector(dx: 0.35, dy: 0.5)),
                   withVelocity: .slow, thenHoldForDuration: 0.3)
        let retry = app.buttons["replay.retry"]
        let next = app.buttons["Next move"]
        var screen = try Screen(app)
        for _ in 0..<60 where !(screen.retry != nil && screen.hand.count > 1 && screen.sets.count > 1) {
            next.tap()
            screen = try Screen(app)
        }
        Thread.sleep(forTimeInterval: 0.8)
        screen = try Screen(app)

        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = "replay-retry-\(name)"
        shot.lifetime = .keepAlways
        add(shot)

        let button = try XCTUnwrap(screen.retry, "\(name): no turn to retry with cards out")
        XCTAssertGreaterThan(screen.hand.count, 1, name)
        XCTAssertGreaterThan(screen.sets.count, 1, name)
        let top = try XCTUnwrap(screen.close).minY
        let bottom = height.map { top - 6 + $0 } ?? app.frame.maxY
        let frames = "\(name): bottom \(bottom) \(screen)"
        print(frames)
        assertFits(screen, bottom: bottom, frames)
        XCTAssertTrue(retry.isHittable, frames)
        XCTAssertGreaterThanOrEqual(button.height, 43.9, frames)
        XCTAssertGreaterThanOrEqual(screen.slider.width, 120, "The slider is too short to use. \(frames)")
        XCTAssertFalse(button.intersects(screen.position), "Retry covers the move count. \(frames)")

        // The end of the game has the tallest sets.
        let width = screen.slider.width
        let move = app.staticTexts["replay.position"]
        let last = try XCTUnwrap(move.label.split(separator: " ").last.flatMap { Int($0) }, move.label)
        // A busy Mac can drop the rest of a drag while the table redraws, so carry on from where it stopped.
        for _ in 0..<6 where move.label != "Move \(last) of \(last)" {
            let index = try XCTUnwrap(move.label.split(separator: " ").dropFirst().first.flatMap { Double($0) }, move.label)
            // Only the thumb can be dragged. It's 37 pt wide and stays inside the track.
            let thumb = 18.5 + (slider.frame.width - 37) * index / Double(last)
            slider.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0.5)).withOffset(CGVector(dx: thumb, dy: 0))
                .press(forDuration: 0.2, thenDragTo: slider.coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 0.5)),
                       withVelocity: .slow, thenHoldForDuration: 0.4)
        }
        XCTAssertEqual(move.label, "Move \(last) of \(last)", "\(name): the replay never reached the end")
        Thread.sleep(forTimeInterval: 0.8)
        screen = try Screen(app)
        let end = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        end.name = "replay-end-\(name)"
        end.lifetime = .keepAlways
        add(end)
        XCTAssertNil(screen.retry, "\(name): a finished game has no turn to retry")
        // The move count can gain a digit, but the button must hold its place.
        XCTAssertEqual(screen.slider.width, width, accuracy: 16, "\(name): the slider changed length mid-drag")
        XCTAssertGreaterThan(screen.sets.count, 1, name)
        assertFits(screen, bottom: bottom, "\(name) at the end: \(screen)")
    }

    private func assertFits(_ screen: Screen, bottom: CGFloat, _ frames: String) {
        XCTAssertLessThanOrEqual(screen.sets.map(\.maxY).max()!, screen.board.maxY, "Set counts spill out of the table. \(frames)")
        // A hand can be empty at the end.
        guard let handTop = screen.hand.map(\.minY).min(), let handBottom = screen.hand.map(\.maxY).max() else { return }
        XCTAssertLessThanOrEqual(handBottom, bottom, "The hand runs off the screen. \(frames)")
        XCTAssertLessThanOrEqual(screen.board.maxY, handTop + 1, "The table runs into the hand. \(frames)")
    }

    /// Every frame from one snapshot. The finished game stays on screen behind its replay, so
    /// only the last hand counts, and only set counts inside the replay's own table.
    private struct Screen {
        var retry: CGRect?
        var close: CGRect?
        var slider = CGRect.zero
        var position = CGRect.zero
        var board = CGRect.zero
        var hand: [CGRect] = []
        /// The score in the table's header, then a count under each set.
        var sets: [CGRect] = []

        init(_ app: XCUIApplication) throws { visit(try app.snapshot(), inBoard: false) }

        private mutating func visit(_ element: any XCUIElementSnapshot, inBoard: Bool) {
            var inBoard = inBoard
            switch element.identifier {
            case "replay.retry": retry = element.isEnabled ? element.frame : nil
            case "replay.close": close = element.frame
            case "replay.slider": slider = element.frame
            case "replay.position": position = element.frame
            case "table.hand": hand = []
            case "table.board":
                board = element.frame
                inBoard = true
            case let id where id.hasPrefix("hand."): hand.append(element.frame)
            default: break
            }
            if inBoard, element.elementType == .staticText,
               element.label == "Complete" || element.label.range(of: "^[0-9]/[0-9]$", options: .regularExpression) != nil {
                sets.append(element.frame)
            }
            for child in element.children { visit(child, inBoard: inBoard) }
        }
    }
}
