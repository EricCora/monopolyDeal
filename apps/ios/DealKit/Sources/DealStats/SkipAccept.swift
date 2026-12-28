import DealEngine

/// Against bots, a response with only one answer is given for you, out loud. Mirrors `autoAccept.ts`.
public enum SkipAccept {
    /// The one answer to give, or nil when the player should be asked.
    public static func action(_ game: GameState, viewerId: PlayerId, legal: [LegalAction]) -> Action? {
        guard case .counter(let request) = game.pending, request.awaitingPlayerId == viewerId,
              // Another person must never learn anything from how fast an answer came.
              game.players.allSatisfy({ $0.id == viewerId ? $0.controller != .bot : $0.controller == .bot }),
              legal.count == 1, let only = legal.first?.action,
              only.type == .counter_response, only.useJustSayNo != true else { return nil }
        return only
    }

    public static func notice(_ request: CounterRequest, game: GameState, viewerId: PlayerId) -> String {
        let heading = PromptCopy.counter(request, game: game, viewerId: viewerId).heading
        return request.chain.isEmpty ? "\(heading) on you." : "\(heading)."
    }
}
