#if DEBUG && targetEnvironment(simulator)
import DealEngine
import DealStats
import Foundation
import SwiftUI

/// Small, exact table states for the table UI tests. Only reached through `ClubFixture`,
/// so it needs the same isolated, seeded test launch. The frame below works in any isolated launch.
enum TableLaneFixture {
    static var name: String? { UserDefaults.standard.string(forKey: "tableCase") }

    /// `-tableFrame 750x382` holds the table at the size a smaller phone gives it,
    /// here the safe area of an 874x402 pt iPhone.
    static var frame: CGSize? {
        guard UserDefaults.standard.string(forKey: "storeDirectory")?.hasPrefix("uitest-") == true,
              let raw = UserDefaults.standard.string(forKey: "tableFrame") else { return nil }
        let parts = raw.split(separator: "x").compactMap { Double($0) }
        return parts.count == 2 ? CGSize(width: parts[0], height: parts[1]) : nil
    }

    private static let colorOrder: [PropertyColor] = [
        .dark_blue, .brown, .green, .red, .orange, .railroad, .yellow, .pink, .light_blue, .utility,
    ]

    static func make(_ name: String) -> (GameState, GameLog) {
        let parts = name.split(separator: "-").map(String.init)
        let players = parts.count > 2 ? Int(parts[2]) ?? 2 : 2
        let seats = ["You", "Ada", "Riley", "Morgan", "Avery"].prefix(players).enumerated().map { index, seat in
            PlayerConfig(id: "p\(index + 1)", name: seat, controller: index == 0 ? .human : .bot)
        }
        var game = Engine.createGame(GameConfig(players: seats, seed: 11))
        game.turnCount = 5
        game.turn = .actionWindow
        game.currentPlayerIndex = 0
        var pool = game.players.flatMap(\.hand) + game.drawPile
        func take(_ id: String) -> String { pool.remove(at: pool.firstIndex(of: id)!) }
        func put(_ player: Int, _ color: PropertyColor, _ ids: [String]) {
            game.players[player].properties[color] = ids.map { PropertyCardPlacement(cardId: take($0), assignedColor: color) }
        }
        func properties(_ color: PropertyColor, _ count: Int) -> [String] {
            (1...count).map { "\(color.rawValue)_1#\($0)" }
        }
        var hand = ["money_1#1", "money_2#1"]
        switch parts[0] {
        case "sets":
            let colors = colorOrder.prefix(Int(parts[1]) ?? 6)
            for color in colors {
                switch color {
                case .dark_blue: put(0, color, properties(color, 2) + ["house#1", "hotel#1"])
                case .brown: put(0, color, properties(color, 2))
                // Two complete sets at most: a third would end the game.
                case .green: put(0, color, properties(color, 2))
                case .railroad: put(0, color, properties(color, 3))
                default: put(0, color, properties(color, 1))
                }
            }
            game.players[0].bank = [take("money_10#1"), take("money_5#1")]
        case "noplays":
            game.turn.playsUsed = 3
            hand = ["pass_go#1", "money_1#1", "money_2#1"]
        case "rapid":
            hand = ["money_1#1", "money_2#1", "money_3#1", "money_1#2"]
        case "lastplay":
            game.turn.playsUsed = 2
        case "discard", "ending":
            game.turn.playsUsed = parts[0] == "discard" ? 3 : 1
            game.turn.endingTurn = parts[0] == "ending"
            hand = ["money_1#1", "money_1#2", "money_1#3", "money_2#1", "money_2#2", "money_2#3", "money_3#1", "money_3#2", "money_4#1"]
        case "complete":
            put(0, .brown, ["brown_1#1"])
            hand = ["brown_1#2", "money_1#1"]
        case "collect":
            game.players[1].bank = ["money_2#4", "money_2#5", "money_1#4"].map(take)
            hand = ["debt_collector#1", "money_1#1"]
        default:
            preconditionFailure("Unknown table case \(name)")
        }
        game.players[0].hand = hand.map(take)
        for index in 1..<players {
            // No counter or action cards, so a bot can't interrupt the step under test.
            game.players[index].hand = (0..<4).map { _ in
                pool.remove(at: pool.firstIndex(where: { $0.hasPrefix("money_") })!)
            }
        }
        if parts[0] == "sets" {
            for (offset, color) in [PropertyColor.pink, .yellow, .light_blue, .utility].prefix(players - 1).enumerated() {
                let id = "\(color.rawValue)_1#2"
                if pool.contains(id) { put(offset + 1, color, [id]) }
            }
        }
        game.drawPile = pool
        return (game, GameLog(initial: game))
    }
}

extension View {
    /// Applies `-tableFrame`. A normal launch is left alone.
    @ViewBuilder func tableTestFrame() -> some View {
        if let size = TableLaneFixture.frame {
            frame(width: size.width, height: size.height)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            self
        }
    }
}
#else
import SwiftUI

extension View {
    func tableTestFrame() -> some View { self }
}
#endif
