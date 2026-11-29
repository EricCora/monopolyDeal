import XCTest

/// One look at the whole screen, from a single accessibility snapshot.
///
/// The game-playing tests decide each move by asking "is this control there and tappable?" for a
/// dozen controls. Asked one query at a time, each question walks the app's accessibility tree
/// again, and the tests spent most of their 15 to 20 minutes doing that (measured, see
/// docs/verification.md). One snapshot answers them all with the same rules `isSafelyHittable` uses:
/// enabled, with a real frame on screen.
struct ScreenLook {
    private var buttons: [String: XCUIElementSnapshot] = [:]
    private var any: [(identifier: String, value: String?, snapshot: XCUIElementSnapshot)] = []
    let window: CGRect

    init(_ app: XCUIApplication) {
        let root = try? app.snapshot()
        window = (try? app.windows.firstMatch.snapshot().frame) ?? .zero
        guard let root else { return }
        var stack: [XCUIElementSnapshot] = [root]
        while let node = stack.popLast() {
            if !node.identifier.isEmpty {
                // The first button with an identifier wins, like `app.buttons[id]` (depth-first, in order).
                if node.elementType == .button, buttons[node.identifier] == nil { buttons[node.identifier] = node }
                any.append((node.identifier, node.value as? String, node))
            }
            stack.append(contentsOf: node.children.reversed())
        }
    }

    private func usable(_ snapshot: XCUIElementSnapshot) -> Bool {
        let frame = snapshot.frame
        return snapshot.isEnabled && frame.width.isFinite && frame.height.isFinite && frame.width > 0 && frame.height > 0 && window.intersects(frame)
    }

    /// The first of these button identifiers that's on screen and enabled.
    func firstButton(_ identifiers: [String]) -> String? {
        identifiers.first { id in buttons[id].map(usable) ?? false }
    }

    func exists(_ identifier: String) -> Bool {
        any.contains { $0.identifier == identifier }
    }

    /// The first element whose identifier matches the pattern (and value, when given), and that is usable.
    func first(matching pattern: String, value: String? = nil) -> XCUIElementSnapshot? {
        let regex = try? NSRegularExpression(pattern: "^\(pattern)$")
        return any.first { entry in
            guard let regex, regex.firstMatch(in: entry.identifier, range: NSRange(entry.identifier.startIndex..., in: entry.identifier)) != nil else { return false }
            if let value, entry.value != value { return false }
            return usable(entry.snapshot)
        }?.snapshot
    }
}
