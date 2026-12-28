import XCTest

final class GameFlowUITests: XCTestCase {
    private let app = XCUIApplication()

    private func tap(_ id: String) {
        let button = app.buttons[id].firstMatch
        XCTAssertTrue(button.waitForExistence(timeout: 15), id)
        button.tap()
    }

    private func capture(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    /// The turn clock in seconds, read from its label, such as "Turn time 0:05".
    private func clockSeconds() -> Int {
        let clock = app.descendants(matching: .any)["table.clock"].firstMatch
        XCTAssertTrue(clock.waitForExistence(timeout: 10))
        let time = clock.label.split(separator: " ").first { $0.contains(":") } ?? ""
        return time.split(separator: ":").reduce(0) { $0 * 60 + (Int($1) ?? 0) }
    }

    func testClockStopsWhilePaused() {
        continueAfterFailure = false
        app.launchArguments = ["-seed", "7", "-storeDirectory", "uitest-\(UUID().uuidString)"]
        app.launch()
        tap("home.playDeal")
        waitForPhoneTableToTurn(app)
        tap("action.draw")
        sleep(3)
        tap("table.menu")
        tap("Pause")
        let paused = clockSeconds()
        sleep(6)
        XCTAssertEqual(clockSeconds(), paused)
        app.terminate()
        app.launch()
        tap("home.continue")
        XCTAssertTrue(app.buttons["pause.resume"].waitForExistence(timeout: 10))
        XCTAssertEqual(clockSeconds(), paused)
        tap("pause.resume")
        XCTAssertLessThanOrEqual(clockSeconds(), paused + 3)
    }

    func testOpeningShowsTheTableWithCardBacks() {
        app.launchArguments = ["-seed", "7", "-previewOpening", "YES", "-storeDirectory", "uitest-\(UUID().uuidString)"]
        app.launch()
        tap("home.playDeal")
        XCTAssertTrue(app.descendants(matching: .any)["table.opening"].waitForExistence(timeout: 10))
        capture("20-opening")
    }

    /// Full-screen captures of the Undo bar and the restored game on the sideways table.
    func testGameSwitchScreens() {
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
        sleep(2)
        capture("A-undo")
        tap("switch.undo")
        XCTAssertTrue(app.buttons["action.pass"].waitForExistence(timeout: 10))
        waitForPhoneTableToTurn(app)
        sleep(2)
        capture("A-restored")
    }
}
