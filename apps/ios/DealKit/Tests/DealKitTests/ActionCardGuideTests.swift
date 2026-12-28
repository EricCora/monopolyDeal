import DealEngine
import Foundation
import XCTest

/// The Rules sheet's words live in the app's assets, shared with the web. Every action card in
/// either Swift catalog needs an entry.
final class ActionCardGuideTests: XCTestCase {
    private struct Guide: Decodable {
        struct Entry: Decodable { let name: String; let cards: [String]; let text: String }
        let classic: [Entry]
        let noMercy: [Entry]
    }

    func testEveryActionCardInBothCatalogsIsExplainedOnce() throws {
        let file = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().appendingPathComponent("../../../App/Assets.xcassets/ActionCardGuide.dataset/ActionCards.json")
        let guide = try JSONDecoder().decode(Guide.self, from: Data(contentsOf: file.standardizedFileURL))
        for (variant, entries) in [(GameVariant.classic, guide.classic), (.no_mercy, guide.noMercy)] {
            let catalog = Catalog.definitions(variant).filter { $0.kind == .action || $0.kind == .building }.map(\.id)
            XCTAssertEqual(entries.flatMap(\.cards).sorted(), catalog.sorted(), variant.rawValue)
        }
    }
}
