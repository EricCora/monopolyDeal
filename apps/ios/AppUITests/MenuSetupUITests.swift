import XCTest

/// New Game's seat rows: "Human" stays on one line beside the name.
final class MenuSetupUITests: XCTestCase {
    func testHumanStaysOnOneLineAtEveryTextSize() {
        continueAfterFailure = true
        for size in ["UICTContentSizeCategoryL", "UICTContentSizeCategoryXXXL", "UICTContentSizeCategoryAccessibilityXXXL"] {
            let app = XCUIApplication()
            app.launchArguments = ["-storeDirectory", "uitest-\(UUID().uuidString)", "-route", "setup",
                                   "-UIPreferredContentSizeCategoryName", size]
            app.launch()
            let controller = app.buttons["setup.controller.0"]
            XCTAssertTrue(controller.waitForExistence(timeout: 20), size)
            // One line is far wider than it is tall. "Hu-" over "man" is nearly square.
            XCTAssertGreaterThan(controller.frame.width, controller.frame.height * 1.6,
                                 "\(size): Human wrapped, \(controller.frame.size)")
            let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            shot.name = "setup-\(size)"
            shot.lifetime = .keepAlways
            add(shot)
            app.terminate()
        }
    }
}
