import DealEngine
import DealStats
import Observation
import SwiftUI

/// Card travel on the landscape circuit table: a copy of each moved card flies from
/// where it was to where it is now. It draws above the table and never takes touches.
@MainActor @Observable final class CardTravel {
    struct Flight: Identifiable {
        let id = UUID()
        var move: CardMove
        /// The names of the places it leaves and reaches, fixed when it sets off.
        var start: String
        var end: String
    }

    nonisolated static let space = "cardTravel"

    var flights: [Flight] = []
    /// Where each card and pile was last laid out. A card that has left keeps its spot.
    @ObservationIgnored var frames: [String: CGRect] = [:]
    @ObservationIgnored private var seen: GameState?
    @ObservationIgnored private var viewer: PlayerId = ""
    @ObservationIgnored private var cache: (stamp: CardFeedbackCue.Stamp, moves: [CardMove])?

    #if DEBUG
    /// `-travelSeconds 3` slows flights down so a UI test can see one.
    let slowed = UserDefaults.standard.double(forKey: "travelSeconds")
    #else
    let slowed = 0.0
    #endif
    var seconds: Double { slowed > 0 ? slowed : CardTravelPlan.duration }

    /// The moves not yet shown, so a card is already hidden in the render that first
    /// lays it out in its new place.
    private func unseen(_ game: GameState) -> [CardMove] {
        guard let seen else { return [] }
        let stamp = CardFeedbackCue.Stamp(game)
        guard stamp != CardFeedbackCue.Stamp(seen) else { return [] }
        if let cache, cache.stamp == stamp { return cache.moves }
        let moves = CardTravelPlan.moves(before: seen, after: game, viewer: viewer)
        cache = (stamp, moves)
        return moves
    }

    /// Whether the card in its new place should wait for its copy to arrive.
    func hides(_ cardId: String, in game: GameState?) -> Bool {
        if flights.contains(where: { $0.move.cardId == cardId }) { return true }
        guard let game else { return false }
        return unseen(game).contains { $0.cardId == cardId }
    }

    func follow(_ game: GameState, viewer: PlayerId) {
        if viewer != self.viewer {
            // Another hand is on the table now: nothing already in the air may land in it.
            self.viewer = viewer
            flights = []
            seen = game
            cache = nil
            return
        }
        let moves = unseen(game)
        let before = seen ?? game
        seen = game
        cache = nil
        guard !moves.isEmpty else { return }
        // A card that moves again replaces its copy, so there's never a second one.
        flights.removeAll { flight in moves.contains { $0.cardId == flight.move.cardId } }
        flights += moves.map { move in
            Flight(move: move,
                   start: CardTravelPlan.spot(move.from, cardId: move.cardId, in: before, viewer: viewer),
                   end: CardTravelPlan.spot(move.to, cardId: move.cardId, in: game, viewer: viewer))
        }
    }

    func finish(_ id: UUID) { flights.removeAll { $0.id == id } }
}

extension EnvironmentValues {
    @Entry var cardTravel: CardTravel?
}

extension View {
    /// Remembers where this view is, as an end point for card travel.
    func travelSpot(_ key: String?, in travel: CardTravel?) -> some View {
        onGeometryChange(for: CGRect.self) { $0.frame(in: .named(CardTravel.space)) } action: { frame in
            if let key { travel?.frames[key] = frame }
        }
    }
}

struct CardTravelLayer: View {
    var travel: CardTravel
    var variant: GameVariant
    var viewer: PlayerId

    var body: some View {
        ZStack(alignment: .topLeading) {
            ForEach(travel.flights) { flight in
                TravellingCard(flight: flight, travel: travel, variant: variant, viewer: viewer)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .allowsHitTesting(false)
    }
}

private struct TravellingCard: View {
    @Environment(AppModel.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var flight: CardTravel.Flight
    var travel: CardTravel
    var variant: GameVariant
    var viewer: PlayerId

    @State private var from: CGRect?
    @State private var to: CGRect?
    @State private var arrived = false
    @State private var lifted = false

    private var still: Bool { reduceMotion || app.preferences.reducedEffects }
    private static let baseWidth: CGFloat = 80

    /// A hand card keeps its own size; seats, banks, sets and piles take a small card.
    private func width(of place: CardPlace, _ frame: CGRect) -> CGFloat {
        if case .hand(let id) = place, id == viewer { return frame.width }
        return 37
    }

    var body: some View {
        ZStack(alignment: .topLeading) {
            if let from {
                let to = to ?? from
                if still {
                    // No travel: the old spot fades out as the new one fades in.
                    card(at: from, flight.move.from).opacity(arrived ? 0 : 1)
                    card(at: to, flight.move.to).opacity(arrived ? 1 : 0)
                } else {
                    let distance = hypot(to.midX - from.midX, to.midY - from.midY)
                    let lift = min(16, distance * 0.06, max(0, min(from.midY, to.midY) - 36))
                    card(at: arrived ? to : from, arrived ? flight.move.to : flight.move.from)
                        .offset(y: lifted ? -lift : 0)
                }
            }
        }
        .task {
            // Where it left from is known now; where it lands needs one layout pass.
            let start = travel.frames[flight.start]
            from = start
            try? await Task.sleep(for: .milliseconds(20))
            let end = travel.frames[flight.end]
            guard start != nil, let end else { return travel.finish(flight.id) }
            to = end
            let seconds = still ? CardTravelPlan.crossFade : travel.seconds
            let delay = still ? 0 : flight.move.delay
            if !still {
                withAnimation(.easeInOut(duration: seconds / 2).repeatCount(2, autoreverses: true).delay(delay)) {
                    lifted = true
                }
            }
            withAnimation(.easeInOut(duration: seconds).delay(delay)) { arrived = true }
            try? await Task.sleep(for: .seconds(seconds + delay))
            travel.finish(flight.id)
        }
    }

    private func card(at frame: CGRect, _ place: CardPlace) -> some View {
        CardView(cardId: flight.move.cardId, variant: variant, width: Self.baseWidth)
            .shadow(color: .black.opacity(0.4), radius: 8, y: 5)
            .scaleEffect(width(of: place, frame) / Self.baseWidth)
            .position(x: frame.midX, y: frame.midY)
            .accessibilityElement(children: .ignore)
            .accessibilityIdentifier("table.travel")
            // Decorative: the real card is what VoiceOver reads.
            .accessibilityHidden(travel.slowed == 0)
    }
}
