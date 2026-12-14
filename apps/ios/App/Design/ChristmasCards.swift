import DealEngine
import SwiftUI
import UIKit

/// Both clients read the shared index in row order. Each physical card
/// has its own model. Bare IDs and older replays use the first copy.
@MainActor
struct ChristmasPrint {
    private let tile: UIImage
    private static let pictures = NSCache<NSString, UIImage>()
    private static let art: [String: (sheet: String, index: Int)] = {
        guard let data = NSDataAsset(name: "ChristmasCardMap")?.data,
              let sheets = try? JSONDecoder().decode([String: [String]].self, from: data) else { return [:] }
        var result: [String: (sheet: String, index: Int)] = [:]
        for (sheet, ids) in sheets {
            for (index, id) in ids.enumerated() {
                result[id] = (sheet, index)
            }
        }
        return result
    }()

    static func lookup(_ card: CardDefinition, _ instance: String) -> Self? {
        let id = art[instance] == nil ? card.id + "#1" : instance
        guard let location = art[id] else { return nil }
        if let tile = pictures.object(forKey: id as NSString) { return Self(tile: tile) }

        // Clip the source pixels before SwiftUI measures the view. A clipped,
        // offset sheet can still expand the hand's accessibility hit frame.
        guard let sheet = UIImage(named: location.sheet)?.cgImage else { return nil }
        let side = sheet.width / 4
        let rect = CGRect(x: (location.index % 4) * side, y: (location.index / 4) * side,
                          width: side, height: side)
        guard let piece = sheet.cropping(to: rect) else { return nil }
        let tile = UIImage(cgImage: piece)
        pictures.setObject(tile, forKey: id as NSString)
        return Self(tile: tile)
    }

    func image(_ side: CGFloat) -> some View {
        Image(uiImage: tile)
            .resizable()
            .frame(width: side, height: side)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

/// Keep each label and amount live. The artwork contains no game text.
struct ChristmasCardFace: View {
    let art: ChristmasPrint
    let card: CardDefinition
    let width: CGFloat
    let assigned: PropertyColor?

    private var s: Scale { Scale(width: width) }
    private let paper = Color(hex: 0xFFF7E9)

    var body: some View {
        ZStack {
            LinearGradient(colors: [Color(hex: 0xEACFA4), paper, paper, paper, paper, paper, Color(hex: 0xEACFA4)],
                           startPoint: .topLeading, endPoint: .bottomTrailing)
            switch card.kind {
            case .property: property(card.color ?? .brown)
            case .money: money
            case .wild: WildFace(card: card, width: width, assigned: assigned, printArt: art)
            case .action, .building: ActionFace(card: card, width: width, printArt: art)
            }
            RoundedRectangle(cornerRadius: s(6))
                .strokeBorder(LinearGradient(colors: [0x986326, 0xE0B460, 0xFFF0BD, 0xA76924, 0xEBC875].map { Color(hex: $0) },
                                             startPoint: .topLeading, endPoint: .bottomTrailing), lineWidth: max(0.55, s(1)))
                .padding(s(3))
        }
        .foregroundStyle(Palette.ink)
        .frame(width: width, height: width * CardView.aspect)
    }

    private func property(_ color: PropertyColor) -> some View {
        ZStack(alignment: .topLeading) {
            art.image(s(63)).offset(x: s(31), y: s(47))
            Text(CardText.colorName(color))
                .font(.system(size: s(11.5), weight: .heavy, design: .rounded))
                .foregroundStyle(color.onTint)
                .lineLimit(1).minimumScaleFactor(0.7)
                .frame(width: s(88), height: s(24))
                .background(color.tint, in: RoundedRectangle(cornerRadius: s(3)))
                .offset(x: s(6), y: s(6))
            Text("SET OF \(color.setSize)")
                .font(.system(size: s(7.5), weight: .black, design: .rounded))
                .tracking(s(0.6)).offset(x: s(9), y: s(35))
            // Keep all four Railroad rents visible at the exposed edge of a fan.
            ForEach(Array(color.rentScale.enumerated()), id: \.offset) { index, rent in
                VStack(alignment: .leading, spacing: 0) {
                    Text("$\(rent)").font(.system(size: s(11), weight: .black, design: .rounded))
                    HStack(spacing: s(1.5)) {
                        ForEach(0...index, id: \.self) { _ in
                            RoundedRectangle(cornerRadius: s(0.8)).fill(color.tint)
                                .frame(width: s(4), height: s(4))
                        }
                    }
                }
                .offset(x: s(8), y: s(47 + 17 * CGFloat(index)))
            }
            ValueBadge(value: card.value, width: width).offset(x: s(8), y: s(118))
        }
        .frame(width: width, height: width * CardView.aspect, alignment: .topLeading)
    }

    private var money: some View {
        let tint = moneyTint(card.value)
        return ZStack {
            art.image(s(68)).offset(y: -s(17))
            Text("$\(card.value)")
                .font(.system(size: s(25), weight: .black, design: .rounded))
                .frame(width: s(77), height: s(31))
                .background(tint.opacity(0.28), in: RoundedRectangle(cornerRadius: s(5)))
                .overlay(RoundedRectangle(cornerRadius: s(5)).strokeBorder(tint, lineWidth: s(1.5)))
                .offset(y: s(35.5))
            VStack {
                Text("$\(card.value)").frame(maxWidth: .infinity, alignment: .leading)
                Spacer()
                Text("$\(card.value)").rotationEffect(.degrees(180)).frame(maxWidth: .infinity, alignment: .trailing)
            }
            .font(.system(size: s(11), weight: .heavy, design: .rounded))
            .padding(.horizontal, s(8)).padding(.vertical, s(6))
        }
    }
}
