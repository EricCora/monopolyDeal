import XCTest

final class TableSchoolUITests: XCTestCase {
    private func openSchool() -> XCUIApplication {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-storeDirectory", "uitest-\(UUID().uuidString)"]
        app.launch()
        let school = app.buttons["home.school"]
        XCTAssertTrue(school.waitForExistence(timeout: 10))
        if !school.isHittable { app.swipeUp() }
        school.tap()
        return app
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    func testRentPaymentAndRetry() {
        let app = openSchool()
        app.buttons["school.rent"].tap()
        let pay = app.buttons["payment.submit"]
        XCTAssertTrue(pay.waitForExistence(timeout: 10))
        if UIDevice.current.userInterfaceIdiom == .phone {
            XCTAssertGreaterThan(app.frame.width, app.frame.height)
        }
        XCTAssertFalse(pay.isEnabled)
        shot("School rent decision")
        app.buttons["payment.card.1"].tap()
        pay.tap()
        let why = app.staticTexts["school.why"]
        XCTAssertTrue(why.waitForExistence(timeout: 5))
        XCTAssertTrue(why.label.contains("broke your complete set"))

        app.buttons["school.retry"].tap()
        XCTAssertTrue(pay.waitForExistence(timeout: 5))
        XCTAssertFalse(pay.isEnabled)
        app.buttons["payment.card.0"].tap()
        pay.tap()
        XCTAssertTrue(why.waitForExistence(timeout: 5))
        XCTAssertTrue(why.label.contains("Your bank covered the rent"))
        shot("School rent result")
    }

    func testSpendOrSaveJustSayNo() {
        let app = openSchool()
        app.buttons["school.justSayNo"].tap()
        let counter = app.buttons["counter.jsn"]
        XCTAssertTrue(counter.waitForExistence(timeout: 10))
        shot("School Just Say No decision")
        counter.tap()

        let why = app.staticTexts["school.why"]
        XCTAssertTrue(why.waitForExistence(timeout: 5))
        XCTAssertTrue(why.label.contains("Deal Breaker took your complete Brown set"))

        app.buttons["school.retry"].tap()
        XCTAssertTrue(counter.waitForExistence(timeout: 5))
        app.buttons["counter.allow"].tap()
        XCTAssertTrue(why.waitForExistence(timeout: 5))
        XCTAssertTrue(why.label.contains("It stopped Deal Breaker"))
        shot("School Just Say No result")
    }
}
