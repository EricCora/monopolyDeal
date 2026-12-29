import XCTest

/// Plays real games through the screen, tapping what a player would tap. The launch
/// arguments fix the deal, shorten the bot's pause and use a throwaway save folder.
final class GameplayUITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        app = XCUIApplication()
    }

    private func launch(seed: Int, winSets: Int? = nil) {
        var arguments = ["-seed", "\(seed)", "-botDelayMs", "60", "-storeDirectory", "uitest-\(UUID().uuidString)"]
        if let winSets { arguments += ["-winSets", "\(winSets)"] }
        app.launchArguments = arguments
        app.launch()
    }

    /// Plays every move a player would, until someone wins. Each step decides from one look at the
    /// screen (`ScreenLook`) and then taps that control as before.
    private func playToFinish(maxSteps: Int = 900) throws {
        let started = Date.now
        var steps = 0
        defer { print("playToFinish: \(steps) steps in \(Int(Date.now.timeIntervalSince(started))) s") }
        for _ in 0..<maxSteps {
            steps += 1
            let look = ScreenLook(app)
            if look.exists("postgame.winner") { return }
            if let id = look.firstButton(["confirm.play", "chooser.0", "action.draw", "payment.auto"]) {
                app.buttons[id].tap()
                if id == "payment.auto" {
                    let submit = app.buttons["payment.submit"]
                    if submit.waitForExistence(timeout: 2) { submit.tap() }
                }
                continue
            }
            if let id = look.firstButton(["payment.submit", "counter.jsn", "counter.allow", "forced.give.0", "forced.take.0", "prompt.0"]) {
                app.buttons[id].tap()
                continue
            }
            // Play a card if one is playable, otherwise end the turn.
            if look.first(matching: "hand\\.[0-9]+", value: "playable") != nil {
                app.descendants(matching: .any).matching(NSPredicate(format: "identifier MATCHES 'hand\\\\.[0-9]+' AND value == 'playable'")).firstMatch.tap()
                continue
            }
            if let id = look.firstButton(["action.pass"]) {
                app.buttons[id].tap()
                continue
            }
            // The bot is thinking.
            Thread.sleep(forTimeInterval: 0.2)
        }
        XCTAssertTrue(app.staticTexts["postgame.winner"].exists, "The game didn't finish within \(maxSteps) steps")
    }

    private func startPractice(_ option: String) {
        let practice = app.buttons["home.practice"]
        XCTAssertTrue(practice.waitForExistence(timeout: 20))
        practice.tap()
        // The dialog can expose its button more than once, so take the first match.
        let button = app.buttons[option].firstMatch
        XCTAssertTrue(button.waitForExistence(timeout: 5))
        button.tap()
        XCTAssertTrue(app.buttons["action.draw"].waitForExistence(timeout: 10))
        waitForPhoneTableToTurn(app)
    }

    func testUndoTargetAndBotTurn() {
        app.launchArguments = ["-seed", "11", "-botDelayMs", "3000", "-storeDirectory", "uitest-\(UUID().uuidString)"]
        app.launch()
        startPractice("Classic, Easy")
        let draw = app.buttons["action.draw"]
        draw.tap()
        let undo = app.buttons["action.undo"]
        XCTAssertTrue(undo.waitForExistence(timeout: 5))
        let pass = app.buttons["action.pass"]
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = "undo-dock"
        shot.lifetime = .keepAlways
        add(shot)
        for button in [undo, app.buttons["action.reset"]] {
            XCTAssertGreaterThanOrEqual(button.frame.width, 44)
            XCTAssertGreaterThanOrEqual(button.frame.height, 44)
            if UIDevice.current.userInterfaceIdiom == .pad {
                // iPad sets them beside End Turn instead of above it.
                XCTAssertGreaterThanOrEqual(pass.frame.minX - button.frame.maxX, 10)
            } else {
                XCTAssertGreaterThanOrEqual(pass.frame.minY - button.frame.maxY, 10)
            }
        }
        undo.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
            .withOffset(CGVector(dx: 0, dy: 15)).tap()
        XCTAssertTrue(draw.waitForExistence(timeout: 2))
        draw.tap()
        pass.tap()
        // After the bot draws, its next decision is still three seconds away.
        sleep(4)
        for id in ["action.undo", "action.reset", "action.coach"] {
            XCTAssertFalse(app.buttons[id].exists)
        }
    }

    func testBotWinShowsLastSetBeforeDefeat() {
        // The bot draws and plays both Dark Blue properties on its first turn.
        launch(seed: 116, winSets: 1)
        startPractice("Classic, Easy")
        app.buttons["action.draw"].tap()
        app.buttons["action.pass"].tap()
        let reveal = app.descendants(matching: .any)["winningPlay.reveal"]
        XCTAssertTrue(reveal.waitForExistence(timeout: 6))
        // VoiceOver combines the headline with the changing score.
        let headline = reveal.label.prefix { $0 != "," && !$0.isNewline && !$0.isNumber }
        XCTAssertEqual(String(headline).trimmingCharacters(in: .whitespaces), "House Bot wins")
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = "bot-winning-set"
        shot.lifetime = .keepAlways
        add(shot)
        XCTAssertTrue(app.staticTexts["postgame.winner"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["postgame.winner"].label.contains("House Bot"))
    }

    /// On the sideways iPhone table the hand runs off the bottom edge, but only the rules
    /// line under each card's name may go, so the names stay readable.
    func testHandCardNamesStayOnScreen() throws {
        guard UIDevice.current.userInterfaceIdiom == .phone else { throw XCTSkip("Only the iPhone table turns sideways") }
        launch(seed: 11)
        startPractice("Classic, Easy")
        // Check the full hand after drawing, including the outer cards that tilt and drop.
        XCTAssertTrue(app.descendants(matching: .any)["hand.4"].waitForExistence(timeout: 10))
        app.buttons["action.draw"].tap()
        XCTAssertTrue(app.descendants(matching: .any)["hand.6"].waitForExistence(timeout: 5))
        sleep(1)
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = "landscape-hand"
        attachment.lifetime = .keepAlways
        add(attachment)
        let screen = app.windows.firstMatch.frame
        for index in 0..<7 {
            let card = app.descendants(matching: .any)["hand.\(index)"]
            XCTAssertTrue(card.exists)
            XCTAssertLessThanOrEqual(card.frame.maxY, screen.maxY + 1, "Hand card \(index) extends below the landscape window")
        }
        XCTAssertTrue(app.buttons["action.pass"].isHittable)
    }

    /// The iPhone table opens upright and then turns sideways. The old upright layout must not
    /// show while it turns. Debug builds mark the table if it did, since the flash is too quick to
    /// catch by reading the screen.
    func testPhoneTableNeverShowsTheUprightLayoutWhileTurning() throws {
        guard UIDevice.current.userInterfaceIdiom == .phone else { throw XCTSkip("Only the iPhone table turns sideways") }
        launch(seed: 11)
        startPractice("Classic, Easy")
        XCTAssertFalse(app.descendants(matching: .any)["debug.uprightBeforeTurn"].exists, "The upright table showed before the phone turned sideways")
    }

    func testClassicGamePlaysToAWinner() throws {
        launch(seed: 11, winSets: 2)
        startPractice("Classic, Easy")
        try playToFinish()
        XCTAssertTrue(app.buttons["postgame.primary"].exists)
    }

    func testNoMercyGamePlaysToAWinner() throws {
        launch(seed: 23)
        startPractice("No Mercy, Easy")
        try playToFinish(maxSteps: 1500)
    }

    func testPassAndPlayHidesHandsUntilRevealed() throws {
        launch(seed: 5)
        let newGame = app.buttons["home.newGame"]
        XCTAssertTrue(newGame.waitForExistence(timeout: 20))
        newGame.tap()
        app.buttons["setup.start"].tap()
        let reveal = app.buttons["shield.reveal"]
        XCTAssertTrue(reveal.waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["action.draw"].isHittable)
        reveal.tap()
        let draw = app.buttons["action.draw"]
        XCTAssertTrue(draw.waitForExistence(timeout: 5))
        waitForPhoneTableToTurn(app)
        draw.tap()
        let pass = app.buttons["action.pass"]
        XCTAssertTrue(pass.waitForExistence(timeout: 5))

        app.buttons["table.menu"].tap()
        let settings = app.buttons["table.settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 5))
        settings.tap()
        let done = app.buttons["table.settings.done"]
        XCTAssertTrue(done.waitForExistence(timeout: 5))

        let effects = app.switches["settings.reducedEffects"]
        XCTAssertTrue(effects.waitForExistence(timeout: 5))
        XCTAssertTrue(effects.isHittable, "Reduce Effects should be visible without scrolling in match Settings.")
        let previous = try XCTUnwrap(effects.value as? String)
        // SwiftUI exposes the whole Form row as the switch's frame. Tap the
        // actual trailing control, not the center of a wide iPad row.
        let switchControl = effects.coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 0.5))
            .withOffset(CGVector(dx: -24, dy: 0))
        switchControl.tap()
        let changed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value != %@", previous), object: effects)
        XCTAssertEqual(XCTWaiter.wait(for: [changed], timeout: 3), .completed)
        let settingsShot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        settingsShot.name = "In-match Settings"
        settingsShot.lifetime = .keepAlways
        add(settingsShot)
        done.tap()

        // Closing settings keeps the current draw and lets the same player end their turn.
        XCTAssertTrue(pass.waitForExistence(timeout: 5))
        XCTAssertFalse(draw.exists)
        XCTAssertFalse(reveal.exists)
        let resumedShot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        resumedShot.name = "Same turn after closing Settings"
        resumedShot.lifetime = .keepAlways
        add(resumedShot)
        pass.tap()
        // The turn may require a discard first; either way the next player sees a shield.
        XCTAssertTrue(reveal.waitForExistence(timeout: 5) || app.buttons["chooser.0"].exists)
    }

    func testSavedGameSurvivesRelaunch() throws {
        let folder = "uitest-\(UUID().uuidString)"
        app.launchArguments = ["-seed", "7", "-storeDirectory", folder]
        app.launch()
        startPractice("Classic, Easy")
        app.buttons["action.draw"].tap()
        sleep(1)
        app.terminate()
        app.launch()
        XCTAssertTrue(app.buttons["home.continue"].waitForExistence(timeout: 20))
        app.buttons["home.continue"].tap()
        XCTAssertTrue(app.buttons["action.pass"].waitForExistence(timeout: 5))
    }

    /// A new install is dealt today's daily hand, and home then shows that table.
    func testTodaysHandStartsTheDailyAndHomeShowsTheTable() throws {
        let folder = "uitest-\(UUID().uuidString)"
        app.launchArguments = ["-storeDirectory", folder]
        app.launch()
        let play = app.buttons["home.playDeal"]
        XCTAssertTrue(play.waitForExistence(timeout: 20))
        play.tap()
        XCTAssertTrue(app.buttons["action.draw"].waitForExistence(timeout: 10))
        waitForPhoneTableToTurn(app)
        app.buttons["action.draw"].tap()
        sleep(1)
        app.terminate()
        app.launch()
        XCTAssertTrue(app.buttons["home.continue"].waitForExistence(timeout: 20))
        XCTAssertTrue(app.descendants(matching: .any)["home.seat"].firstMatch.exists, "Home should show the table in progress")
        XCTAssertFalse(app.buttons["home.playDeal"].exists, "The game in progress replaces today's hand")
    }

    /// Reported from the app: home showed a game in progress, but its Saved Games list opened empty.
    func testSavedGamesListsTheGameInProgress() throws {
        let folder = "uitest-\(UUID().uuidString)"
        app.launchArguments = ["-seed", "7", "-storeDirectory", folder]
        app.launch()
        startPractice("Classic, Easy")
        app.buttons["action.draw"].tap()
        sleep(1)
        app.terminate()
        app.launch()
        let saved = app.buttons["home.saved"]
        XCTAssertTrue(saved.waitForExistence(timeout: 20))
        XCTAssertTrue(app.buttons["home.continue"].exists)
        saved.tap()
        let resume = app.buttons["saves.inProgress"]
        XCTAssertTrue(resume.waitForExistence(timeout: 5))
        resume.tap()
        let pass = app.buttons["action.pass"]
        XCTAssertTrue(pass.waitForExistence(timeout: 5))
        // The resumed game keeps going: the bot takes its turn and play comes back to you,
        // either as your next draw or as a response to the card the bot just played.
        pass.tap()
        let yourMove = app.buttons.matching(NSPredicate(format: "identifier IN %@", ["action.draw", "counter.allow"])).firstMatch
        XCTAssertTrue(yourMove.waitForExistence(timeout: 45), "The game froze after resuming from Saved Games")
    }

    /// Saves delete straight away with a swipe or the row menu, and Undo puts them back.
    func testDeletingSavesNeedsNoDialogAndUndoBringsThemBack() throws {
        let folder = "uitest-\(UUID().uuidString)"
        app.launchArguments = ["-seed", "11", "-botDelayMs", "60", "-storeDirectory", folder]
        app.launch()
        startPractice("Classic, Easy")
        // A move makes the app autosave, so there's a game in progress to delete as well.
        app.buttons["action.draw"].tap()
        XCTAssertTrue(app.buttons["action.pass"].waitForExistence(timeout: 5))
        app.buttons["table.menu"].tap()
        app.buttons["Save Game"].tap()
        let saveNew = app.buttons["saves.new"]
        XCTAssertTrue(saveNew.waitForExistence(timeout: 5))
        saveNew.tap()
        app.buttons["Done"].tap()
        sleep(1)
        app.terminate()
        app.launch()

        let saved = app.buttons["home.saved"]
        XCTAssertTrue(saved.waitForExistence(timeout: 20))
        XCTAssertTrue(app.buttons["home.continue"].exists)
        saved.tap()
        let slot = app.descendants(matching: .any)["saves.slot"].firstMatch
        XCTAssertTrue(slot.waitForExistence(timeout: 5))

        // A full swipe deletes; a shorter one reveals Delete to tap.
        slot.swipeLeft(velocity: .fast)
        if slot.exists, app.buttons["Delete"].firstMatch.waitForExistence(timeout: 2) {
            app.buttons["Delete"].firstMatch.tap()
        }
        let undo = app.buttons["saves.undo"]
        XCTAssertTrue(undo.waitForExistence(timeout: 5), "Deleting should offer Undo")
        XCTAssertFalse(app.alerts.firstMatch.exists, "Deleting should not ask first")
        XCTAssertFalse(slot.exists)
        undo.tap()
        XCTAssertTrue(slot.waitForExistence(timeout: 5), "Undo should bring the slot back")

        // The game in progress deletes from its menu, and Resume goes with it.
        app.buttons["saves.inProgress.more"].tap()
        app.buttons["Delete"].firstMatch.tap()
        XCTAssertTrue(undo.waitForExistence(timeout: 5))
        XCTAssertFalse(app.descendants(matching: .any)["saves.inProgressRow"].exists)
        app.navigationBars.buttons.element(boundBy: 0).tap()
        XCTAssertTrue(app.buttons["home.practice"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["home.continue"].exists, "Resume should go with the deleted game")
    }

    func testCircuitLastPlayPlacesDarkBlueDirectly() throws {
        guard UIDevice.current.userInterfaceIdiom == .phone else { throw XCTSkip("Circuit is a landscape phone layout") }
        checkLastDarkBluePlay(fromPreview: false)
    }

    func testCircuitLastPlayPlacesDarkBlueFromAnotherPreview() throws {
        guard UIDevice.current.userInterfaceIdiom == .phone else { throw XCTSkip("Circuit is a landscape phone layout") }
        checkLastDarkBluePlay(fromPreview: true)
    }

    private func checkLastDarkBluePlay(fromPreview: Bool) {
        launch(seed: 35)
        startPractice("Classic, Easy")
        app.buttons["action.draw"].tap()
        let elements = app.descendants(matching: .any)
        let tapCard: (Int) -> Void = { index in
            let card = elements["hand.\(index)"]
            XCTAssertTrue(card.waitForExistence(timeout: 5))
            card.coordinate(withNormalizedOffset: CGVector(dx: 0.4, dy: 0.55)).tap()
        }
        tapCard(6)
        XCTAssertTrue(elements["hand.6"].waitForNonExistence(timeout: 5))
        tapCard(3)
        XCTAssertTrue(elements["hand.5"].waitForNonExistence(timeout: 5))
        XCTAssertEqual(app.buttons["table.bank"].label, "Bank, 6 dollars")
        XCTAssertTrue(app.buttons["table.status"].label.contains("1 play left"))
        XCTAssertFalse(app.buttons["chooser.0"].exists)
        if fromPreview {
            tapCard(3) // Pass Go now occupies the old money slot.
            XCTAssertTrue(app.buttons["chooser.1"].waitForExistence(timeout: 5))
        }
        tapCard(4)
        let blue = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'circuit.deed.p1.' AND label BEGINSWITH 'Dark Blue'"))
        XCTAssertTrue(blue.firstMatch.waitForExistence(timeout: 5))
        XCTAssertEqual(blue.count, 1)
        XCTAssertTrue(app.buttons["table.status"].label.contains("End your turn"))
        XCTAssertFalse(app.buttons["chooser.0"].exists)
        XCTAssertFalse(elements["hand.4"].exists)
        XCTAssertTrue(elements["hand.3"].exists)
        XCTAssertEqual(app.buttons["table.bank"].label, "Bank, 6 dollars")
        XCTAssertTrue(app.buttons["action.pass"].isHittable)
    }

    /// Seed 4136 gives the second player a two-way Wild, an unusable Double Rent and
    /// a Sly Deal with a legal target after the first player lays down Orange.
    func testLandscapeHandPreviewsStayInDockUntilExplicitPlay() throws {
        guard UIDevice.current.userInterfaceIdiom == .phone else { throw XCTSkip("Circuit is a landscape phone layout") }
        launch(seed: 4136)
        let elements = app.descendants(matching: .any)
        let first = app.buttons["chooser.0"]
        let second = app.buttons["chooser.1"]
        let pass = app.buttons["action.pass"]
        func tap(_ id: String) {
            let button = app.buttons[id]
            XCTAssertTrue(button.waitForExistence(timeout: 10), id)
            button.tap()
        }
        func draw() {
            tap("shield.reveal")
            waitForPhoneTableToTurn(app)
            tap("action.draw")
            XCTAssertTrue(elements["hand.6"].waitForExistence(timeout: 5))
        }
        func select(_ index: Int, _ labels: [String]) {
            let card = elements["hand.\(index)"]
            XCTAssertTrue(card.isHittable)
            card.coordinate(withNormalizedOffset: CGVector(dx: 0.4, dy: 0.55)).tap()
            for (slot, label) in labels.enumerated() {
                let choice = app.buttons["chooser.\(slot)"]
                XCTAssertTrue(choice.waitForExistence(timeout: 4))
                XCTAssertTrue(choice.label.contains(label), choice.label)
                XCTAssertTrue(choice.isHittable)
                XCTAssertGreaterThan(choice.frame.midX, app.frame.minX + app.frame.width * 0.7)
            }
            XCTAssertFalse(app.buttons["chooser.\(labels.count)"].exists)
            XCTAssertTrue(elements["hand.6"].isHittable, "Preview must leave the full hand available")
        }

        tap("home.newGame")
        tap("setup.start")
        draw()
        elements["hand.6"].tap()
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'circuit.deed.p1.' AND label BEGINSWITH 'Orange'")).firstMatch.waitForExistence(timeout: 5))
        XCTAssertFalse(first.exists)
        XCTAssertTrue(elements["hand.6"].waitForNonExistence(timeout: 5))
        tap("action.pass")
        draw()

        select(6, ["Bank as $3", "Use on Player 1"])
        shot("Circuit-Sly-Deal")
        select(5, ["Bank as $1"])
        XCTAssertTrue(elements["chooser.note"].label.contains("Double Rent needs"))
        shot("Circuit-Double-Rent")
        select(3, ["Play to Green", "Play to Railroad"])
        shot("Circuit-Wild")
        // Replace a Wild without first closing the dock, then tap the same card to clear.
        select(6, ["Bank as $3", "Use on Player 1"])
        elements["hand.6"].tap()
        XCTAssertTrue(pass.waitForExistence(timeout: 4))
        XCTAssertFalse(first.exists)
        XCTAssertFalse(app.buttons["table.bank"].exists)
        // A long list still lives on the right. Touching the table dismisses it.
        elements["hand.1"].tap()
        XCTAssertTrue(app.buttons["chooser.9"].waitForExistence(timeout: 5))
        XCTAssertGreaterThan(first.frame.midX, app.frame.minX + app.frame.width * 0.7)
        elements["table.opponents"].coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        XCTAssertTrue(pass.waitForExistence(timeout: 4))
        XCTAssertFalse(first.exists)
        select(3, ["Play to Green", "Play to Railroad"])
        second.tap()
        XCTAssertTrue(elements["hand.6"].waitForNonExistence(timeout: 5))
        XCTAssertTrue(elements["hand.5"].exists)
        let deed = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'circuit.deed.p2.' AND label BEGINSWITH 'Railroad'")).firstMatch
        XCTAssertTrue(deed.waitForExistence(timeout: 4))
        XCTAssertTrue(pass.isHittable)
        shot("Circuit-Played-Railroad")

        // Now commit Sly Deal. The opponent still responds behind the privacy
        // shield and the property choice must resolve before the next hand play.
        elements["hand.5"].tap()
        XCTAssertTrue(second.waitForExistence(timeout: 4))
        XCTAssertTrue(second.label.contains("Use on Player 1"))
        second.tap()
        tap("shield.reveal")
        tap("counter.allow")
        tap("shield.reveal")
        tap("prompt.0")
        let orange = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'circuit.deed.p2.' AND label BEGINSWITH 'Orange'")).firstMatch
        XCTAssertTrue(orange.waitForExistence(timeout: 5))
        XCTAssertTrue(deed.exists)
        XCTAssertTrue(pass.isHittable)
        shot("Circuit-Resolved-Sly-Deal")
    }

    func testBankOpensAsAButtonAndDoneReturnsToTheTurn() {
        launch(seed: 11)
        startPractice("Classic, Easy")
        let bank = app.buttons["table.bank"]
        XCTAssertFalse(bank.exists, "An empty Bank has no cards to inspect")

        app.buttons["action.draw"].tap()
        let pass = app.buttons["action.pass"]
        XCTAssertTrue(pass.waitForExistence(timeout: 5))
        // This seed has a second $1 card away from the leading card's hand-wide hit frame on iPhone.
        let money = app.buttons["hand.3"]
        XCTAssertEqual(money.label, "1 dollar money")
        money.tap()
        XCTAssertFalse(app.buttons["chooser.0"].exists, "Plain money deposits on the tap")
        XCTAssertTrue(bank.waitForExistence(timeout: 5), "A funded Bank should be an accessible button")
        XCTAssertEqual(bank.label, "Bank, 1 dollar")
        bank.tap()
        let done = app.buttons["bank.done"]
        XCTAssertTrue(done.waitForExistence(timeout: 5))
        XCTAssertTrue(app.descendants(matching: .any)["bank.fan"].exists)
        done.tap()
        XCTAssertTrue(done.waitForNonExistence(timeout: 5))
        XCTAssertTrue(pass.isHittable, "The turn controls should be available again")
        XCTAssertEqual(bank.label, "Bank, 1 dollar")
    }

    /// Holding spreads the hand to read it, sliding moves along it, and letting go plays nothing.
    func testHoldingTheHandDoesNotPlayACard() throws {
        launch(seed: 11)
        startPractice("Classic, Easy")
        app.buttons["action.draw"].tap()
        XCTAssertTrue(app.buttons["action.pass"].waitForExistence(timeout: 5))

        let hand = app.descendants(matching: .any).matching(NSPredicate(format: "identifier MATCHES 'hand\\\\.[0-9]+'"))
        let countBefore = hand.count
        XCTAssertGreaterThan(countBefore, 1)
        let start = hand.element(boundBy: 0).coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.7))
        let end = hand.element(boundBy: countBefore - 1).coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.7))
        start.press(forDuration: 1.0, thenDragTo: end, withVelocity: 40, thenHoldForDuration: 6)

        XCTAssertEqual(hand.count, countBefore, "Holding must not play a card")
        XCTAssertFalse(app.buttons["chooser.0"].exists, "Holding must not open the play options")
        XCTAssertFalse(app.buttons["action.undo"].exists && hand.count != countBefore)
    }

    /// A quick tap still plays, so the hold gesture hasn't taken over the hand.
    func testTappingACardStillOpensItsOptions() throws {
        launch(seed: 11)
        startPractice("Classic, Easy")
        app.buttons["action.draw"].tap()
        XCTAssertTrue(app.buttons["action.pass"].waitForExistence(timeout: 5))
        let hand = app.descendants(matching: .any).matching(NSPredicate(format: "identifier MATCHES 'hand\\\\.[0-9]+'"))
        let countBefore = hand.count
        hand.element(boundBy: 0).coordinate(withNormalizedOffset: CGVector(dx: 0.25, dy: 0.5)).tap()
        let deadline = Date.now.addingTimeInterval(5)
        var played = false
        while !played && Date.now < deadline {
            played = app.buttons["chooser.0"].exists || hand.count != countBefore
        }
        XCTAssertTrue(played, "A tap should play the card or open its options")
    }

    /// iPad can turn sideways, and the table has to keep working when it does.
    func testIPadTableWorksInLandscape() throws {
        try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .pad, "iPhone stays in portrait.")
        launch(seed: 11)
        XCUIDevice.shared.orientation = .landscapeLeft
        defer { XCUIDevice.shared.orientation = .portrait }
        startPractice("Classic, Easy")
        let draw = app.buttons["action.draw"]
        XCTAssertTrue(draw.isHittable)
        draw.tap()
        let pass = app.buttons["action.pass"]
        XCTAssertTrue(pass.waitForExistence(timeout: 5))
        XCTAssertTrue(pass.isHittable)
        let hand = app.descendants(matching: .any).matching(NSPredicate(format: "identifier MATCHES 'hand\\\\.[0-9]+'"))
        XCTAssertGreaterThan(hand.count, 1)
        for index in 0..<hand.count {
            XCTAssertTrue(app.frame.contains(hand.element(boundBy: index).frame), "Card \(index) is off the screen")
        }
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = "iPad landscape"
        shot.lifetime = .keepAlways
        add(shot)
    }

    /// The bot's legal moves must never appear as the player's buttons.
    func testOpponentsTurnOffersNoDrawOrEndTurn() throws {
        // A long pause keeps the bot's turn on screen for the whole check.
        app.launchArguments = ["-seed", "11", "-botDelayMs", "30000", "-storeDirectory", "uitest-\(UUID().uuidString)"]
        app.launch()
        startPractice("Classic, Easy")
        app.buttons["action.draw"].tap()
        let pass = app.buttons["action.pass"]
        XCTAssertTrue(pass.waitForExistence(timeout: 5))
        pass.tap()
        // Over the hand limit, the turn ends only after a discard.
        let discard = app.buttons["chooser.0"]
        let hand = app.descendants(matching: .any).matching(NSPredicate(format: "identifier MATCHES 'hand\\\\.[0-9]+' AND value == 'playable'"))
        for _ in 0..<4 where hand.firstMatch.exists {
            hand.firstMatch.tap()
            if discard.waitForExistence(timeout: 2) { discard.tap() }
        }
        XCTAssertTrue(app.staticTexts["House Bot's turn"].waitForExistence(timeout: 10), "It should be the bot's turn")
        XCTAssertFalse(app.buttons["action.pass"].exists, "End Turn was offered on the bot's turn")
        XCTAssertFalse(app.buttons["action.draw"].exists, "Draw was offered on the bot's turn")
    }

    func testSpeedGameRunsItsClockThenABotMovesAndTheGameCanBeWatchedBack() throws {
        app.launchArguments = ["-seed", "5", "-botDelayMs", "60", "-speedTurnSeconds", "2", "-winSets", "1", "-storeDirectory", "uitest-\(UUID().uuidString)"]
        app.launch()
        app.buttons["home.newGame"].firstMatch.tap()
        app.segmentedControls["setup.speed"].buttons["Speed"].tap()
        app.segmentedControls["setup.bestOf"].buttons["Best of Three"].tap()
        let controller = app.buttons["setup.controller.1"]
        controller.tap()
        app.buttons["Bot"].tap()
        app.buttons["setup.start"].tap()
        XCTAssertTrue(app.descendants(matching: .any)["table.clock"].waitForExistence(timeout: 5))
        // Touch nothing: with time running out each turn, bots finish the game.
        XCTAssertTrue(app.staticTexts["postgame.winner"].waitForExistence(timeout: 240))
        XCTAssertTrue(app.descendants(matching: .any)["postgame.series"].exists)
        app.buttons["postgame.replay"].tap()
        XCTAssertTrue(app.staticTexts["replay.position"].waitForExistence(timeout: 5))
        app.buttons["replay.close"].tap()
        XCTAssertTrue(app.staticTexts["postgame.winner"].waitForExistence(timeout: 5))

        // The same game is in the match history, with its log and replay (this was
        // PlaytestRoundTests/testAMatchInTheHistoryOpensItsLogAndReplay, which played its own bot game).
        app.buttons["postgame.done"].tap()
        // Wait for the game cover to dismiss and for the iPhone to rotate back.
        // The navigation button can exist behind the cover before it can receive the tap.
        let back = app.navigationBars["Pass and Play"].buttons["BackButton"]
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

    /// Every response window says who did what: blocked, or exactly what you stand to lose.
    func testResponsePromptsSayWhoBlockedWhatAndWhatIsAtStake() throws {
        let cases = [
            ("rent-attacker", "House Bot blocked your Rent Red/Yellow", "You won't collect $2."),
            ("rent-target", "House Bot played Rent Red/Yellow", "pay $2 unless you stop it."),
            ("sly-attacker", "House Bot blocked your Sly Deal", "You won't take a property."),
            ("sly-target", "House Bot played Sly Deal", "Takes one of your properties: Light Blue ×2 or Pink."),
            ("forced-attacker", "House Bot blocked your Forced Deal", "Nothing gets swapped."),
            ("forced-target", "House Bot played Forced Deal", "Swaps your Pink for their Utility."),
            ("breaker-attacker", "House Bot blocked your Deal Breaker", "You won't take a set."),
            ("breaker-target", "House Bot played Deal Breaker", "Takes your complete Brown set."),
            ("sly-deep", "House Bot countered your Just Say No", "Takes one of your properties: Light Blue ×2 or Pink."),
        ]
        for (name, heading, detail) in cases {
            app.terminate()
            app.launchArguments = [
                "-seed", "11", "-clubTablePreview", "-counterCase", name, "-botDelayMs", "60",
                "-storeDirectory", "uitest-\(UUID().uuidString)",
            ]
            app.launch()
            XCTAssertTrue(app.buttons["counter.allow"].waitForExistence(timeout: 20), name)
            let words = app.descendants(matching: .any).matching(
                NSPredicate(format: "label CONTAINS %@ AND label CONTAINS %@", heading, detail)).firstMatch
            XCTAssertTrue(words.waitForExistence(timeout: 5), "\(name): expected \(heading). \(detail)")
            sleep(1)
            shot("counter-\(name)")
        }
    }

    /// Payment, Forced Deal and Sly Deal inside the room an 874x402 pt iPhone gives the table
    /// (750x381 inside its safe area), with five seats, eight rival set groups and long card rows.
    func testRivalSetsAndChoosersFitASmallerPhone() throws {
        func open(_ name: String, extra: [String] = []) {
            app.terminate()
            app.launchArguments = [
                "-seed", "11", "-clubTablePreview", "-chooserCase", name, "-phoneContent", "750x381",
                "-botDelayMs", "60", "-storeDirectory", "uitest-\(UUID().uuidString)",
            ] + extra
            app.launch()
        }
        func element(_ id: String) -> XCUIElement { app.descendants(matching: .any)[id] }
        func button(containing text: String) -> XCUIElement {
            app.buttons.matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
        }
        /// The panel is bottom-aligned in a 381 pt area centred in the window.
        func assertFits(_ elements: [XCUIElement], _ context: String) {
            let window = app.windows.firstMatch.frame
            let area = window.insetBy(dx: (window.width - 750) / 2, dy: (window.height - 381) / 2)
            for item in elements {
                XCTAssertTrue(item.exists && item.isHittable, "\(context): \(item) is not reachable")
                XCTAssertGreaterThanOrEqual(item.frame.minY, area.minY - 1, "\(context): \(item) spills above")
                XCTAssertLessThanOrEqual(item.frame.maxY, area.maxY + 1, "\(context): \(item) spills below")
            }
        }

        open("payment")
        let pay = app.buttons["payment.submit"]
        XCTAssertTrue(pay.waitForExistence(timeout: 20))
        let strip = element("rival.strip")
        XCTAssertTrue(button(containing: "would complete their Railroad set").waitForExistence(timeout: 5))
        XCTAssertTrue(element("payment.warning").exists == false)
        for _ in 0..<4 where !button(containing: "would complete their Railroad set").isHittable {
            element("payment.cards").swipeLeft()
        }
        button(containing: "would complete their Railroad set").tap()
        let warning = element("payment.warning")
        XCTAssertTrue(warning.waitForExistence(timeout: 5))
        XCTAssertEqual(warning.label, "This completes their Railroad set")
        XCTAssertTrue(element("Railroad, 3 of 4").exists || button(containing: "Railroad, 3 of 4").exists
            || app.staticTexts["Railroad, 3 of 4"].exists || app.otherElements["Railroad, 3 of 4"].exists)
        sleep(1)
        shot("f-payment")
        assertFits([warning, pay, app.buttons["payment.auto"], app.buttons["payment.clear"]], "payment")
        XCTAssertGreaterThanOrEqual(app.buttons["payment.auto"].frame.height, 44)
        XCTAssertGreaterThanOrEqual(app.buttons["payment.clear"].frame.height, 44)
        XCTAssertLessThanOrEqual(pay.frame.maxY - strip.frame.minY, 369)

        open("payment", extra: ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXL"])
        XCTAssertTrue(pay.waitForExistence(timeout: 20))
        app.buttons["payment.auto"].firstMatch.tap()
        shot("f-payment-large-text")
        assertFits([pay], "payment, large text")

        open("forced")
        let give = app.buttons["forced.give.0"], take = app.buttons["forced.take.0"]
        XCTAssertTrue(take.waitForExistence(timeout: 20))
        XCTAssertTrue(button(containing: "You have 1 of 2").exists)
        shot("f-forced")
        assertFits([take, give, app.staticTexts["You take"], app.staticTexts["You give"]], "forced deal")
        take.tap()
        XCTAssertTrue(take.isSelected)
        take.tap()
        XCTAssertFalse(take.isSelected, "Tapping the first pick again clears it")
        take.tap()
        shot("f-forced-take-first")
        give.tap()
        XCTAssertTrue(take.waitForNonExistence(timeout: 10) || app.buttons["chooser.0"].exists, "The second pick swaps")

        open("sly")
        let first = app.buttons["prompt.0"]
        XCTAssertTrue(first.waitForExistence(timeout: 20))
        XCTAssertTrue(first.label.contains("You have 1 of 2"), first.label)
        shot("f-sly")
        assertFits([first], "sly deal")
    }

    func testSpotlightAttributionAndSizing() throws {
        func open(_ scenario: String, reduced: Bool = false) {
            app.terminate()
            app.launchArguments = [
                "-seed", "11", "-clubTablePreview", "-spotlightCase", scenario,
                "-botDelayMs", "5000", "-reducedEffects", reduced ? "YES" : "NO",
                "-storeDirectory", "uitest-\(UUID().uuidString)",
            ]
            app.launch()
            waitForPhoneTableToTurn(app)
        }

        for scenario in ["human-discard", "bot-discard"] {
            open(scenario)
            if scenario == "human-discard" {
                let card = app.descendants(matching: .any)["hand.7"]
                XCTAssertTrue(card.waitForExistence(timeout: 15))
                card.tap()
                let discard = app.buttons["chooser.0"]
                XCTAssertTrue(discard.waitForExistence(timeout: 5))
                discard.tap()
            }
            let pile = app.buttons.matching(NSPredicate(format: "identifier == 'table.discards' AND label CONTAINS '1 card'")).firstMatch
            XCTAssertTrue(pile.waitForExistence(timeout: 10), scenario)
            shot("spotlight-\(scenario)")
            XCTAssertFalse(app.descendants(matching: .any)["table.spotlight"].exists, scenario)
        }

        for reduced in [false, true] {
            open("bot-play", reduced: reduced)
            let header = app.buttons["table.status"].frame
            // On iPad the hand folds into a bar during someone else's turn.
            let folded = app.buttons["table.handBar"]
            let hand = folded.exists ? folded.frame : app.descendants(matching: .any)["table.hand"].frame
            let spotlight = app.descendants(matching: .any)["table.spotlight"]
            XCTAssertTrue(spotlight.waitForExistence(timeout: 10), "Bot Pass Go should announce")
            let snapshot = try spotlight.snapshot()
            shot(reduced ? "spotlight-bot-play-reduced" : "spotlight-bot-play")
            XCTAssertTrue(snapshot.label.contains("Ada played"), snapshot.label)
            XCTAssertGreaterThanOrEqual(snapshot.frame.minY, header.maxY - 2)
            XCTAssertLessThanOrEqual(snapshot.frame.maxY, hand.minY + 2)
            if reduced {
                XCTAssertLessThanOrEqual(snapshot.frame.height, 60)
                XCTAssertTrue(snapshot.label.contains("Pass Go"))
            } else {
                XCTAssertGreaterThan(snapshot.frame.height, 60)
            }
        }
    }

    private func shot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    func testRetryPlaysFromTheRecordedTurnAndReturnsToThePausedReplay() {
        // This deal wins on the first turn with two Brown properties. The retry can bank first.
        app.launchArguments = [
            "-seed", "815", "-botDelayMs", "60", "-winSets", "1", "-autoplayGames", "1", "-autoplayBots", "YES",
            "-storeDirectory", "uitest-\(UUID().uuidString)"
        ]
        app.launch()
        XCTAssertTrue(app.buttons["postgame.replay"].waitForExistence(timeout: 30))
        let officialWinner = app.staticTexts["postgame.winner"].label
        app.buttons["postgame.replay"].tap()
        let slider = app.sliders["replay.slider"]
        XCTAssertTrue(slider.waitForExistence(timeout: 8))
        // A tap on Pause can race this three-move replay ending and hit Watch Again.
        // Seek from a known end position instead; seeking always pauses playback.
        let finished = app.staticTexts.matching(
            NSPredicate(format: "identifier == 'replay.position' AND label == 'Move 3 of 3'")
        ).firstMatch
        XCTAssertTrue(finished.waitForExistence(timeout: 12))
        // The automatic slider gesture can lift while this stepped control still
        // reads Move 1. Drag once from the final thumb and hold at the start.
        XCTAssertTrue(slider.isHittable)
        let thumb = slider.coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 0.5))
            .withOffset(CGVector(dx: -16, dy: 0))
        let start = slider.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0.5))
        thumb.press(forDuration: 0.2, thenDragTo: start, withVelocity: .slow, thenHoldForDuration: 0.4)
        let retry = app.buttons["replay.retry"]
        XCTAssertTrue(retry.waitForExistence(timeout: 5))
        let position = app.staticTexts["replay.position"].label
        XCTAssertEqual(position, "Move 0 of 3")
        XCTAssertEqual(app.buttons["replay.play"].label, "Play")
        retry.tap()
        let draw = app.buttons["action.draw"]
        XCTAssertTrue(draw.waitForExistence(timeout: 5))
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = "Retry Practice"
        shot.lifetime = .keepAlways
        add(shot)
        app.buttons["retry.menu"].tap()
        XCTAssertFalse(app.buttons["Save Game"].exists)
        app.buttons["Back to Replay"].tap()
        XCTAssertTrue(retry.waitForExistence(timeout: 5))
        XCTAssertEqual(app.staticTexts["replay.position"].label, position)

        retry.tap()
        XCTAssertTrue(draw.waitForExistence(timeout: 5))
        draw.tap()
        // After banking, the two Brown cards shift to the first and then third hand slots.
        let elements = app.descendants(matching: .any)
        let bank = app.buttons["table.bank"]
        XCTAssertTrue(elements["hand.6"].waitForExistence(timeout: 5))
        XCTAssertFalse(bank.exists)
        let original = app.buttons.matching(identifier: "postgame.replay")
        XCTAssertFalse(original.allElementsBoundByIndex.contains(where: \.isHittable))
        for (play, index) in [0, 0, 2].enumerated() {
            let card = elements.matching(
                NSPredicate(format: "identifier == %@ AND value == 'playable'", "hand.\(index)")
            ).firstMatch
            XCTAssertTrue(card.waitForExistence(timeout: 5))
            // Tap the exposed face, just as in the one-tap tests above.
            XCTAssertTrue(card.isHittable)
            card.coordinate(withNormalizedOffset: CGVector(dx: 0.4, dy: 0.55)).tap()
            // Plain money and properties resolve on tap, even in a retry.
            if play < 2 {
                XCTAssertTrue(elements["hand.\(6 - play)"].waitForNonExistence(timeout: 5))
                if play == 0 { XCTAssertTrue(bank.waitForExistence(timeout: 5)) }
                XCTAssertEqual(bank.label, "Bank, 1 dollar")
                if UIDevice.current.userInterfaceIdiom == .phone {
                    let left = play == 0 ? "2 plays left" : "1 play left"
                    // XCTest can still enumerate the covered original table, never tap it.
                    let statuses = app.buttons.matching(identifier: "table.status")
                    let active = statuses.allElementsBoundByIndex.filter(\.isHittable)
                    XCTAssertEqual(active.count, 1)
                    XCTAssertTrue(active.first?.label.contains(left) == true)
                }
            }
            XCTAssertFalse(app.buttons["chooser.0"].exists)
        }
        let back = app.buttons["retry.return"]
        XCTAssertTrue(back.waitForExistence(timeout: 5))
        back.tap()
        XCTAssertTrue(retry.waitForExistence(timeout: 5))
        XCTAssertEqual(app.staticTexts["replay.position"].label, position)
        XCTAssertEqual(app.buttons["replay.play"].label, "Play")
        app.buttons["replay.close"].tap()
        XCTAssertTrue(app.staticTexts["postgame.winner"].waitForExistence(timeout: 5))
        XCTAssertEqual(app.staticTexts["postgame.winner"].label, officialWinner)
    }

    func testRentAndTimerControlsAppear() throws {
        launch(seed: 5)
        app.buttons["home.newGame"].firstMatch.tap()
        app.segmentedControls["setup.speed"].buttons["Speed"].tap()
        XCTAssertTrue(app.sliders["timer.slider"].waitForExistence(timeout: 3))
    }

    func testMenusOpen() throws {
        launch(seed: 3)
        for (button, title) in [("home.saved", "Saved Games"), ("home.stats", "Stats"), ("home.settings", "Settings"), ("home.online", "Play with friends")] {
            XCTAssertTrue(app.buttons[button].waitForExistence(timeout: 20), button)
            app.buttons[button].tap()
            XCTAssertTrue(app.navigationBars[title].waitForExistence(timeout: 5), title)
            app.navigationBars.buttons.element(boundBy: 0).tap()
        }
    }

    /// Needs a room server. `npm run ios:verify` passes its address in the environment.
    func testCreatesAnOnlineRoom() throws {
        guard let server = ProcessInfo.processInfo.environment["DEAL_TEST_SERVER_URL"] else {
            throw XCTSkip("No test server")
        }
        app.launchArguments = ["-serverURL", server, "-storeDirectory", "uitest-\(UUID().uuidString)"]
        app.launch()
        XCTAssertTrue(app.buttons["home.online"].waitForExistence(timeout: 20))
        app.buttons["home.online"].tap()
        let name = app.textFields["online.name"]
        XCTAssertTrue(name.waitForExistence(timeout: 5))
        name.tap()
        name.typeText("Tester")
        let tip = app.buttons["Continue"]
        if tip.waitForExistence(timeout: 1) { tip.tap() }
        if app.keyboards.firstMatch.exists { app.typeText("\n") }
        let host = app.buttons["online.host"]
        for _ in 0..<4 where !host.isHittable { app.swipeUp() }
        host.tap()
        XCTAssertTrue(app.staticTexts["room.code"].waitForExistence(timeout: 30))
        XCTAssertTrue(app.buttons["room.ready"].isHittable, "The host can mark ready without scrolling through room settings")
        XCTAssertTrue(app.buttons["room.start"].exists)
        app.buttons["room.forget"].tap()
        app.buttons["Forget Room"].firstMatch.tap()
    }
}

