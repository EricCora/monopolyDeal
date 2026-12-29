import DealEngine
import DealStats
import SwiftUI

/// Sized to its content. At accessibility sizes it may use all the room there is and scroll inside.
private struct PanelHeight: ViewModifier {
    @Environment(\.dynamicTypeSize) private var typeSize
    var limit: CGFloat

    func body(content: Content) -> some View {
        if typeSize.isAccessibilitySize {
            content.frame(maxHeight: max(0, limit))
        } else {
            content.fixedSize(horizontal: false, vertical: true)
        }
    }
}

extension TableSession {
    fileprivate func progressCaption(cardId: String, colors: [PropertyColor], excluding: String? = nil) -> String {
        viewer.map { RivalSets.progressCaption($0, variant, cardId: cardId, colors: colors, excluding: excluding) } ?? ""
    }
}

/// The floating panel for anything that interrupts normal play: paying, responding,
/// and choosing targets. Every case is built from the legal action list, and the last
/// case lists them plainly, so a player can never be stuck without a button.
struct PromptPanel: View {
    var session: any TableSession
    var actions: TableActions
    var ui: TableUI
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.scenePhase) private var scenePhase
    @Environment(AppModel.self) private var app
    /// What a skipped Accept let happen, shown for a few seconds.
    @State private var skipNotice: String?
    /// The answer already sent, so it is never sent twice, and the one to ask about after all.
    @State private var skipSent: String?
    @State private var skipRefused: String?
    /// The latest skipped Accept, and where in the history it was answered from.
    @State private var skipAsked: String?
    @State private var skipFrom = 0

    /// The response to give without asking. Nil once the table has refused it, and in the
    /// guided first game, where the player learns from every response.
    private var skip: Action? {
        guard !app.firstGameTips, !session.isReplay, !session.isSpectating, session.isViewersPrompt,
              let game = session.game, let viewerId = session.viewerId, skipRefused != SkipAccept.key(game) else { return nil }
        return SkipAccept.action(game, viewerId: viewerId, legal: session.legalActions)
    }

    private struct SkipKey: Equatable {
        var move: String?
        var ready: Bool
    }

    /// Pausing, leaving the app or anything else changing the table restarts or cancels the wait.
    private func answerAfterAMoment(_ action: Action) async {
        guard let game = session.game, let viewerId = session.viewerId, case .counter(let request) = game.pending else { return }
        let move = SkipAccept.key(game)
        skipAsked = move
        skipFrom = game.history.count
        skipNotice = SkipAccept.notice(request, game: game, viewerId: viewerId)
        guard !session.isPaused, scenePhase == .active, !session.actionInFlight else { return }
        if skipSent != move {
            try? await Task.sleep(for: .milliseconds(900))
            guard !Task.isCancelled else { return }
            skipSent = move
            actions.perform(action)
        }
        try? await Task.sleep(for: .seconds(4))
        if !Task.isCancelled { skipRefused = move }
    }

    private var isPropertyPick: Bool {
        switch session.game?.pending {
        case .slyDeal, .forcedDeal: true
        default: false
        }
    }

    private var isResponding: Bool {
        if case .counter = session.game?.pending { true } else { false }
    }

    @ViewBuilder
    var body: some View {
        Group {
            if let skip {
                // No panel: the notice says what happened while the answer goes in.
                Color.clear
                    .frame(width: 0, height: 0)
                    .task(id: SkipKey(move: session.game.map(SkipAccept.key), ready: !session.isPaused && scenePhase == .active && !session.actionInFlight)) {
                        await answerAfterAMoment(skip)
                    }
            } else if session.isViewersPrompt, !session.isPaused, case .counter(let request)? = session.game?.pending {
                CounterPanel(session: session, actions: actions, request: request)
                    .transition(.opacity.combined(with: .scale(scale: 0.96)))
            } else if session.isViewersPrompt, !session.isPaused, case .payment(let request)? = session.game?.pending {
                GeometryReader { proxy in
                    let compact = proxy.size.height < 430
                    VStack {
                        Spacer(minLength: 0)
                        PaymentPanel(session: session, actions: actions, ui: ui, request: request, compact: compact)
                            .padding(compact ? 10 : 14)
                            .frame(maxWidth: 620)
                            .modifier(PanelHeight(limit: proxy.size.height - 12))
                            .glassPanel(cornerRadius: 26, tint: Color.black.opacity(0.50))
                            .padding(.horizontal, 10)
                            .padding(.bottom, 6)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
                .transition(.move(edge: .bottom).combined(with: .opacity))
            } else if session.isViewersPrompt, !session.isPaused, let content = panelContent {
                if typeSize.isAccessibilitySize, isPropertyPick {
                    // Large text makes the two card rows taller than a phone, so they scroll.
                    GeometryReader { proxy in
                        VStack {
                            Spacer(minLength: 0)
                            ScrollView { VStack(spacing: 10) { content }.padding(14) }
                                .scrollBounceBehavior(.basedOnSize)
                                .frame(maxWidth: 620, maxHeight: proxy.size.height - 12)
                                .glassPanel(cornerRadius: 26, tint: Color.black.opacity(0.50))
                                .padding(.horizontal, 10)
                                .padding(.bottom, 6)
                        }
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                    }
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                } else {
                    VStack(spacing: 10) { content }
                        .padding(14)
                        .frame(maxWidth: 620)
                        .glassPanel(cornerRadius: 26, tint: Color.black.opacity(0.42))
                        .padding(.horizontal, 10)
                        .padding(.bottom, 6)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                }
            }
        }
        .animation(.snappy(duration: 0.32), value: session.prompt)

        // Always present, unlike the views above and below, so these changes are never missed.
        Color.clear
            .frame(width: 0, height: 0)
            .accessibilityHidden(true)
            // Once the response is over, a rematch or a loaded game may reach the same point again.
            .onChange(of: isResponding) {
                if !isResponding {
                    skipSent = nil
                    skipRefused = nil
                }
            }
            .onChange(of: skipNotice) {
                if let skipNotice { AccessibilityNotification.Announcement(skipNotice).post() }
            }

        // Its own layer, so it stays up after the response it reports has gone through.
        if let skipNotice {
            // Mid-table, so it never covers the status line that says whose turn it is.
            VStack {
                Spacer()
                Label(skipNotice, systemImage: "info.circle")
                    .font(.subheadline.weight(.bold))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 9)
                    .glassPanel(cornerRadius: 18, tint: Color.black.opacity(0.6))
                    .accessibilityIdentifier("skip.notice")
                Spacer()
            }
            .allowsHitTesting(false)
            // A steal names no card until the bot picks it, so the line is replaced once it has.
            .onChange(of: session.game?.history.count) {
                // Not `skipSent`: the Accept going through has already cleared it.
                guard let game = session.game, let viewerId = session.viewerId, skipAsked?.hasPrefix("\(game.createdAt):") == true else { return }
                if let loss = game.history.dropFirst(skipFrom).lazy.compactMap({ PromptCopy.lossLine(game, event: $0, viewerId: viewerId) }).first {
                    self.skipNotice = loss
                }
            }
            .task(id: skipNotice) {
                try? await Task.sleep(for: .seconds(4))
                if !Task.isCancelled { self.skipNotice = nil }
            }
        }
    }

    private var panelContent: AnyView? {
        guard let game = session.game else { return nil }
        switch game.pending {
        case .payment, .counter:
            return nil
        case .rent(let request):
            return AnyView(RentTargetPanel(session: session, actions: actions, request: request))
        case .slyDeal(let request):
            return AnyView(CardPickPanel(
                session: session,
                actions: actions,
                title: "Sly Deal",
                subtitle: "Take a property from \(session.playerName(request.targetPlayerId)).",
                groups: grouped { $0.type == .sly_deal_pick ? $0.cardId : nil },
                caption: { cardId, legal in
                    session.progressCaption(cardId: cardId, colors: legal.compactMap(\.action.destinationColor))
                }
            ))
        case .forcedDeal(let request):
            return AnyView(ForcedDealPanel(session: session, actions: actions, ui: ui, request: request))
        case .dealBreaker(let request):
            return AnyView(DealBreakerPanel(session: session, actions: actions, request: request))
        case .debtCard, .noMercy:
            return AnyView(noMercyContent(game))
        case nil:
            return nil
        }
    }

    /// Legal actions grouped by the card each one is about, keeping the engine's order.
    private func grouped(_ key: (Action) -> String?) -> [(cardId: String, legal: [LegalAction])] {
        var order: [String] = []
        var groups: [String: [LegalAction]] = [:]
        for legal in session.legalActions {
            guard let cardId = key(legal.action) else { continue }
            if groups[cardId] == nil { order.append(cardId) }
            groups[cardId, default: []].append(legal)
        }
        return order.map { ($0, groups[$0]!) }
    }

    @ViewBuilder
    private func noMercyContent(_ game: GameState) -> some View {
        if case .noMercy(let request) = game.pending {
            switch request.step {
            case "heist_pick":
                CardPickPanel(session: session, actions: actions, title: "Heist", subtitle: "Take a Bank card from \(session.playerName(request.targetPlayerId)).", groups: grouped { $0.cardId })
            case "market_crash_pick":
                CardPickPanel(session: session, actions: actions, title: "Market Crash", subtitle: "Take a property from \(session.playerName(request.targetPlayerId)).", groups: grouped { $0.cardId })
            case "repossession_keep":
                CardPickPanel(session: session, actions: actions, title: "Repossession", subtitle: "Choose the one property you keep. The rest go to other players.", groups: grouped { $0.cardId })
            case "tax_collector_keep":
                CardPickPanel(session: session, actions: actions, title: "Tax Collector", subtitle: "Choose the one Bank card you keep. The rest go to other players.", groups: grouped { $0.cardId })
            case "repossession_distribute", "tax_collector_distribute":
                DistributePanel(session: session, actions: actions, cardId: request.redistribution?.first?.cardId)
            case "tough_luck_choice":
                ChoiceListPanel(session: session, actions: actions, title: "Tough Luck", subtitle: "Choose which cards to take from \(session.playerName(request.targetPlayerId))'s hand.")
            default:
                ChoiceListPanel(session: session, actions: actions, title: "Your Move", subtitle: session.prompt?.text ?? "")
            }
        } else if case .debtCard(let request) = game.pending {
            VStack(spacing: 8) {
                PanelHeader(title: "Debt Repaid", subtitle: "\(session.playerName(request.debtorPlayerId)) gave you this card. Decide what to do with it.")
                CardView(cardId: request.cardId, variant: session.variant, width: 88)
                ChoiceListPanel(session: session, actions: actions, title: nil, subtitle: nil)
            }
        }
    }
}

