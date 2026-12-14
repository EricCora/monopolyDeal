import DealStats
import SwiftUI

/// A read-only lens over a finished replay. The table, its orientation and
/// the ordinary watch-only route don't gain any live coaching controls.
struct GameReviewPanel: View {
    let model: GameReviewModel
    let palette: CircuitPalette
    let canPractice: Bool
    let prompt: String?
    let onWatch: (Int) -> Void
    let onPractice: (Int) -> Void
    let onClose: () -> Void
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var help = false
    @State private var ledger = false
    @State private var dataIndex: Int?

    private var ready: Bool { model.phase == .ready && !model.decisions.isEmpty }
    private var dataOpen: Bool { dataIndex == model.index }

    var body: some View {
        GeometryReader { proxy in
            let compact = proxy.size.height < 530
            let stacked = proxy.size.width < 552 || typeSize.isAccessibilitySize
            VStack(spacing: compact ? 4 : 12) {
                header(stacked: stacked)
                if !ready { message }
                else if help { method }
                else if ledger { decisionsList }
                else if stacked {
                    ScrollView {
                        VStack(spacing: 14) {
                            progress
                            accuracy
                            selection(compact: false, scroll: false)
                            overview(compact: false)
                        }
                    }
                } else {
                    HStack(alignment: .top, spacing: compact ? 9 : 16) {
                        ScrollView { overview(compact: compact, fewRows: proxy.size.height < 378) }
                            .frame(maxWidth: .infinity)
                        selection(compact: compact, scroll: true)
                            .frame(maxWidth: .infinity)
                    }
                }
            }
            .frame(maxWidth: 1120, maxHeight: .infinity, alignment: .top)
            .padding(.horizontal, compact ? 10 : 18)
            .padding(.top, compact ? 2 : 12)
            .padding(.bottom, compact ? 6 : 16)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        }
        .background(palette.night.gradient, ignoresSafeAreaEdges: .all)
        .foregroundStyle(palette.text)
        .fontDesign(.rounded)
        .tint(palette.accent)
        .accessibilityAddTraits(.isModal)
        .onChange(of: model.index) { dataIndex = nil }
        .accessibilityAction(.escape) {
            if help { help = false }
            else if ledger { ledger = false }
            else if dataOpen { dataIndex = nil }
            else { onClose() }
        }
    }

    private func header(stacked: Bool) -> some View {
        HStack(spacing: 6) {
            ViewThatFits(in: .horizontal) {
                Label("Game Review", systemImage: "chart.line.uptrend.xyaxis")
                    .labelStyle(.titleAndIcon).fixedSize()
                Text("Review")
            }
            .font(.headline.weight(.black))
            .accessibilityAddTraits(.isHeader)
            .accessibilityIdentifier("review.title")
            if ready && !stacked {
                Divider().frame(height: 22).overlay(palette.secondary.opacity(0.18))
                progress
            }
            Spacer(minLength: 0)
            if ready {
                if !stacked { accuracy }
                icon(help ? "arrow.backward" : "info.circle.fill", help ? "Back to decisions" : "How to read this review") {
                    help.toggle()
                }
                .accessibilityIdentifier("review.info")
            }
            icon("xmark", "Close review", action: onClose)
                .accessibilityIdentifier("review.close")
        }
    }

