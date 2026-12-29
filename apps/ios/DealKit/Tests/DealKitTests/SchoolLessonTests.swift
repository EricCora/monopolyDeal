import DealEngine
import DealSchool
import XCTest

final class SchoolLessonTests: XCTestCase {
    /// Some line of play meets each goal, and some other line misses it.
    func testEveryLessonCanBeWonAndMissed() {
        for lesson in SchoolLesson.all {
            var outcomes: Set<Bool> = []
            func explore(_ game: GameState, depth: Int) {
                for move in Engine.getLegalActions(game, SchoolPuzzle.viewerId) where depth < 3 {
                    switch lesson.choose(move.action, in: game) {
                    case .finished(_, let succeeded, _): outcomes.insert(succeeded)
                    case .playing(let next): explore(next, depth: depth + 1)
                    default: break
                    }
                }
            }
            explore(lesson.opening(), depth: 0)
            XCTAssertEqual(outcomes, [true, false], lesson.id)
        }
    }
}