struct PanelHeader: View {
    var title: String
    var subtitle: String

    var body: some View {
        VStack(spacing: 2) {
            Text(title)
                .font(.headline.weight(.heavy))
                .foregroundStyle(.white)
            Text(subtitle)
                .font(.footnote)
                .foregroundStyle(SoftWhite(0.88))
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: Payment

private struct PaymentPanel: View {
    var session: any TableSession
    var actions: TableActions
    var ui: TableUI
    var request: PaymentRequest
    var compact: Bool

    private struct PayableItem: Identifiable {
        var id: String { cardId }
        var cardId: String
        var index: Int
        var inCompleteSet: Bool
    }

    private var payer: PlayerState? { session.viewer }

    private func isPayable(_ cardId: String) -> Bool {
        !(session.variant == .no_mercy && Catalog.isEveryColorWild(cardId, session.variant))
    }

    /// Bank first (most valuable first), then properties, without the cards No Mercy forbids as payment.
    private var payableGroups: (bank: [PayableItem], properties: [PayableItem], all: [String]) {
        guard let payer else { return ([], [], []) }
        let variant = session.variant
        var bankItems: [PayableItem] = []
        var propItems: [PayableItem] = []
        var all: [String] = []

        for cardId in PaymentOrder.bankByValueDescending(payer.bank.filter(isPayable), variant) {
            bankItems.append(PayableItem(cardId: cardId, index: all.count, inCompleteSet: false))
            all.append(cardId)
        }
        for color in PropertyColor.allCases {
            for set in Engine.propertySets(payer, color, variant) {
                let complete = Engine.isCompletePropertySet(set.entries, color, variant)
                for entry in set.entries where isPayable(entry.cardId) {
                    propItems.append(PayableItem(cardId: entry.cardId, index: all.count, inCompleteSet: complete))
                    all.append(entry.cardId)
                }
            }
        }
        return (bankItems, propItems, all)
    }

    private var payable: [String] { payableGroups.all }

    private var shortfall: Bool { value(payable) < request.amount }
    // A shortfall includes each eligible asset, even a $0 Wild in Classic.
    private var selected: [String] { shortfall ? payable : ui.paymentCards.filter { payable.contains($0) } }
    private func value(_ cards: [String]) -> Int { cards.reduce(0) { $0 + Engine.cardMoneyValue($1, session.variant) } }

    private var canSubmit: Bool {
        shortfall || (!selected.isEmpty && value(selected) >= request.amount)
    }

    private var deltaBadge: (text: String, color: Color)? {
        let totalAvailable = value(payable)
        guard totalAvailable > 0 else { return nil }
        let selectedValue = value(selected)
        if shortfall { return ("All payable", Palette.success) }
        let remaining = max(request.amount - selectedValue, 0)
        let overpay = max(selectedValue - request.amount, 0)
        if remaining > 0 { return ("$\(remaining) left", Palette.gold) }
        if overpay > 0 { return ("+$\(overpay) over (no change)", Color(hex: 0xFF9A9E)) }
        return ("Exact", Palette.success)
    }

    @Environment(\.dynamicTypeSize) private var typeSize

    private var completing: Set<String> {
        session.game.map { RivalSets.completingCards($0, payable: payable, selected: selected) } ?? []
    }

    private var rival: PlayerState? { session.game?.players.first { $0.id == request.sourcePlayerId } }

    private var warning: String? {
        session.game.flatMap { RivalSets.warning(RivalSets.setsCompleted($0, paying: selected)) }
    }

    /// The header, their sets and the Pay button stay put. Only large text makes the middle scroll.
    var body: some View {
        let marked = completing
        VStack(spacing: compact ? 5 : 10) {
            header
            if let rival { RivalStrip(player: rival, variant: session.variant) }
            if typeSize.isAccessibilitySize {
                ScrollView { VStack(spacing: 6) { choices(marked); totals } }
            } else {
                choices(marked)
                totals
            }
            Button {
                let sorted = selected.sorted(by: paymentOrder)
                actions.perform(Action(.pay_request, playerId: request.targetPlayerId).setting(cards: sorted))
            } label: {
                Text(submitLabel)
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(!canSubmit)
            .accessibilityIdentifier("payment.submit")
        }
    }

    @ViewBuilder
    private var header: some View {
        let title = "Pay \(session.playerName(request.sourcePlayerId)) $\(request.amount)"
        if compact && !typeSize.isAccessibilitySize {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(title)
                    .font(.headline.weight(.heavy))
                    .foregroundStyle(.white)
                Text(displayText(reasonText))
                    .font(.footnote)
                    .foregroundStyle(SoftWhite(0.78))
                    .lineLimit(2)
            }
            .accessibilityElement(children: .combine)
        } else {
            PanelHeader(title: title, subtitle: displayText(reasonText))
        }
    }

    @ViewBuilder
    private func choices(_ marked: Set<String>) -> some View {
        let groups = payableGroups
        let hasBoth = !groups.bank.isEmpty && !groups.properties.isEmpty
        if let breakdown = request.rentCharge?.breakdown { RentModifierLine(breakdown: breakdown) }

        if payable.isEmpty {
            Text("You have nothing to pay with.")
                .font(.subheadline)
                .foregroundStyle(SoftWhite(0.8))
                .padding(.vertical, 8)
        } else {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(alignment: .bottom, spacing: 8) {
                    if !groups.bank.isEmpty {
                        cardGroup(title: hasBoth ? "Bank" : nil, items: groups.bank, marked: marked)
                    }
                    if hasBoth {
                        Divider()
                            .overlay(.white.opacity(0.22))
                            .frame(height: compact ? 58 : 84)
                            .padding(.horizontal, 2)
                    }
                    if !groups.properties.isEmpty {
                        cardGroup(title: hasBoth ? "Properties" : nil, items: groups.properties, marked: marked)
                    }
                }
                .padding(.top, compact ? 4 : 8)
                .padding(.horizontal, 6)
            }
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityIdentifier("payment.cards")
        }

        if let warning {
            Label(warning, systemImage: "exclamationmark.triangle.fill")
                .font(.footnote.weight(.bold))
                .foregroundStyle(Color(hex: 0xFF9A9E))
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(warning)
                .accessibilityIdentifier("payment.warning")
        }

        if let error = session.errorMessage {
            Text(error)
                .font(.caption.weight(.semibold))
                .foregroundStyle(Color(hex: 0xFF9A9E))
                .lineLimit(2)
                .accessibilityIdentifier("payment.error")
        }
    }

    private var totals: some View {
        HStack(spacing: 6) {
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 5) {
                    Text("Selected")
                        .font(.footnote.weight(.semibold))
                    Text("$\(value(selected))")
                        .font(.title3.weight(.black))
                        .foregroundStyle(value(selected) >= request.amount ? Palette.success : Palette.gold)
                        .contentTransition(.numericText())
                    Text("of $\(request.amount)")
                        .font(.footnote.weight(.semibold))
                }
                if let badge = deltaBadge {
                    Text(badge.text)
                        .font(.caption2.weight(.heavy))
                        .foregroundStyle(badge.color)
                }
            }
            Spacer()
            if !shortfall && !selected.isEmpty {
                Button {
                    withAnimation(.snappy) {
                        ui.paymentCards = []
                    }
                } label: {
                    Text("Clear").frame(minHeight: 30)
                }
                .font(.footnote.weight(.bold))
                .buttonStyle(.glass)
                .frame(minHeight: 44)
                .accessibilityIdentifier("payment.clear")
            }
            if !shortfall {
                Button {
                    if let game = session.game {
                        withAnimation(.snappy) {
                            ui.paymentCards = PaymentSelection.automatic(game)
                        }
                    }
                } label: {
                    Text("Auto-Select").frame(minHeight: 30)
                }
                .font(.footnote.weight(.bold))
                .buttonStyle(.glass)
                .frame(minHeight: 44)
                .accessibilityIdentifier("payment.auto")
            }
        }
        .foregroundStyle(.white)
    }

