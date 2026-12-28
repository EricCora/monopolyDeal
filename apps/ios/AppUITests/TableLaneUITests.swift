#if targetEnvironment(simulator)
import XCTest

/// The landscape table: own sets, turn wording, blocked cards, set glow and control sizes.
final class TableLaneUITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication()
    }

    override func tearDown() { app.terminate() }

    private func open(_ tableCase: String, _ extra: [String] = []) throws {
        app.terminate()
        app.launchArguments = [
            "-seed", "11", "-clubTablePreview", "-tableCase", tableCase, "-botDelayMs", "400",
            "-storeDirectory", "uitest-\(UUID().uuidString)",
        ] + extra
        app.launch()
        XCTAssertTrue(element("table.hand").waitForExistence(timeout: 20), tableCase)
        let turned = XCTNSPredicateExpectation(
            predicate: NSPredicate { [app] _, _ in app!.frame.width > app!.frame.height }, object: nil)
        XCTAssertEqual(XCTWaiter.wait(for: [turned], timeout: 10), .completed)
        Thread.sleep(forTimeInterval: 0.6)
    }

    private func element(_ identifier: String) -> XCUIElement {
        app.descendants(matching: .any)[identifier].firstMatch
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    private var deeds: XCUIElementQuery {
        app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'circuit.deed.p1.'"))
    }

    /// The safe area of an 874x402 pt iPhone held sideways.
    private let smallPhone = ["-tableFrame", "750x382"]

    func testEveryOwnSetStaysReadableOnAnIPhoneOf874By402Points() throws {
        try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .phone, "Landscape phone table")
        let large = ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
        for (colors, players, extra) in [(6, 2, []), (8, 5, []), (10, 2, []), (10, 5, large)] {
            let name = "sets-\(colors)-\(players)"
            try open(name, smallPhone + extra)
            shot("own-sets-874-\(colors)-colors-\(players)-players\(extra.isEmpty ? "" : "-large-text")")
            XCTAssertEqual(deeds.count, colors, name)
            let hand = element("table.hand").frame
            let header = app.buttons["table.status"].frame
            let dockLeft = app.buttons["action.pass"].frame.minX
            var rows = Set<Int>()
            for deed in deeds.allElementsBoundByIndex {
                let frame = deed.frame
                XCTAssertTrue(deed.isHittable, "\(name): \(deed.identifier) is hidden at \(frame)")
                XCTAssertGreaterThanOrEqual(frame.width, 55.9, "\(name): \(deed.identifier)")
                XCTAssertGreaterThanOrEqual(frame.height, 43.9, "\(name): \(deed.identifier)")
                XCTAssertLessThan(frame.maxX, dockLeft, "\(name): \(deed.identifier)")
                XCTAssertGreaterThanOrEqual(frame.minY, header.maxY, "\(name): \(deed.identifier)")
                XCTAssertLessThanOrEqual(frame.maxY, hand.minY + 1, "\(name): \(deed.identifier)")
                rows.insert(Int(frame.minY.rounded()))
            }
            XCTAssertEqual(rows.count, 2, "\(name): \(rows)")
        }
    }

    func testAShorterTableScrollsOneRowOfSets() throws {
        try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .phone, "Landscape phone table")
        try open("sets-10-2", ["-tableFrame", "750x340"])
        shot("own-sets-short-start")
        let all = deeds.allElementsBoundByIndex
        XCTAssertEqual(Set(all.map { Int($0.frame.minY.rounded()) }).count, 1)
        XCTAssertTrue(all.allSatisfy { $0.frame.width >= 55.9 })
        let last = all[all.count - 1]
        XCTAssertFalse(last.isHittable)
        element("circuit.deeds").swipeLeft()
        element("circuit.deeds").swipeLeft()
        XCTAssertTrue(last.isHittable)
        shot("own-sets-short-end")
    }

    func testTheDockCountsPlaysAndCardsStillToDiscard() throws {
        try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .phone, "Landscape phone table")
        try open("noplays")
        shot("dock-no-plays")
        XCTAssertTrue(app.staticTexts["No plays left"].firstMatch.exists)
        XCTAssertFalse(app.staticTexts["Choose a card"].exists)

        // Plays are spent but End Turn wasn't pressed, so the turn waits for it afterwards.
        try open("discard")
        shot("dock-discard")
        XCTAssertTrue(app.staticTexts["Discard 2"].waitForExistence(timeout: 5))

        // End Turn was pressed, so the last discard ends the turn.
        try open("ending")
        shot("dock-ending")
        XCTAssertTrue(app.staticTexts["Discard 2 more"].waitForExistence(timeout: 5))
        for _ in 0..<2 {
            element("hand.0").coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5)).tap()
            let discard = app.buttons["chooser.0"]
            XCTAssertTrue(discard.waitForExistence(timeout: 5))
            discard.tap()
        }
        XCTAssertTrue(app.staticTexts["Ada's turn"].waitForExistence(timeout: 5))
    }

    func testABlockedCardsMessageSitsBesideTheHand() throws {
        try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .phone, "Landscape phone table")
        try open("noplays")
        element("hand.0").coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5)).tap()
        let notice = element("table.notice")
        XCTAssertTrue(notice.waitForExistence(timeout: 3))
        shot("blocked-card")
        let hand = element("table.hand").frame
        XCTAssertLessThanOrEqual(notice.frame.maxY, hand.minY + 1)
        XCTAssertGreaterThanOrEqual(notice.frame.maxY, hand.minY - 20, "\(notice.frame) \(hand)")
    }

    func testCompletingASetLightsItsTileAndLeavesTheHeaderClear() throws {
        try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .phone, "Landscape phone table")
        try open("complete")
        element("hand.0").coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5)).tap()
        XCTAssertTrue(element("table.cardFeedback").waitForExistence(timeout: 4))
        // The badge leaves after 1.25 s, so measure one capture of the screen instead of
        // asking for each element in turn.
        let tree = try app.snapshot()
        shot("set-complete")
        let badge = try XCTUnwrap(find(tree) { $0.identifier == "table.cardFeedback" })
        let header = try XCTUnwrap(find(tree) { $0.identifier == "table.status" })
        let tile = try XCTUnwrap(find(tree) { $0.identifier.hasPrefix("circuit.deed.p1.") })
        XCTAssertGreaterThanOrEqual(badge.frame.minY, header.frame.maxY - 1, "\(badge.frame) covers \(header.frame)")
        XCTAssertFalse(badge.frame.intersects(tile.frame), "\(badge.frame) covers \(tile.frame)")
        XCTAssertEqual(tile.value as? String, "Just completed")
    }

    private func find(_ node: XCUIElementSnapshot, _ match: (XCUIElementSnapshot) -> Bool) -> XCUIElementSnapshot? {
        if match(node) { return node }
        for child in node.children {
            if let found = find(child, match) { return found }
        }
        return nil
    }

    func testSmallTableControlsAreAtLeast44Points() throws {
        try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .phone, "Landscape phone table")
        try open("sets-6-2")
        deeds.firstMatch.tap()
        let back = app.buttons["Back to table"]
        XCTAssertTrue(back.waitForExistence(timeout: 5))
        shot("lane-sheet")
        XCTAssertGreaterThanOrEqual(back.frame.height, 43.99)
    }

    func testAPlayedCardTravelsAndUndoBringsItBack() throws {
        try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .phone, "Landscape phone table")
        // Slowed so the copy can be measured on its way.
        try open("lastplay", ["-travelSeconds", "8"])
        let travelling = element("table.travel")
        XCTAssertFalse(travelling.exists, "Nothing moves until a card does")
        let start = element("hand.0").frame
        element("hand.0").coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5)).tap()
        XCTAssertTrue(travelling.waitForExistence(timeout: 2))
        shot("travel-play-1")
        let first = travelling.frame
        Thread.sleep(forTimeInterval: 1)
        shot("travel-play-2")
        XCTAssertLessThan(travelling.frame.midY, start.midY, "\(first) \(travelling.frame)")
        XCTAssertTrue(travelling.waitForNonExistence(timeout: 16))
        shot("travel-play-landed")

        app.buttons["action.undo"].tap()
        XCTAssertTrue(travelling.waitForExistence(timeout: 2))
        shot("travel-undo-1")
        Thread.sleep(forTimeInterval: 1)
        shot("travel-undo-2")
        XCTAssertTrue(travelling.waitForNonExistence(timeout: 16))
        XCTAssertTrue(element("hand.1").exists)
        shot("travel-undo-landed")
    }

    func testAPaymentFliesEachCard() throws {
        try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .phone, "Landscape phone table")
        try open("collect", ["-travelSeconds", "4"])
        element("hand.0").coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5)).tap()
        // The first choice banks the card; the charge is the second.
        let charge = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Use on'")).firstMatch
        XCTAssertTrue(charge.waitForExistence(timeout: 5))
        charge.tap()
        let travelling = app.descendants(matching: .any).matching(identifier: "table.travel")
        let paying = XCTNSPredicateExpectation(
            predicate: NSPredicate { _, _ in travelling.count >= 2 }, object: nil)
        XCTAssertEqual(XCTWaiter.wait(for: [paying], timeout: 15), .completed)
        shot("travel-payment-1")
        Thread.sleep(forTimeInterval: 1)
        shot("travel-payment-2")
        XCTAssertTrue(travelling.firstMatch.waitForNonExistence(timeout: 12))
        shot("travel-payment-landed")
    }

    private var handCards: XCUIElementQuery {
        app.descendants(matching: .any).matching(NSPredicate(format: "identifier MATCHES 'hand[.][0-9]+'"))
    }

    private func tapCard(_ index: Int) {
        element("hand.\(index)").coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5)).tap()
    }

    /// Nothing left in the air, each card of the hand shown once and reachable, and the bank to match.
    private func expectAtRest(hand: Int, bank: Int, _ step: String) {
        XCTAssertTrue(element("table.travel").waitForNonExistence(timeout: 12), step)
        Thread.sleep(forTimeInterval: 0.6)
        shot("rest-\(step)")
        XCTAssertEqual(handCards.count, hand, step)
        for card in handCards.allElementsBoundByIndex {
            XCTAssertTrue(card.isHittable, "\(step): \(card.identifier) \(card.frame)")
        }
        XCTAssertEqual(app.buttons["table.bank"].exists ? app.buttons["table.bank"].label : "Bank, 0 dollars",
                       "Bank, \(bank) dollar\(bank == 1 ? "" : "s")", step)
    }

    func testRapidPlaysUndoAndBackgroundingMidFlightLoseNoCard() throws {
        try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .phone, "Landscape phone table")
        try open("rapid", ["-travelSeconds", "4"])
        // Two plays while the first is still in the air.
        tapCard(0)
        Thread.sleep(forTimeInterval: 0.7)
        tapCard(0)
        XCTAssertTrue(element("table.travel").exists)
        expectAtRest(hand: 2, bank: 3, "rapid")

        // Undo, then undo again before the first card has landed.
        app.buttons["action.undo"].tap()
        app.buttons["action.undo"].tap()
        expectAtRest(hand: 4, bank: 0, "undo-twice")

        // Undo a card while it is still on its way out.
        tapCard(0)
        app.buttons["action.undo"].tap()
        expectAtRest(hand: 4, bank: 0, "undo-mid-flight")

        // Leave the app with a card in the air.
        tapCard(0)
        XCUIDevice.shared.press(.home)
        Thread.sleep(forTimeInterval: 2)
        app.activate()
        XCTAssertTrue(element("table.hand").waitForExistence(timeout: 10))
        let resume = app.buttons["Resume"]
        if resume.waitForExistence(timeout: 2) { resume.tap() }
        expectAtRest(hand: 3, bank: 1, "background")
        tapCard(0)
        expectAtRest(hand: 2, bank: 3, "play-after")
    }

    func testRealSpeedAndReducedEffectsTravelLeaveEveryCardInPlace() throws {
        try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .phone, "Landscape phone table")
        for reduced in ["NO", "YES"] {
            try open("rapid", ["-reducedEffects", reduced])
            Thread.sleep(forTimeInterval: 1)
            tapCard(0)
            Thread.sleep(forTimeInterval: 1.5)
            tapCard(0)
            tapCard(0)
            Thread.sleep(forTimeInterval: 1.5)
            app.buttons["action.undo"].tap()
            Thread.sleep(forTimeInterval: 1.5)
            shot("real-speed-reduced-\(reduced)")
            let hand = handCards.count
            XCTAssertTrue(hand == 2 || hand == 1, "\(reduced): \(hand)")
            for card in handCards.allElementsBoundByIndex {
                XCTAssertTrue(card.isHittable, "\(reduced): \(card.identifier)")
            }
        }
    }
}
#endif