/// On iPhone the table turns sideways just after it opens. A tap sent while it turns lands
/// where the button was, so wait for the landscape table before touching anything.
func waitForPhoneTableToTurn(_ app: XCUIApplication, file: StaticString = #filePath, line: UInt = #line) {
    guard UIDevice.current.userInterfaceIdiom == .phone else {
        // The iPad table doesn't turn, but it still has to appear.
        _ = app.buttons["table.menu"].waitForExistence(timeout: 10)
        return
    }
    let opponents = app.descendants(matching: .any)["table.opponents"]
    XCTAssertTrue(opponents.waitForExistence(timeout: 10), "The iPhone table should turn sideways", file: file, line: line)
    let draw = app.buttons["action.draw"]
    let deadline = Date.now.addingTimeInterval(5)
    while draw.exists && !draw.isHittable && Date.now < deadline { _ = draw.waitForExistence(timeout: 0.2) }
}

/// `isHittable` fails the test outright when a control is mid-animation and its frame is briefly
/// invalid, as a sheet closing after a tap can be, even right after a good snapshot. So decide from
/// one snapshot alone: an enabled control with a real frame on screen.
func isSafelyHittable(_ element: XCUIElement) -> Bool {
    guard let snapshot = try? element.snapshot(), snapshot.isEnabled else { return false }
    let frame = snapshot.frame
    guard frame.width.isFinite, frame.height.isFinite, frame.width > 0, frame.height > 0,
          let screen = try? XCUIApplication().windows.firstMatch.snapshot().frame else { return false }
    return screen.intersects(frame)
}