    private func cardGroup(title: String?, items: [PayableItem], marked: Set<String>) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            if let title {
                Text(title.uppercased())
                    .font(.system(size: 10, weight: .heavy))
                    .tracking(0.6)
                    .foregroundStyle(SoftWhite(0.65))
            }
            HStack(spacing: 8) {
                ForEach(items) { item in
                    let isSelected = selected.contains(item.cardId)
                    Button {
                        guard !shortfall else { return }
                        withAnimation(.snappy(duration: 0.2)) {
                            if isSelected {
                                ui.paymentCards.removeAll { $0 == item.cardId }
                            } else {
                                ui.paymentCards.append(item.cardId)
                            }
                        }
                        actions.tapFeedback()
                    } label: {
                        CardView(cardId: item.cardId, variant: session.variant, width: compact ? 50 : 78, assignedColor: session.assignedColor(of: item.cardId))
                            .overlay {
                                if isSelected {
                                    RoundedRectangle(cornerRadius: 7, style: .continuous)
                                        .strokeBorder(Palette.gold, lineWidth: 3)
                                }
                            }
                            .overlay(alignment: .bottomLeading) {
                                if item.inCompleteSet {
                                    Text("SET")
                                        .font(.system(size: 9, weight: .black))
                                        .foregroundStyle(Palette.ink)
                                        .padding(.horizontal, 5)
                                        .padding(.vertical, 2)
                                        .background(Capsule().fill(Palette.gold))
                                        .padding(4)
                                }
                            }
                            .overlay(alignment: .bottomTrailing) {
                                if marked.contains(item.cardId) {
                                    Image(systemName: "exclamationmark.triangle.fill")
                                        .font(.system(size: 11, weight: .black))
                                        .foregroundStyle(.white)
                                        .padding(3)
                                        .background(Circle().fill(Palette.danger))
                                        .padding(2)
                                }
                            }
                            .overlay(alignment: .topTrailing) {
                                if isSelected {
                                    Image(systemName: "checkmark.circle.fill")
                                        .symbolRenderingMode(.palette)
                                        .foregroundStyle(Palette.ink, Palette.gold)
                                        .font(.title3)
                                        .offset(x: 5, y: -5)
                                }
                            }
                            .offset(y: isSelected ? -4 : 0)
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("payment.card.\(item.index)")
                    .accessibilityLabel(cardAccessibilityLabel(item.cardId, inCompleteSet: item.inCompleteSet, completesTheirs: marked.contains(item.cardId)))
                    .accessibilityAddTraits(isSelected ? .isSelected : [])
                }
            }
        }
    }

    private func cardAccessibilityLabel(_ cardId: String, inCompleteSet: Bool, completesTheirs: Bool) -> String {
        var label = Catalog.card(cardId, session.variant).name
        if inCompleteSet { label += ", breaks complete set" }
        if completesTheirs, let game = session.game {
            let colors = RivalSets.setsAdded(game, by: cardId, selected: selected)
            label += ", would complete their \(colors.map(\.label).joined(separator: " and ")) set"
        }
        return label
    }

    private func paymentOrder(_ left: String, _ right: String) -> Bool {
        let delta = Engine.cardMoneyValue(left, session.variant) - Engine.cardMoneyValue(right, session.variant)
        return delta != 0 ? delta < 0 : left < right
    }

    private var reasonText: String {
        return shortfall && !payable.isEmpty ? "\(request.reason). Pay all \(payable.count) available asset\(payable.count == 1 ? "" : "s")." : request.reason
    }

    private var submitLabel: String {
        if payable.isEmpty { return "Pay Nothing" }
        if shortfall && value(selected) == 0 { return "Pay All Assets" }
        return "Pay $\(value(selected))"
    }
}

