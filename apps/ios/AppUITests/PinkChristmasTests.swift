#if targetEnvironment(simulator)
import XCTest

/// Select the pink table through Appearance, restart and deal a real No Mercy hand.
final class PinkChristmasTests: XCTestCase {
    func testPinkChristmasSurvivesRestartAndNoMercyDraw() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        let phone = UIDevice.current.userInterfaceIdiom == .phone
        app.launchArguments = ["-storeDirectory", "uitest-\(UUID().uuidString)", "-seed", "23", "-circuitMenus", "YES"]
        func tap(_ id: String) {
            let button = app.buttons[id].firstMatch
            XCTAssertTrue(button.waitForExistence(timeout: 20), id)
            XCTAssertTrue(button.isHittable, id)
            button.tap()
        }
        func capture(_ name: String) {
            let image = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            image.name = "PinkChristmas-\(name)"
            image.lifetime = .keepAlways
            add(image)
        }
        app.launch()
        defer { app.terminate() }
        tap(phone ? "home.appearance" : "home.settings")
        tap("appearance.style.christmas_pink")
        XCTAssertTrue(app.buttons["appearance.style.christmas_pink"].isSelected)
        XCTAssertTrue(app.buttons["appearance.back.classic_red"].isSelected)
        capture("Preview")
        app.terminate()
        app.launch()
        XCTAssertTrue(app.buttons["home.newGame"].waitForExistence(timeout: 25))
        if phone { XCTAssertTrue(app.buttons["home.appearance"].label.contains("Pink Christmas")) }
        Thread.sleep(forTimeInterval: 1.3)
        capture("Home")
        tap("home.practice")
        tap("No Mercy, Easy")
        XCTAssertTrue(app.buttons["action.draw"].waitForExistence(timeout: 20))
        waitForPhoneTableToTurn(app)
        tap("action.draw")
        let cards = app.descendants(matching: .any)
        XCTAssertTrue(cards["hand.6"].firstMatch.waitForExistence(timeout: 8))
        Thread.sleep(forTimeInterval: 1.2)
        let window = app.windows.firstMatch.frame.insetBy(dx: -1, dy: -1)
        for index in 0..<7 {
            let card = cards["hand.\(index)"].firstMatch
            XCTAssertTrue(card.isHittable)
            XCTAssertTrue(window.contains(card.frame), "Card \(index) is clipped")
            XCTAssertFalse(card.label.isEmpty)
        }
        XCTAssertTrue(app.buttons["action.pass"].isHittable)
        capture("NoMercy")
    }
}
#endif
