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
                func capture(_ name: String) {
                    Thread.sleep(forTimeInterval: 0.65)
                    let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
                    attachment.name = "Circuit-\(palette)-\(name)"
                    attachment.lifetime = .keepAlways
                    add(attachment)
                }
                let seat = app.buttons["club.seat.p5"]
                guard seat.waitForExistence(timeout: 18) else {
                    capture("Launch")
                    return XCTFail("Five-player table missing")
                }
                let hand = app.descendants(matching: .any)
                XCTAssertTrue(hand["hand.6"].waitForExistence(timeout: 8))
                capture("Board")
                XCTAssertTrue(app.buttons["club.bank.19"].exists)
                XCTAssertTrue(app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'club.seat.'")).count == 4)
                seat.tap()
                let back = app.buttons["club.back"]
                guard back.waitForExistence(timeout: 5) else { return XCTFail("Rival inspection missing") }
                capture("Inspect")
                XCTAssertEqual(app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'club.deed.p5.'")).count, 7)
                back.tap()
                func choose(_ index: Int, name: String) -> Bool {
                    let card = hand["hand.\(index)"]
                    guard card.waitForExistence(timeout: 4) else { return false }
                    card.coordinate(withNormalizedOffset: CGVector(dx: 0.37, dy: 0.52)).tap()
                    let play = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'club.play.'")).firstMatch
                    guard play.waitForExistence(timeout: 4) else { capture("Missing-\(name)"); return false }
                    capture(name)
                    XCTAssertTrue(app.buttons["club.bankAction"].isHittable)
                    play.tap()
                    return true
                }
                guard choose(4, name: "Double") else { return XCTFail("Double Rent play missing") }
                XCTAssertTrue(hand["hand.6"].waitForNonExistence(timeout: 5))
                guard choose(5, name: "Charge") else { return XCTFail("Red rent missing") }
                XCTAssertTrue(app.buttons["club.bank.35"].waitForExistence(timeout: 25))
                capture("Paid")
            }
        }
    }
}
#endif