extension Action {
    func setting(cards: [String]) -> Action {
        var copy = self
        copy.cards = cards
        return copy
    }
}

/// Their sets, so a payment is chosen with them in view. Nothing here is tappable.
private struct RivalStrip: View {
    var player: PlayerState
    var variant: GameVariant

    var body: some View {
        let lanes = BoardLane.lanes(for: player, variant: variant)
        HStack(spacing: 4) {
            if lanes.isEmpty {
                Text("\(player.name) has no sets yet.")
                    .font(.caption)
                    .foregroundStyle(SoftWhite(0.7))
            }
            ForEach(lanes) { lane in
                let have = lane.entries.filter { [.property, .wild].contains(Catalog.card($0.cardId, variant).kind) }.count
                VStack(spacing: 1) {
                    Capsule().fill(lane.color.tint).frame(height: 4)
                    Text(lane.color.label)
                        .font(.caption2.weight(.semibold))
                        .lineLimit(1)
                        .minimumScaleFactor(0.5)
                    Text("\(min(have, lane.color.setSize))/\(lane.color.setSize)\(lane.isComplete ? " ✓" : "")")
                        .font(.caption.weight(.heavy))
                        .foregroundStyle(lane.isComplete ? Palette.gold : .white)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                }
                .foregroundStyle(.white)
                .padding(.horizontal, 3)
                .padding(.vertical, 3)
                .frame(maxWidth: 74)
                .background(RoundedRectangle(cornerRadius: 6, style: .continuous).fill(.white.opacity(0.08)))
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(lane.color.label), \(min(have, lane.color.setSize)) of \(lane.color.setSize)\(lane.isComplete ? ", complete" : "")")
            }
        }
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Their sets")
        .accessibilityIdentifier("rival.strip")
    }
}

