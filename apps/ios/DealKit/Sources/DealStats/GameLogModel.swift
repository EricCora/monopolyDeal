import DealEngine
import Foundation

/// The game's events by turn. Mirrors `src/ui/table/gameLog.ts`.
public struct LogEntry: Hashable, Sendable, Identifiable {
    public enum Tone: Sendable { case action, money, property, turn, neutral }

    public var id: Int
    public var message: String
    public var type: String
    /// Whoever the entry starts with, so the name can stand out.
    public var actor: String?

    public var tone: Tone {
        switch type {
        case "turn_passed", "draw", "discard": .turn
        case "bank", "pay", "payment": .money
        case "property", "wild_move": .property
        case "counter", "action", "rent_target": .action
        default: .neutral
        }
    }

    public var symbol: String {
        switch type {
        case "turn_passed": "checkmark"
        case "draw": "arrow.down.to.line"
        case "bank", "pay", "payment": "dollarsign"
        case "property", "wild_move": "square.stack.fill"
        case "counter": "hand.raised.fill"
        case "action", "rent_target": "sparkles"
        case "discard": "trash"
        case "game_over": "trophy.fill"
        default: "info"
        }
    }
}

public struct LogTurn: Hashable, Sendable, Identifiable {
    public var number: Int
    public var playerName: String?
    public var entries: [LogEntry]
    public var isCurrent = false

    public var id: Int { number }
}

public enum GameLogModel {
    private static let chainResolved = "Action resolved after counter chain."
    private static let playedJustSayNo = " played Just Say No."

    /// Longest first, so "Bot 10" isn't read as "Bot 1".
    private static func actor(of message: String, names: [String]) -> String? {
        names.first { message.hasPrefix("\($0) ") }
    }

    /// The line to show for each event, or nil to hide it. Only the wording changes; the
    /// engine's messages stay as they are, because recorded traces and replays use them.
    /// Mirrors `displayMessages` in `src/ui/table/gameLog.ts`.
    static func displayMessages(_ events: [GameEvent], names: [String], variant: GameVariant = .classic) -> [String?] {
        var justSayNoPlayed = false
        return events.enumerated().map { index, event in
            let message = event.message
            if event.type == "counter" {
                if message.hasSuffix(playedJustSayNo) {
                    justSayNoPlayed = true
                    return message
                }
                // Every target gets a counter window, so most chains end with nobody saying no.
                let shown = message != chainResolved || justSayNoPlayed
                if message == chainResolved || message.hasPrefix("Action canceled") { justSayNoPlayed = false }
                return shown ? message : nil
            }
            guard let actor = actor(of: message, names: names) else { return message }
            let rest = String(message.dropFirst(actor.count))
            if event.type == "pay", rest.hasPrefix(" paid "), rest.hasSuffix(").") {
                let body = rest.dropFirst(" paid ".count).dropLast(").".count)
                if let range = body.range(of: " $0 (") {
                    if let count = event.paymentAssetCount, count > 0 {
                        return "\(actor) handed over \(count) \(count == 1 ? "card" : "cards") to \(body[..<range.lowerBound]) (\(body[range.upperBound...]))."
                    }
                    return "\(actor) had nothing to pay \(body[..<range.lowerBound]) (\(body[range.upperBound...]))."
                }
                if let cards = paidCards(event, variant) { return "\(message.dropLast()): \(cards)." }
            }
            if event.type == "debt_card_resolved", rest == " resolved a received debt card.", index > 0 {
                let previous = events[index - 1]
                if previous.type == "debt_repaid", let payer = self.actor(of: previous.message, names: names) {
                    let prefix = "\(payer) repaid \(actor) with "
                    if previous.message.hasPrefix(prefix), previous.message.hasSuffix(".") {
                        return "\(actor) kept the \(previous.message.dropFirst(prefix.count).dropLast())."
                    }
                }
            }
            return message
        }
    }

    /// "Brown property + $4": each property by name, everything else by what it was worth. Nil without any.
    private static func paidCards(_ event: GameEvent, _ variant: GameVariant) -> String? {
        let cards = (event.paymentCardIds ?? []).compactMap { Catalog.lookup($0, variant) }
        let properties = cards.compactMap { card -> String? in
            switch card.kind {
            case .property: card.color.map { "\($0.label) property" }
            case .wild: card.name
            default: nil
            }
        }
        guard !properties.isEmpty else { return nil }
        let rest = cards.filter { $0.kind != .property && $0.kind != .wild }.reduce(0) { $0 + ($1.moneyValue ?? $1.value) }
        return properties.joined(separator: ", ") + (rest > 0 ? " + $\(rest)" : "")
    }

    /// The newest line worth showing under the status, in the log's words.
    public static func latestLine(_ events: [GameEvent], playerNames: [String], variant: GameVariant = .classic, you: String? = nil) -> String? {
        let names = playerNames.sorted { $0.count > $1.count }
        return displayMessages(events, names: names, variant: variant).compactMap { $0 }.last.map { Wording.say($0, you: you) }
    }

    /// Newest turn first, and newest entry first within it.
    public static func turns(_ events: [GameEvent], playerNames: [String], finished: Bool = false, playerNamesByID: [PlayerId: String] = [:], variant: GameVariant = .classic, you: String? = nil) -> [LogTurn] {
        let names = playerNames.sorted { $0.count > $1.count }
        let messages = displayMessages(events, names: names, variant: variant)
        var turns: [LogTurn] = []
        var open = false
        for (index, event) in events.enumerated() {
            guard let message = messages[index] else { continue }
            if !open {
                turns.append(LogTurn(number: turns.count + 1, playerName: nil, entries: []))
                open = true
            }
            let engineActor = actor(of: message, names: names)
            let actor = engineActor != nil && engineActor == you ? "You" : engineActor
            if turns[turns.count - 1].playerName == nil { turns[turns.count - 1].playerName = actor }
            let covered = event.automatedForPlayerId.flatMap { playerNamesByID[$0] }
            let label = covered.map { "Bot for \($0)" }
            let shown: String
            if let label, let covered {
                shown = message.hasPrefix("\(covered) ")
                    ? label + String(message.dropFirst(covered.count))
                    : "\(label) · \(message)"
            } else {
                shown = message
            }
            turns[turns.count - 1].entries.append(LogEntry(id: index, message: Wording.phrase(shown, you: you), type: event.type, actor: label ?? actor))
            if event.type == "turn_passed" { open = false }
        }
        if open && !finished { turns[turns.count - 1].isCurrent = true }
        return turns.reversed().map { turn in
            var next = turn
            next.entries.reverse()
            return next
        }
    }
}
