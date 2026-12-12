#if targetEnvironment(simulator)
import XCTest

/// Compare identical turns using isolated saves and real hand, chooser and bot payments.
final class CircuitPreviewUITests: XCTestCase {
    func testEverySlyDealTargetFitsTheLivePhoneDock() throws {
        guard UIDevice.current.userInterfaceIdiom == .phone else { throw XCTSkip("Landscape phone dock") }
        continueAfterFailure = false
        for seats in [4, 5] {
            let app = XCUIApplication()
            app.launchArguments = [
                "-seed", "11", "-storeDirectory", "uitest-\(UUID().uuidString)",
                "-clubTablePreview", "-slyDealPlayers", "\(seats)", "-botDelayMs", "60"
            ]
            app.launch()
            defer { app.terminate() }
            let elements = app.descendants(matching: .any)
            let sly = elements["hand.2"].firstMatch
            XCTAssertTrue(app.buttons["circuit.seat.p4"].waitForExistence(timeout: 20))
            XCTAssertTrue(sly.waitForExistence(timeout: 5))
            XCTAssertGreaterThan(app.frame.width, app.frame.height)
            func choose(_ index: Int) {
                elements["hand.\(index)"].firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.4, dy: 0.55)).tap()
            }
            choose(2)
            let ada = app.buttons["chooser.3"]
            XCTAssertTrue(ada.waitForExistence(timeout: 5))
            let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            shot.name = "Sly-Deal-\(seats)-seats"
            shot.lifetime = .keepAlways
            add(shot)
            for (index, label) in ["Bank as $3", "Use on Sterling", "Use on Brooklyn", "Use on Ada", "Use on Jordan"].prefix(seats).enumerated() {
                let button = app.buttons["chooser.\(index)"]
                XCTAssertTrue(button.label.contains(label), button.label)
                XCTAssertTrue(button.isHittable, "\(label) is outside the dock: \(button.frame)")
                XCTAssertGreaterThanOrEqual(button.frame.height, 43.99)
                XCTAssertGreaterThanOrEqual(button.frame.width, 43.99)
                XCTAssertLessThanOrEqual(button.frame.maxY, sly.frame.minY + 2)
            }
            // Replacing a preview cannot submit a play or steal the old target.
            choose(0)
            XCTAssertTrue(ada.waitForNonExistence(timeout: 5))
            XCTAssertTrue(app.buttons["chooser.1"].label.contains("Draw"))
            choose(2)
            XCTAssertTrue(ada.waitForExistence(timeout: 5))
            ada.tap()
            let prompt = elements.matching(NSPredicate(format: "label CONTAINS %@", "Take a property from Ada.")).firstMatch
            XCTAssertTrue(prompt.waitForExistence(timeout: 10))
            XCTAssertTrue(app.buttons["prompt.0"].isHittable)
            XCTAssertTrue(app.buttons["prompt.1"].isHittable)
            let labels = [app.buttons["prompt.0"].label, app.buttons["prompt.1"].label]
            XCTAssertTrue(labels.contains { $0.contains("Dark Blue") }, "\(labels)")
            XCTAssertTrue(labels.contains { $0.contains("Yellow") }, "\(labels)")
            let pick = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            pick.name = "Sly-Deal-\(seats)-Ada-properties"
            pick.lifetime = .keepAlways
            add(pick)
        }
    }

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