// MARK: Response

private struct CounterPanel: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    var session: any TableSession
    var actions: TableActions
    var request: CounterRequest

    private var justSayNo: LegalAction? {
        session.legalActions.first { $0.action.type == .counter_response && $0.action.useJustSayNo == true }
    }

    private var allow: LegalAction? {
        session.legalActions.first { $0.action.type == .counter_response && $0.action.useJustSayNo != true }
    }

    private var copy: CounterCopy? {
        session.game.map { PromptCopy.counter(request, game: $0, viewerId: session.viewerId ?? request.awaitingPlayerId) }
    }

    /// In landscape the card is docked beside the decision. Keep the buttons outside the
    /// scrolling explanation so feedback and large text cannot cover them.
    var body: some View {
        GeometryReader { geometry in
            let compact = geometry.size.height < 430
            let cardWidth = compact
                ? min(116, geometry.size.height * 0.47 / CardView.aspect)
                : min(geometry.size.width * 0.62, geometry.size.height * 0.32 / CardView.aspect, 280)
            VStack(spacing: 10) {
                Spacer(minLength: 0)
                if compact {
                    HStack(alignment: .center, spacing: 12) {
                        card(width: cardWidth)
                        VStack(spacing: 8) {
                            // Scrolls only at the largest text sizes, so the stake is never cut off.
                            if typeSize.isAccessibilitySize {
                                ScrollView { explanation.frame(maxWidth: .infinity) }
                                    .frame(maxHeight: max(76, geometry.size.height - 170))
                            } else {
                                explanation.frame(maxWidth: .infinity)
                            }
                            responseButtons
                        }
                    }
                    .padding(12)
                    .frame(maxWidth: 620)
                    .glassPanel(cornerRadius: 26, tint: Color.black.opacity(0.58))
                } else {
                    card(width: cardWidth)
                    VStack(spacing: 10) {
                        explanation
                        responseButtons
                    }
                    .padding(14)
                    .frame(maxWidth: 620)
                    .glassPanel(cornerRadius: 26, tint: Color.black.opacity(0.58))
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 10)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Color.black.opacity(0.32).ignoresSafeArea())
        }
    }

    private func card(width: CGFloat) -> some View {
        CardView(cardId: request.chain.last?.cardId ?? request.actionCardId, variant: session.variant, width: width)
            .shadow(color: .black.opacity(0.55), radius: 15, y: 7)
    }

    private var explanation: some View {
        VStack(spacing: 4) {
            Text(copy?.heading ?? "")
                .font(.title3.weight(.heavy))
                .foregroundStyle(.white)
            Text(copy?.detail ?? "")
                .font(.subheadline)
                .foregroundStyle(SoftWhite(0.82))
        }
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityElement(children: .combine)
    }

    private var responseButtons: some View {
        VStack(spacing: 8) {
            if case .payment(let payment) = request.effect, let breakdown = payment.rentCharge?.breakdown {
                RentModifierLine(breakdown: breakdown)
            }
            if let justSayNo {
                Button {
                    actions.perform(justSayNo.action)
                } label: {
                    Label("Just Say No", systemImage: "hand.raised.fill")
                }
                .buttonStyle(PrimaryButtonStyle(tint: Palette.danger))
                .accessibilityIdentifier("counter.jsn")
            }
            if let allow {
                Button(request.chain.isEmpty ? "Accept" : "Let It Stand") {
                    actions.perform(allow.action)
                }
                .buttonStyle(SecondaryButtonStyle())
                .accessibilityIdentifier("counter.allow")
            }
        }
    }
}

