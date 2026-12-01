import XCTest

/// Walks the screens from the two-phone playtest: the timer, the log, banks, bots and the room between matches.
final class PlaytestRoundTests: XCTestCase {
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        app = XCUIApplication()
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    /// Taps where the control is right now. The turn clock can clear a prompt at any moment,
    /// and tapping the element itself would fail the test if it had just gone.
    private func tapWhereItIs(_ element: XCUIElement) {
        // Reading `frame` fails the test if the control has just gone; a snapshot throws instead,
        // and the next step looks again.
        guard let frame = try? element.snapshot().frame else { return }
        app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: frame.midX, dy: frame.midY)).tap()
    }

    private func firstPromptButton(_ firstUsable: ([String]) -> String?) -> String? {
        firstUsable([
            "confirm.play", "chooser.0", "action.draw", "payment.submit",
            "payment.auto", "counter.allow", "forced.give.0", "forced.take.0",
        ])
    }

    func testPaymentSubmitsAnExistingSelectionBeforeSelectingAgain() {
        let available = Set(["payment.auto", "payment.submit"])
        XCTAssertEqual(firstPromptButton { $0.first(where: available.contains) }, "payment.submit")
        XCTAssertEqual(firstPromptButton { $0.first(where: { $0 == "payment.auto" }) }, "payment.auto")
    }

    /// One move for this seat, if it has one, decided from one look at the screen (`ScreenLook`).
    private func playAStep() {
        let look = ScreenLook(app)
        if let id = firstPromptButton(look.firstButton) {
            tapWhereItIs(app.buttons[id])
            return
        }
        if let card = look.first(matching: "hand\\.[0-9]+", value: "playable") {
            // The hand can move as a remote update arrives. Resolve the chosen card again
            // so its previous screen coordinates cannot open a board card's inspector.
            let currentCard = app.descendants(matching: .any).matching(NSPredicate(
                format: "identifier == %@ AND value == 'playable'", card.identifier
            )).firstMatch
            if isSafelyHittable(currentCard) { currentCard.tap() }
            return
        }
        if let id = look.firstButton(["action.pass", "discard.0"]) { tapWhereItIs(app.buttons[id]) }
    }

    private func playUntil(_ done: XCUIElement, steps: Int) {
        for _ in 0..<steps {
            if done.exists { return }
            playAStep()
        }
    }

    func testLocalGameScreens() throws {
        app.launchArguments = ["-seed", "5", "-botDelayMs", "60", "-speedTurnSeconds", "600", "-storeDirectory", "uitest-\(UUID().uuidString)"]
        app.launch()
        let newGame = app.buttons["home.newGame"]
        XCTAssertTrue(newGame.waitForExistence(timeout: 20))
        newGame.tap()
        app.segmentedControls["setup.speed"].buttons["Speed"].tap()
        XCTAssertTrue(app.sliders["timer.slider"].waitForExistence(timeout: 3))
        app.sliders["timer.slider"].adjust(toNormalizedSliderPosition: 0)
        shot("setup-slider")
        let controller = app.buttons["setup.controller.1"]
        if controller.waitForExistence(timeout: 2) {
            controller.tap()
            app.buttons["Bot"].firstMatch.tap()
        }
        app.swipeUp()
        app.buttons["setup.start"].tap()
        XCTAssertTrue(app.descendants(matching: .any)["table.clock"].waitForExistence(timeout: 10))
        for _ in 0..<70 { playAStep() }
        shot("table")
        let bank = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Bank,'")).firstMatch
        if bank.exists {
            bank.tap()
            sleep(1)
            shot("my-bank")
            // The bank sheet fills the sideways iPhone screen, so there is nothing outside it to tap:
            // swipe it down, and look again, until it is gone (a tap at a fixed spot left it open, and the
            // game menu behind it unreachable, in the release check of 2026-12-01).
            let fan = app.descendants(matching: .any)["bank.fan"]
            for _ in 0..<3 where fan.exists {
                app.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.15))
                    .press(forDuration: 0.1, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.95)))
                let gone = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: fan)
                _ = XCTWaiter.wait(for: [gone], timeout: 3)
            }
            XCTAssertFalse(fan.exists, "The bank sheet should close")
        }
        // Answer whatever a bot's play left waiting (an Accept, a payment), as a player would before
        // looking at the log: with a response owed, the game menu didn't open (release check, 2026-12-01).
        let owed = ["counter.allow", "counter.jsn", "payment.auto", "payment.submit", "confirm.play", "chooser.0", "forced.give.0", "forced.take.0", "prompt.0"]
        for _ in 0..<8 where ScreenLook(app).firstButton(owed) != nil { playAStep() }
        let menu = app.buttons["table.menu"]
        let gameLog = app.buttons["Game Log"]
        menu.tap()
        // The first tap can land while a sheet is dismissing.
        if !gameLog.waitForExistence(timeout: 2) { menu.tap() }
        XCTAssertTrue(gameLog.waitForExistence(timeout: 5))
        gameLog.tap()
        XCTAssertTrue(app.segmentedControls["log.filter"].waitForExistence(timeout: 5))
        shot("game-log")
    }

    func testAMatchInTheHistoryOpensItsLogAndReplay() throws {
        app.launchArguments = ["-seed", "5", "-botDelayMs", "60", "-speedTurnSeconds", "1", "-winSets", "1", "-storeDirectory", "uitest-\(UUID().uuidString)"]
        app.launch()
        let newGame = app.buttons["home.newGame"]
        XCTAssertTrue(newGame.waitForExistence(timeout: 20))
        newGame.tap()
        app.segmentedControls["setup.speed"].buttons["Speed"].tap()
        app.buttons["setup.controller.1"].tap()
        app.buttons["Bot"].firstMatch.tap()
        app.swipeUp()
        app.buttons["setup.start"].tap()
        XCTAssertTrue(app.staticTexts["postgame.winner"].waitForExistence(timeout: 240))
        app.buttons["postgame.done"].tap()
        // Wait for the game cover to dismiss and for the iPhone to rotate back.
        // The navigation button can exist behind the cover before it can receive the tap.
        let back = app.navigationBars["New Game"].buttons["BackButton"]
        let ready = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
            guard !self.app.buttons["postgame.done"].exists, isSafelyHittable(back) else { return false }
            guard UIDevice.current.userInterfaceIdiom == .phone else { return true }
            guard let frame = try? self.app.windows.firstMatch.snapshot().frame else { return false }
            return frame.height > frame.width
        }, object: nil)
        XCTAssertEqual(XCTWaiter.wait(for: [ready], timeout: 5), .completed)
        back.tap()
        let stats = app.buttons["home.stats"]
        XCTAssertTrue(stats.waitForExistence(timeout: 5))
        stats.tap()
        sleep(1)
        shot("stats")
        let match = app.buttons["stats.match"].firstMatch
        for _ in 0..<6 where !match.isHittable { app.swipeUp() }
        shot("history")
        match.tap()
        XCTAssertTrue(app.buttons["match.replay"].waitForExistence(timeout: 5))
        sleep(1)
        shot("match-detail")
        app.buttons["match.replay"].tap()
        XCTAssertTrue(app.staticTexts["replay.position"].waitForExistence(timeout: 5))
        app.buttons["replay.play"].tap()
        let hand = app.buttons["replay.hand"]
        hand.tap()
        // The second seat is a bot, which draws a random name, so pick it by position.
        let secondPlayer = app.buttons["replay.hand.1"].firstMatch
        XCTAssertTrue(secondPlayer.waitForExistence(timeout: 5))
        let secondName = secondPlayer.label
        secondPlayer.tap()
        let showing = app.descendants(matching: .any).matching(NSPredicate(format: "identifier == 'replay.hand' AND label == %@", "Whose hand to show: \(secondName)")).firstMatch
        XCTAssertTrue(showing.waitForExistence(timeout: 5), "The replay should show \(secondName)'s hand")
        sleep(1)
        shot("replay-player-2")
        app.buttons["replay.log"].tap()
        sleep(1)
        shot("replay-log")
    }

    func testRoomWithABotAndTheLobbyBetweenMatches() throws {
        let server = try XCTUnwrap(ProcessInfo.processInfo.environment["DEAL_TEST_SERVER_URL"], "Set TEST_RUNNER_DEAL_TEST_SERVER_URL.")
        app.launchArguments = ["-serverURL", server, "-route", "online", "-storeDirectory", "uitest-\(UUID().uuidString)"]
        app.launch()
        let name = app.textFields["online.name"]
        XCTAssertTrue(name.waitForExistence(timeout: 20))
        name.tap()
        name.typeText("Eric")
        // The system's first-run keyboard tip can cover the screen.
        let tip = app.buttons["Continue"]
        if tip.waitForExistence(timeout: 1) { tip.tap() }
        app.buttons["online.host"].tap()
        let addBot = app.buttons["room.addBot"]
        for _ in 0..<8 where !addBot.isHittable { app.swipeUp() }
        XCTAssertTrue(addBot.waitForExistence(timeout: 20))
        addBot.tap()
        let difficulty = app.segmentedControls["room.botDifficulty"]
        XCTAssertTrue(difficulty.waitForExistence(timeout: 5))
        let hard = difficulty.buttons["Hard"]
        hard.tap()
        let selected = XCTNSPredicateExpectation(predicate: NSPredicate(format: "isSelected == true"), object: hard)
        XCTAssertEqual(XCTWaiter.wait(for: [selected], timeout: 5), .completed, "The bot should now play hard")
        shot("lobby-bot")
        // A short game: the Fast preset needs two sets.
        app.segmentedControls["room.preset"].buttons["Fast"].tap()
        let speed = app.switches["room.speed"]
        XCTAssertTrue(speed.waitForExistence(timeout: 3))
        // The preset's description changes height, so let the layout settle before aiming at the switch.
        sleep(2)
        for _ in 0..<4 where !speed.isHittable { app.swipeUp() }
        speed.coordinate(withNormalizedOffset: CGVector(dx: 0.93, dy: 0.5)).tap()
        if !app.sliders["timer.slider"].waitForExistence(timeout: 3) {
            speed.coordinate(withNormalizedOffset: CGVector(dx: 0.93, dy: 0.5)).tap()
        }
        XCTAssertTrue(app.sliders["timer.slider"].waitForExistence(timeout: 5))
        app.sliders["timer.slider"].adjust(toNormalizedSliderPosition: 1)
        sleep(1)
        shot("lobby-speed")
        for _ in 0..<4 where !app.buttons["room.ready"].isHittable { app.swipeUp() }
        app.buttons["room.ready"].tap()
        let start = app.buttons["room.start"]
        let enabled = NSPredicate(format: "isEnabled == true")
        expectation(for: enabled, evaluatedWith: start)
        waitForExpectations(timeout: 15)
        start.tap()
        XCTAssertTrue(app.buttons["table.menu"].waitForExistence(timeout: 15))
        sleep(2)
        shot("online-table")

        let finished = app.buttons["postgame.done"]
        for _ in 0..<1500 {
            if finished.exists { break }
            playAStep()
        }
        XCTAssertTrue(finished.waitForExistence(timeout: 60))
        shot("online-results")
        finished.tap()
        let startNext = app.buttons["room.start"]
        XCTAssertTrue(startNext.waitForExistence(timeout: 5))
        sleep(1)
        shot("lobby-between-matches")
        for _ in 0..<4 where !app.buttons["room.ready"].isHittable { app.swipeUp() }
        app.buttons["room.ready"].tap()
        expectation(for: enabled, evaluatedWith: startNext)
        waitForExpectations(timeout: 15)
        startNext.tap()
        XCTAssertTrue(app.buttons["table.menu"].waitForExistence(timeout: 15))
        sleep(1)
        shot("next-game")
    }
}