    private func icon(_ symbol: String, _ name: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.body.weight(.bold))
                .frame(width: 36, height: 36)
                .background(palette.seat, in: Circle())
                .overlay(Circle().strokeBorder(palette.secondary.opacity(0.35)))
                .frame(width: 44, height: 44)
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(name)
    }

    private var progress: some View {
        let checked = model.checked
        let count = model.decisions.count
        return HStack(spacing: 4) {
            VStack(alignment: .leading, spacing: 3) {
                Text("\(checked) of \(count) checked")
                    .font(.caption.weight(.semibold).monospacedDigit())
                    .foregroundStyle(palette.secondary)
                ProgressView(value: Double(checked), total: Double(max(1, count)))
                    .frame(width: 80)
                    .accessibilityHidden(true)
            }
            .accessibilityIdentifier("review.progress")
            if model.busy || model.incomplete {
                Button {
                    if model.busy { model.pause() } else { model.seek(model.index) }
                } label: {
                    Image(systemName: model.busy ? "pause.fill" : "play.fill")
                        .font(.footnote.bold()).foregroundStyle(palette.accent)
                        .frame(width: 36, height: 32)
                        .background(palette.field, in: Capsule())
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("review.progress.toggle")
                .accessibilityLabel(model.busy ? "Pause review" : "Continue review")
            }
        }
    }

    private var accuracy: some View {
        let grade = model.graded
        let score: String
        let scope: String
        switch model.tier {
        case .conditional:
            score = grade?.accuracy.map { model.checked < model.decisions.count ? "\($0)% early accuracy" : "\($0)% accuracy" } ?? "Accuracy withheld"
            scope = grade.map { "\($0.low)–\($0.high)% · \($0.evaluated)/\($0.total) graded" } ??
                (model.busy ? "Checking evidence" : "No clear comparisons")
        case .illustrative:
            score = "Simulation only"
            scope = "Wins / trials · No score"
        case .withhold:
            score = "Odds withheld"
            scope = "Comparisons only"
        }
        return VStack(alignment: .trailing, spacing: 1) {
            Text(score)
                .font(.subheadline.weight(.black))
                .foregroundStyle(palette.accent)
            Text(scope).font(.caption2.weight(.semibold)).foregroundStyle(palette.secondary)
        }
        .monospacedDigit()
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("review.accuracy")
    }

    private func overview(compact: Bool, fewRows: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: compact ? 4 : 10) {
            if model.tier == .withhold {
                Text("Comparisons only").font(.subheadline.weight(.heavy))
                Text("The model isn’t reliable enough for odds or a score under these rules. You can still inspect tested choices and immediate outcomes.")
                    .font(.caption.weight(.medium)).foregroundStyle(palette.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            } else {
                GameReviewChart(model: model, palette: palette, compact: compact)
            }
            Button { ledger = true } label: {
                HStack {
                    Text("Key moments").font(.subheadline.weight(.heavy))
                    Spacer(minLength: 4)
                    Text("View all \(model.decisions.count)").font(.footnote.weight(.bold)).foregroundStyle(palette.accent)
                    Image(systemName: "chevron.forward").font(.caption.bold()).foregroundStyle(palette.accent)
                }
                .frame(minHeight: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("See all decisions")
            .accessibilityIdentifier("review.all")
            ForEach(model.keyMoments.prefix(fewRows ? 2 : 3)) { choice in moment(choice) }
            if !compact {
                Text("Model estimates. Perfect play may differ.")
                    .font(.caption.weight(.medium)).foregroundStyle(palette.secondary)
            }
        }
        .padding(1)
    }

    private var decisionsList: some View {
        let awards = model.decisions.compactMap { model.frames[$0.index]?.reviewAward }
        let blunders = awards.filter { $0 == .blunder }.count
        let brilliants = awards.filter { $0 == .brilliant }.count
        return ScrollView {
            LazyVStack(alignment: .leading, spacing: 6) {
                HStack {
                    Button {
                        ledger = false
                    } label: {
                        Label("Back to review", systemImage: "arrow.backward").font(.subheadline.bold())
                            .frame(minHeight: 44).contentShape(Rectangle())
                    }
                    .accessibilityIdentifier("review.back")
                    Spacer(minLength: 8)
                    if model.tier != .withhold {
                        Text("Blunders \(blunders) · Brilliant \(brilliants)")
                            .font(.subheadline.weight(.heavy)).multilineTextAlignment(.trailing)
                    }
                }
                Text(model.tier == .illustrative ? "Your moves in order · Simulated wins after your choice" :
                        (model.tier == .conditional ? "Your moves in order · Model win chance after your choice" :
                            "Your moves in order · Comparisons only"))
                    .font(.caption.weight(.semibold)).foregroundStyle(palette.secondary)
                ForEach(model.decisions) { choice in moment(choice, expanded: true) }
            }
            .padding(.bottom, 4)
        }
    }

    private func moment(_ choice: GameReviewDecision, expanded: Bool = false) -> some View {
        let current = choice.index == model.index
        let frame = model.frames[choice.index]
        let gain = frame?.choiceLabel(expanded: expanded) ?? (expanded ? "Not checked" : "View")
        let odds = frame?.detail?.after.display(model.tier)
        let stack = expanded && (typeSize.isAccessibilitySize || UIDevice.current.userInterfaceIdiom == .phone)
        return Button {
            ledger = false
            dataIndex = nil
            model.seek(choice.index)
        } label: {
            HStack(spacing: 6) {
                let layout = stack ? AnyLayout(VStackLayout(alignment: .leading, spacing: 2)) : AnyLayout(HStackLayout(spacing: 8))
                layout {
                    Text(expanded ? "Turn \(choice.turn) · #\(choice.index + 1)" : "T\(choice.turn)")
                        .font(.caption.weight(.black)).foregroundStyle(palette.accent)
                    Text(choice.played).font(.subheadline.weight(.bold))
                        .lineLimit(typeSize.isAccessibilitySize || expanded ? nil : 2)
                }
                Spacer(minLength: 0)
                VStack(alignment: .trailing, spacing: 2) {
                    if expanded { Text(odds ?? "—").font(.subheadline.weight(.heavy).monospacedDigit()) }
                    Text(gain)
                        .font(.caption.weight(.semibold).monospacedDigit())
                        .foregroundStyle(current ? palette.accent : palette.secondary)
                }
                .fixedSize(horizontal: !typeSize.isAccessibilitySize, vertical: true)
                Image(systemName: current ? "checkmark" : "chevron.forward")
                    .font(.caption.bold()).foregroundStyle(current ? palette.accent : palette.secondary)
            }
            .multilineTextAlignment(.leading)
            .padding(.horizontal, 10).padding(.vertical, 4)
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .background(current ? palette.field : palette.seat, in: RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(current ? palette.accent : .clear, lineWidth: 1.3))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Turn \(choice.turn), move \(choice.index + 1), \(choice.played). \(expanded ? odds ?? "" : "") \(gain.replacingOccurrences(of: "pp", with: "percentage points"))")
        .accessibilityAddTraits(current ? .isSelected : [])
        .accessibilityIdentifier(expanded ? "review.row.\(choice.index)" : "review.moment.\(choice.index)")
    }

    private func selection(compact: Bool, scroll: Bool) -> some View {
        VStack(spacing: compact ? 2 : 8) {
            HStack(spacing: 4) {
                step(previous: true)
                Spacer(minLength: 0)
                Text(model.decision.map { "Turn \($0.turn) · Move \(model.index + 1)" } ?? "Replay position \(model.index)")
                    .textCase(.uppercase).tracking(0.7)
                    .font(.caption.weight(.black).monospacedDigit())
                    .multilineTextAlignment(.center)
                    .foregroundStyle(palette.accent)
                    .accessibilityIdentifier("review.position")
                Spacer(minLength: 0)
                step(previous: false)
            }
            if scroll {
                ScrollView { evidence(compact: compact) }
                    .id("\(model.index):\(dataOpen)")
                    .frame(maxHeight: .infinity)
            } else {
                evidence(compact: compact)
            }
            let style = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(spacing: 6)) : AnyLayout(HStackLayout(spacing: 6))
            style {
                if model.frames[model.index]?.detail?.alternatives.isEmpty == false {
                    Button { dataIndex = dataOpen ? nil : model.index } label: {
                        Group {
                            if compact && !typeSize.isAccessibilitySize {
                                Image(systemName: dataOpen ? "arrow.backward" : "list.bullet")
                            } else {
                                Label(dataOpen ? "Back" : "Data", systemImage: dataOpen ? "arrow.backward" : "list.bullet")
                                    .padding(.horizontal, 8)
                            }
                        }
                        .font(.subheadline.weight(.bold))
                        .frame(minWidth: 44, minHeight: 44)
                        .foregroundStyle(palette.accent)
                        .background(palette.field, in: RoundedRectangle(cornerRadius: 12))
                        .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(dataOpen ? palette.accent : palette.secondary.opacity(0.32)))
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("review.compare")
                    .accessibilityLabel(dataOpen ? "Back to move estimates" : "Compare tested moves")
                }
                action("See in replay", primary: false) { onWatch(model.index) }
                    .accessibilityIdentifier("review.watch")
                if canPractice && model.decision != nil {
                    action("Try another move", primary: true) { onPractice(model.index) }
                        .accessibilityIdentifier("review.practice")
                        .accessibilityHint("Continue in practice without changing your result or stats.")
                }
            }
            .padding(.top, compact ? 3 : 5)
        }
        .padding(.horizontal, compact ? 9 : 15)
        .padding(.bottom, compact ? 8 : 14)
        .background(palette.seat, in: RoundedRectangle(cornerRadius: 16))
        .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(palette.secondary.opacity(0.28)))
    }

    private func step(previous: Bool) -> some View {
        let choice = previous ? model.previous : model.next
        return Button {
            if let choice { model.seek(choice.index) }
        } label: {
            Image(systemName: previous ? "chevron.backward" : "chevron.forward")
                .font(.subheadline.weight(.bold)).foregroundStyle(palette.accent)
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .opacity(choice == nil ? 0.35 : 1)
        .disabled(choice == nil)
        .accessibilityLabel(previous ? "Previous decision" : "Next decision")
        .accessibilityIdentifier(previous ? "review.previous" : "review.next")
    }

    @ViewBuilder
    private func evidence(compact: Bool) -> some View {
        if let frame = model.frames[model.index] {
            GameReviewEvidence(
                frame: frame, decision: model.decision, next: model.frames[model.index + 1]?.position,
                palette: palette, busy: model.busy, compact: compact, dataOpen: dataOpen, prompt: prompt
            ).id(model.index)
        } else {
            let unsupported = model.skipped.contains(model.index)
            VStack(alignment: .leading, spacing: 12) {
                if let choice = model.decision {
                    Text(choice.played).font(.headline.weight(.heavy))
                }
                if model.busy && !unsupported { ProgressView().controlSize(.small) }
                Text(unsupported ? "Not enough visible information to evaluate this position." :
                     (model.busy ? "Simulating possible deals on your device…" : "No estimate for this position."))
                    .font(.subheadline.weight(.medium)).foregroundStyle(palette.secondary)
                if !model.busy && !unsupported {
                    action("Try again", primary: false) { model.seek(model.index) }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, 6)
        }
    }

    private func action(_ title: String, primary: Bool, perform: @escaping () -> Void) -> some View {
        Button(action: perform) {
            Text(title)
                .font(.subheadline.weight(.bold))
                .multilineTextAlignment(.center)
                .foregroundStyle(primary ? palette.night : palette.text)
                .padding(.horizontal, 5).padding(.vertical, 4)
                .frame(maxWidth: .infinity, minHeight: 44)
                .background(primary ? palette.accent : palette.field, in: RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(palette.secondary.opacity(0.32)))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private var message: some View {
        let loading = model.phase == .loading
        let failed = model.phase == .failed
        return ScrollView {
            VStack(spacing: 14) {
                if loading { ProgressView() }
                Text(loading ? "Finding your decisions…" : (failed ? "Review interrupted" : "Watch only"))
                    .font(.title2.weight(.black))
                Text(loading ? "Checking this finished game on your device." :
                    (failed ? "The estimates could not load. Your result is safe." :
                        "This recording has no supported decisions to review. You can still watch the replay."))
                    .font(.subheadline.weight(.medium)).foregroundStyle(palette.secondary)
                if failed { action("Try again", primary: true) { model.seek() } }
                if !loading { action("Watch Replay", primary: false) { onWatch(0) } }
                action(loading ? "Cancel" : "Back", primary: false, perform: onClose)
            }
            .multilineTextAlignment(.center)
            .frame(maxWidth: 380)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 10)
        }
    }

    private var method: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                if model.tier == .illustrative {
                    Text("Simulation only. These rules or bots don’t have enough validation to show calibrated odds or an accuracy score. The chart shows trial win rates; counts are wins over trials.")
                } else if model.tier == .withhold {
                    Text("Comparisons only. This model is not reliable enough for odds, grades or awards under these rules.")
                }
                heading("What did you know at the time?")
                Text("Each dot is one of your decisions. Before the move, the model plays from your seat. After your choice, it plays your move first on the same possible deals. No peeking at the actual draw or other hands.")
                Text("Shading and ranges show 95% simulation intervals, not guaranteed odds against a person. Each estimate uses the displayed number of possible deals. Two styles of play test how comparisons depend on the whole table’s choices. Unseen cards are sampled from compatible deals. The model assumes blind draws and can miss clues. Gaps mean no usable estimate yet.")
                Text("Odds and differences use the usual bot model. Comparison ranges also allow for more aggressive play. A supported difference means both styles agree on the direction, not the size.")
                Text("Smoothed odds = (wins + ½) ÷ (trials + 1), rounded to whole percentages and limited to 1–99%. That’s why differences can vary slightly from raw win rates. Only a known outcome earns 0% or 100%.")
                heading("What else could you have played?")
                Text("Regret is the estimated chance of winning you gave up versus the strongest supported alternative tested. One percentage point (pp) is the gap from 50% to 51%. New information at the next position is separate.")
                Text("Wins now or Loses now means the move itself visibly ends the game. This needs no simulation. A winning move can exist without a blunder: another move might still win later.")
                Text("Blunder means at least 10 points were at stake, even after allowing for uncertainty across the match. Brilliant requires an unexpected play that clearly beats every other choice by at least 10 points. Close calls get neither label.")
                heading("What does accuracy mean?")
                Text("Start at 100 and subtract the average points left on the table against tested moves. Only complete comparisons with a clear difference and stable results across both styles count. Close options still contribute to that decision’s range. The range accounts for uncertainty across the match. A high score on a few decisions does not mean perfect play.")
                Text("Only finished solo games are reviewed. Try another move to practice from the original position. Your result, history and stats stay the same.")
            }
            .font(.subheadline.weight(.medium))
            .foregroundStyle(palette.secondary)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: 680, alignment: .leading)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 8)
        }
        .accessibilityIdentifier("review.method")
    }

    private func heading(_ text: String) -> some View {
        Text(text).font(.headline.weight(.black)).foregroundStyle(palette.accent).accessibilityAddTraits(.isHeader)
    }
}