// MARK: Target choices

private struct RentTargetPanel: View {
    var session: any TableSession
    var actions: TableActions
    var request: PendingRent

    var body: some View {
        VStack(spacing: 10) {
            PanelHeader(title: "Charge $\(request.amount) rent", subtitle: "Choose who pays for your \(request.color.label) set.")
            if let breakdown = request.rentCharge?.breakdown { RentModifierLine(breakdown: breakdown) }
            ForEach(Array(session.legalActions.enumerated()), id: \.offset) { index, legal in
                Button {
                    actions.perform(legal.action)
                } label: {
                    VStack(spacing: 1) {
                        Text(session.playerName(legal.targetPlayerId))
                            .font(.headline.weight(.semibold))
                        if legal.requiresPropertyTransfer == true {
                            Text("Can only pay with property").font(.caption).opacity(0.75)
                        }
                    }
                    .frame(maxWidth: .infinity, minHeight: 46)
                }
                .buttonStyle(.glass)
                .accessibilityIdentifier("prompt.\(index)")
            }
            if PromptCopy.canCancelPick(session.game?.pending, canUndo: session.canUndo) {
                CancelRentButton(session: session)
            }
        }
    }
}

/// Takes the rent card back. No other pick can be: a response window has already opened.
struct CancelRentButton: View {
    var session: any TableSession

