#if targetEnvironment(simulator)
import XCTest

/// Compare identical turns using isolated saves and real hand, chooser and bot payments.
final class CircuitPreviewUITests: XCTestCase {
    func testDenseTable() throws {
        for palette in ["harbor", "carbon"] {
            XCTContext.runActivity(named: palette) { _ in
                let app = XCUIApplication()
                app.launchArguments = [
                    "-seed", "11", "-storeDirectory", "uitest-\(UUID().uuidString)",
                    "-circuitPalette", palette, "-clubTablePreview"
                ]
                app.launch()
                defer { app.terminate() }
                let capture: (String) -> Void = { name in
                    Thread.sleep(forTimeInterval: 0.65)
                    let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
                    attachment.name = "Circuit-\(palette)-\(name)"
                    attachment.lifetime = .keepAlways
                    self.add(attachment)
                }
                let phone = UIDevice.current.userInterfaceIdiom == .phone
                let seat = app.buttons[phone ? "circuit.seat.p5" : "Jordan's table"]
                guard seat.waitForExistence(timeout: 18) else {
                    capture("Launch")
                    return XCTFail("Five-player table missing")
                }
                let hand = app.descendants(matching: .any)
                XCTAssertTrue(hand["hand.6"].waitForExistence(timeout: 8))
                capture("Board")
                XCTAssertEqual(app.buttons["table.bank"].label, "Bank, 19 dollars")
                if phone {
                    XCTAssertTrue(app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'circuit.seat.'")).count == 4)
                    seat.tap()
                    let back = app.buttons["circuit.back"]
                    guard back.waitForExistence(timeout: 5) else { return XCTFail("Rival inspection missing") }
                    capture("Inspect")
                    XCTAssertEqual(app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'circuit.deed.p5.'")).count, 7)
                    back.tap()
                } else {
                    for name in ["Riley", "Morgan", "Avery", "Jordan"] {
                        XCTAssertTrue(app.buttons["\(name)'s table"].exists)
                    }
                }
                let choose: (Int, String) -> Bool = { index, name in
                    let card = hand["hand.\(index)"]
                    guard card.waitForExistence(timeout: 4) else { return false }
                    card.coordinate(withNormalizedOffset: CGVector(dx: 0.37, dy: 0.52)).tap()
                    let play = app.buttons["chooser.1"]
                    guard play.waitForExistence(timeout: 4) else { capture("Missing-\(name)"); return false }
                    capture(name)
                    XCTAssertTrue(app.buttons["chooser.0"].isHittable)
                    XCTAssertTrue(app.buttons["chooser.0"].label.contains("Bank"))
                    XCTAssertFalse(play.label.contains("Bank"))
                    play.tap()
                    return true
                }
                guard choose(4, "Double") else { return XCTFail("Double Rent play missing") }
                XCTAssertTrue(hand["hand.6"].waitForNonExistence(timeout: 5))
                guard choose(5, "Charge") else { return XCTFail("Red rent missing") }
                let paid = app.buttons.matching(NSPredicate(format: "identifier == 'table.bank' AND label == 'Bank, 35 dollars'")).firstMatch
                XCTAssertTrue(paid.waitForExistence(timeout: 25))
                capture("Paid")
            }
        }
    }
}
#endif
