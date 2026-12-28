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
        try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .phone, "Landscape phone table")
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
}
#endif