    var body: some View {
        // Sized inside the label: a frame around the button leaves what can be tapped as small as before.
        Button { session.undo() } label: {
            Text("Cancel")
                .font(.headline.weight(.semibold))
                .frame(minWidth: 64, minHeight: 32)
        }
            .buttonStyle(.glass)
            .accessibilityLabel("Cancel rent")
            .accessibilityIdentifier("action.cancelRent")
    }
}

/// Shows the available cards. If a card can go to more than one place, a chooser follows.
private struct CardPickPanel: View {
    var session: any TableSession
    var actions: TableActions
    var title: String
    var subtitle: String
    var groups: [(cardId: String, legal: [LegalAction])]
    var caption: ((String, [LegalAction]) -> String)? = nil

    var body: some View {
        VStack(spacing: 10) {
            PanelHeader(title: title, subtitle: subtitle)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(Array(groups.enumerated()), id: \.element.cardId) { index, group in
                        let note = caption?(group.cardId, group.legal)
                        Button {
                            pick(group.cardId, group.legal)
                        } label: {
                            VStack(spacing: 3) {
                                CardView(cardId: group.cardId, variant: session.variant, width: 88, assignedColor: session.assignedColor(of: group.cardId))
                                if let note { ProgressCaption(text: note) }
                            }
                        }
                        .accessibilityLabel([Catalog.card(group.cardId, session.variant).name, note].compactMap { $0 }.joined(separator: ", "))
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("prompt.\(index)")
                    }
                }
                .padding(.horizontal, 2)
            }
        }
    }

    private func pick(_ cardId: String, _ legal: [LegalAction]) {
        actions.tapFeedback()
        if legal.count == 1 {
            actions.perform(legal[0].action)
            return
        }
        actions.ui.chooser = ChooserContent(
            cardId: cardId,
            title: Catalog.card(cardId, session.variant).name,
            note: nil,
            options: legal.enumerated().map { index, item in
                let destination = item.action.destinationColor?.label
                return CardOption(id: index, label: destination.map { "Put in \($0)" } ?? item.label, detail: nil, legal: item)
            }
        )
    }
}

private struct ProgressCaption: View {
    var text: String

    var body: some View {
        Text(text)
            .font(.caption2.weight(.bold))
            .foregroundStyle(SoftWhite(0.82))
            .lineLimit(1)
            .minimumScaleFactor(0.7)
    }
}

/// Both sides are on screen from the start and can be picked in either order.
/// The second pick performs the swap.
private struct ForcedDealPanel: View {
    var session: any TableSession
    var actions: TableActions
    var ui: TableUI
    var request: PendingDeal

    private var picks: [LegalAction] { session.legalActions.filter { $0.action.type == .forced_deal_pick } }

    private func cards(_ id: (Action) -> String?, _ color: (Action) -> PropertyColor?) -> [(id: String, color: PropertyColor)] {
        var seen = Set<String>()
        return picks.compactMap { legal in
            guard let card = id(legal.action), let color = color(legal.action), seen.insert(card).inserted else { return nil }
            return (card, color)
        }
    }

    private var hint: String {
        switch ui.forcedDealPick?.isGive {
        case nil: "Pick one of each, in either order."
        case true?: "Now pick what you take."
        case false?: "Now pick what you give."
        }
    }

