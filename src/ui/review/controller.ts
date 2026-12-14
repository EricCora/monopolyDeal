import type { GameReplayLog } from '../../persistence/replays';
import type { MatchRecordV1 } from '../../stats/types';
import { frameAt, keyMoments, type ReviewResult, type ReviewSession, type ReviewSnapshot } from './model';

export type ReviewFactory = (log: GameReplayLog, source: MatchRecordV1) => ReviewSession;
export type ReviewPhase = 'loading' | 'ready' | 'unavailable' | 'failed';
type Mode = 'panel' | 'paused' | 'playing';

/** A cheap entry filter. Replay and the worker independently verify the complete original. */
export function canOfferReview(log: GameReplayLog, source?: MatchRecordV1): source is MatchRecordV1 {
  if (!source?.winnerId || !source.id || source.surface !== 'local' || source.roomCode != null
    || (source.mode !== 'hot_seat' && source.mode !== 'practice') || !source.variant
    || (source.variant !== 'classic' && source.variant !== 'no_mercy')
    || source.variant !== log.initial?.variant || source.startedAt !== log.initial.createdAt
    || ('id' in log && log.id !== source.id) || ('mode' in log && log.mode != null && log.mode !== source.mode)
    || ('endedAt' in log && log.endedAt !== source.endedAt) || ('turnBased' in log && log.turnBased)
    || !log.actions?.length || log.actions.length > 1024 || !Array.isArray(log.initial.players)
    || log.initial.deckVersion !== 'v1' || !Array.isArray(source.players)
    || source.players.length !== log.initial.players.length) return false;
  const humans = log.initial.players.filter((player) => player?.controller === 'human');
  return humans.length === 1 && source.viewerWon === (humans[0].id === source.winnerId)
    && log.initial.players.length >= 2 && log.initial.players.length <= 5
    && log.initial.players.every((p, i) => p?.name === source.players[i] && (p === humans[0] || p?.controller === 'bot'));
}

export interface ReviewState extends ReviewSnapshot {
  phase: ReviewPhase;
  busy: boolean;
  index: number;
  incomplete: boolean;
  skipped: ReadonlySet<number>;
}

const initial: ReviewState = {
  phase: 'loading', index: 0, busy: true, incomplete: false, decisions: [], frames: new Map(), skipped: new Set(),
};

/** One owner per opt-in replay. A seek replaces work, it never queues behind a chart. */
export class ReviewController {
  private session?: ReviewSession;
  private readonly create: () => ReviewSession;
  private readonly last: number;
  private state = initial;
  private revision = 0;
  private subscribers = new Set<() => void>();

  constructor(create: () => ReviewSession, last: number) {
    this.create = create;
    this.last = last;
  }

  subscribe = (notify: () => void) => {
    this.subscribers.add(notify);
    return () => { this.subscribers.delete(notify); };
  };

  snapshot = () => this.state;

  private update(values: Partial<ReviewState>) {
    this.state = { ...this.state, ...values };
    this.subscribers.forEach((notify) => notify());
  }

  close() {
    this.revision++;
    this.session?.close();
    this.session = undefined;
    this.state = initial;
  }

  async start(index?: number, mode: Mode = 'panel') {
    this.close();
    const revision = this.revision;
    this.update(initial);
    try {
      const session = this.create();
      this.session = session;
      const list = await session.review();
      if (revision !== this.revision) return;
      if (list.version !== 1 || list.status === 'unavailable') {
        this.update({ phase: 'failed', busy: false });
      } else if (list.status !== 'ready' || !list.decisions.length) {
        this.update({ phase: 'unavailable', busy: false });
      } else {
        const moments = keyMoments({ decisions: list.decisions, frames: new Map() });
        const selection = index ?? moments[0].index;
        this.update({ phase: 'ready', qualification: list.qualification, decisions: list.decisions, index: selection });
        await this.seek(selection, mode);
      }
    } catch {
      if (revision === this.revision) this.update({ phase: 'failed', busy: false });
    }
  }

  pause() {
    this.revision++;
    this.session?.cancel();
    this.update({ busy: false, incomplete: true });
  }

  /** Panel: selected decision first, next-position context, then highlights and the rest.
   * Replay: position-only and a small lookahead. No guesses on a cache miss. */
  async seek(index: number, mode: Mode = 'panel', debounce = false) {
    if (!Number.isSafeInteger(index) || index < 0 || index > this.last) return;
    const session = this.session;
    if (!session || this.state.phase !== 'ready') return this.start(index, mode);
    const revision = ++this.revision;
    session.cancel();
    this.update({ index, busy: true, incomplete: false });
    if (debounce) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      if (revision !== this.revision) return;
    }

    const decisions = this.state.decisions;
    const isDecision = new Set(decisions.map((d) => d.index));
    const targets = new Map<number, boolean>();
    targets.set(index, mode === 'panel' && isDecision.has(index));
    if (mode === 'panel') {
      if (isDecision.has(index)) targets.set(index + 1, false);
      for (const choice of [...keyMoments(this.state), ...decisions.slice().reverse()]) targets.set(choice.index, true);
    } else {
      for (const target of [index + 1, index + 2]) if (target <= this.last) targets.set(target, false);
    }
    // A user can continue a long game. Never leave an unattended, battery-heavy loop.
    const stopAt = Date.now() + 30000;
    let count = 0;
    let incomplete = false;
    for (const [target, full] of targets) {
      if (revision !== this.revision) return;
      const existing = frameAt(this.state, target);
      if (this.state.skipped.has(target) || (existing && (!full || existing.detail))) continue;
      if (count >= 32 || Date.now() >= stopAt) { incomplete = true; break; }
      let report: ReviewResult;
      try {
        const cached = session.cached(target);
        // First paint: show current odds while paired alternatives run. Never
        // promote this cheaper result to a full move or include it in coverage.
        if (!cached && full && target === index && !existing) {
          const glimpse = await session.preview(target);
          if (revision !== this.revision) return;
          if (glimpse.status === 'ready' && glimpse.qualification === this.state.qualification && glimpse.position?.index === target) {
            this.update({ frames: new Map(this.state.frames).set(target, glimpse) });
          }
        }
        report = cached ?? await (full ? session.review(target) : session.preview(target));
      } catch {
        if (revision === this.revision) this.update({ busy: false, incomplete: true });
        return;
      }
      if (revision !== this.revision) return;
      count++;
      if (report.version !== 1 || report.status === 'unavailable' ||
        (report.status === 'ready' && report.qualification !== this.state.qualification)) { incomplete = true; break; }
      if (report.status === 'unsupported') {
        this.update({ skipped: new Set(this.state.skipped).add(target) });
        continue;
      }
      if (report.status !== 'ready' || report.position?.index !== target || (report.detail && report.detail.index !== target)
        || (full && !report.detail)) { incomplete = true; break; }
      const frames = new Map(this.state.frames);
      frames.set(target, report);
      const fresh = report.summary;
      const summary = fresh && fresh.total === decisions.length && fresh.evaluated >= (this.state.summary?.evaluated ?? 0)
        ? fresh : this.state.summary;
      this.update({ frames, summary });
    }
    if (revision === this.revision) this.update({ busy: false, incomplete });
  }
}
