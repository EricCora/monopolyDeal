import XCTest

final class GameSwitchUITests: XCTestCase {
    private let app = XCUIApplication()

    private func tap(_ id: String) {
        let button = app.buttons[id].firstMatch
        XCTAssertTrue(button.waitForExistence(timeout: 15), id)
        button.tap()
    }

    private func capture(_ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    func testProtectGameAcrossLaunches() {
        continueAfterFailure = false
        app.launchArguments = ["-seed", "7", "-storeDirectory", "uitest-\(UUID().uuidString)"]
        app.launch()
        tap("home.playDeal")
        waitForPhoneTableToTurn(app)
        tap("action.draw")
        sleep(1)
        app.terminate()
        app.launch()
        tap("home.practice")
        tap("Classic, Easy")
        waitForPhoneTableToTurn(app)
        XCTAssertTrue(app.buttons["switch.undo"].waitForExistence(timeout: 5))
        capture("A-undo")
        tap("action.draw")
        tap("switch.undo")
        XCTAssertTrue(app.buttons["action.pass"].waitForExistence(timeout: 10))
        waitForPhoneTableToTurn(app)
        capture("A-restored")
        tap("table.menu")
        tap("Save Game")
        for _ in 0..<4 { tap("saves.new") }
        tap("Done")
        app.terminate()
        app.launch()
        tap("home.practice")
        tap("Classic, Easy")
        XCTAssertTrue(app.buttons["Keep Current Game"].waitForExistence(timeout: 10))
        capture("A-full")
        tap("Keep Current Game")
        tap("home.continue")
        XCTAssertTrue(app.buttons["action.pass"].waitForExistence(timeout: 10))
    }
}