    var body: some View {
        VStack(spacing: 8) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text("Forced Deal")
                    .font(.headline.weight(.heavy))
                    .foregroundStyle(.white)
                Text(hint)
                    .font(.footnote)
                    .foregroundStyle(SoftWhite(0.78))
            }
            .accessibilityElement(children: .combine)
            SectionTitle(text: "You take").accessibilityLabel("You take")
            row(cards(\.takeCardId, \.takeColor), isGive: false)
            SectionTitle(text: "You give").accessibilityLabel("You give")
            row(cards(\.giveCardId, \.giveColor), isGive: true)
        }
    }

    private func note(_ cardId: String) -> String {
        // Your progress once the swap is done, so the card you hand over doesn't count.
        let colors = picks.filter { $0.action.takeCardId == cardId }.compactMap(\.action.destinationColor)
        let giving = ui.forcedDealPick.flatMap { $0.isGive ? $0.cardId : nil }
        return session.progressCaption(cardId: cardId, colors: colors, excluding: giving)
    }

    private func tap(_ cardId: String, isGive: Bool) {
        actions.tapFeedback()
        let result = RivalSets.forcedDealTap(ui.forcedDealPick, ForcedDealPick(isGive: isGive, cardId: cardId), picks: picks)
        withAnimation(.snappy(duration: 0.2)) { ui.forcedDealPick = result.selection }
        if result.matches.count == 1 {
            actions.perform(result.matches[0].action)
        } else if let first = result.matches.first, let takeId = first.action.takeCardId {
            ui.chooser = ChooserContent(
                cardId: takeId,
                title: Catalog.card(takeId, session.variant).name,
                note: nil,
                options: result.matches.enumerated().map { index, item in
                    CardOption(id: index, label: item.action.destinationColor.map { "Put in \($0.label)" } ?? item.label, detail: nil, legal: item)
                }
            )
        }
    }

    private func row(_ cards: [(id: String, color: PropertyColor)], isGive: Bool) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(alignment: .top, spacing: 8) {
                ForEach(Array(cards.enumerated()), id: \.element.id) { index, card in
                    let selected = ui.forcedDealPick == ForcedDealPick(isGive: isGive, cardId: card.id)
                    let caption = isGive ? nil : note(card.id)
                    Button {
                        tap(card.id, isGive: isGive)
                    } label: {
                        VStack(spacing: 3) {
                            CardView(cardId: card.id, variant: session.variant, width: 66, assignedColor: card.color)
                                .overlay {
                                    if selected {
                                        RoundedRectangle(cornerRadius: 6, style: .continuous)
                                            .strokeBorder(Palette.gold, lineWidth: 3)
                                    }
                                }
                            if let caption { ProgressCaption(text: caption) }
                        }
                        .frame(minWidth: isGive ? 66 : 86)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel([Catalog.card(card.id, session.variant).name, caption].compactMap { $0 }.joined(separator: ", "))
                    .accessibilityAddTraits(selected ? .isSelected : [])
                    .accessibilityIdentifier("forced.\(isGive ? "give" : "take").\(index)")
                }
            }
            .padding(.horizontal, 2)
        }
        .fixedSize(horizontal: false, vertical: true)
    }
}

private struct DealBreakerPanel: View {
    var session: any TableSession
    var actions: TableActions
    var request: PendingDeal

    private var target: PlayerState? { session.game?.players.first { $0.id == request.targetPlayerId } }

    var body: some View {
        VStack(spacing: 10) {
            PanelHeader(title: "Deal Breaker", subtitle: "Take a complete set from \(session.playerName(request.targetPlayerId)).")
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(alignment: .top, spacing: 12) {
                    ForEach(Array(session.legalActions.enumerated()), id: \.offset) { index, legal in
                        if let target, let color = legal.action.color, let lane = BoardLane.lanes(for: target, variant: session.variant).first(where: { $0.color == color && $0.setId == legal.action.setId }) {
                            Button {
                                actions.perform(legal.action)
                            } label: {
                                SetLane(lane: lane, variant: session.variant, cardWidth: 58, space: nil) { _ in
                                    actions.perform(legal.action)
                                }
                            }
                            .buttonStyle(.plain)
                            .accessibilityIdentifier("prompt.\(index)")
                        }
                    }
                }
            }
            .fixedSize(horizontal: false, vertical: true)
        }
    }
}

private struct DistributePanel: View {
    var session: any TableSession
    var actions: TableActions
    var cardId: String?

    var body: some View {
        VStack(spacing: 10) {
            PanelHeader(title: "Give This Card Away", subtitle: "Choose who receives it.")
            if let cardId { CardView(cardId: cardId, variant: session.variant, width: 88) }
            ForEach(Array(session.legalActions.enumerated()), id: \.offset) { index, legal in
                Button(session.playerName(legal.action.recipientPlayerId)) {
                    actions.perform(legal.action)
                }
                .buttonStyle(SecondaryButtonStyle())
                .accessibilityIdentifier("prompt.\(index)")
            }
        }
    }
}

/// A plain list of whatever the rules allow. Also the fallback for anything unexpected.
private struct ChoiceListPanel: View {
    var session: any TableSession
    var actions: TableActions
    var title: String?
    var subtitle: String?

    var body: some View {
        VStack(spacing: 10) {
            if let title { PanelHeader(title: title, subtitle: subtitle ?? "") }
            ScrollView {
                VStack(spacing: 8) {
                    ForEach(Array(session.legalActions.enumerated()), id: \.offset) { index, legal in
                        Button(legal.label) {
                            actions.perform(legal.action)
                        }
                        .buttonStyle(SecondaryButtonStyle())
                        .accessibilityIdentifier("prompt.\(index)")
                    }
                }
            }
            .scrollBounceBehavior(.basedOnSize)
            .frame(height: min(CGFloat(session.legalActions.count) * 52, 280))
        }
    }
}
