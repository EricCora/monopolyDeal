import XCTest

/// Checks on the verification runner itself, not on the app (docs/verification.md, "runner" tier).
/// They skip unless the runner sets `TEST_RUNNER_DEAL_RUNNER_SELFTEST` to a fresh run id, so ordinary
/// runs, the full suite included, only see two skips. With it set, the runner expects exactly this:
/// - `testFailsOnceThenPasses` fails its first attempt and passes the retry: it must come back as a
///   flaky pass, never as a clean one.
/// - `testAlwaysFails` fails every attempt: it must come back as a failure.
/// Neither launches the app, so they cost the simulator's setup and almost nothing else.
final class RunnerSelfTests: XCTestCase {
    private func runId() throws -> String {
        guard let id = ProcessInfo.processInfo.environment["DEAL_RUNNER_SELFTEST"], !id.isEmpty else {
            throw XCTSkip("A check on the verification runner: it runs only when the runner asks for it")
        }
        return id
    }

    func testFailsOnceThenPasses() throws {
        let id = try runId()
        // The runner's temporary folder outlives a retry within one xcodebuild run; the run id keeps runs apart.
        let marker = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("runner-selftest-\(id)")
        if FileManager.default.fileExists(atPath: marker.path) {
            try? FileManager.default.removeItem(at: marker)
            return
        }
        try Data().write(to: marker)
        XCTFail("First attempt fails on purpose: the runner must retry it and report a flaky pass")
    }

    func testAlwaysFails() throws {
        _ = try runId()
        XCTFail("Fails on purpose: the runner must report this as a failure")
    }
}
