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

}
#endif
