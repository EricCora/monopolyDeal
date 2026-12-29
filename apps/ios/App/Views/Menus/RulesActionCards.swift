import SwiftUI
import UIKit

/// The words for every action card, shared with the web's Rules sheet.
struct ActionCardGuide: Decodable {
    struct Entry: Decodable, Identifiable {
        let name: String
        let cards: [String]
        let text: String
        var id: String { name }
    }

    let note: String
    let classic: [Entry]
    let noMercy: [Entry]

    static let shared: ActionCardGuide? = NSDataAsset(name: "ActionCardGuide")
        .flatMap { try? JSONDecoder().decode(ActionCardGuide.self, from: $0.data) }
}

struct RulesActionCards: View {
    var body: some View {
        if let guide = ActionCardGuide.shared {
            section("Action Cards: Classic", guide.classic, note: guide.note)
            section("Action Cards: No Mercy", guide.noMercy, note: guide.note)
        }
    }

    private func section(_ title: String, _ entries: [ActionCardGuide.Entry], note: String) -> some View {
        Section(title) {
            Text(note).font(.footnote).foregroundStyle(.secondary)
                .id(title.hasSuffix("Classic") ? "cards" : "cardsNoMercy")
            ForEach(entries) { entry in
                VStack(alignment: .leading, spacing: 2) {
                    Text(entry.name).font(.subheadline.weight(.bold))
                    Text(entry.text).font(.subheadline)
                }
                .accessibilityElement(children: .combine)
            }
        }
    }
}
