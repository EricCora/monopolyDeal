import type { GameReplayLog } from '../../persistence/replays';
import type { MatchRecordV1 } from '../../stats/types';
import { frameAt, keyMoments, type ReviewResult, type ReviewSession, type ReviewSnapshot } from './model';
import type { ReviewPhase } from './GameReview';

export type ReviewFactory = (log: GameReplayLog, source: MatchRecordV1) => ReviewSession;

/** A cheap entry filter. Replay and the worker independently verify the complete original. */
export function canOfferReview(log: GameReplayLog, source?: MatchRecordV1): source is MatchRecordV1 {
  if (!source?.winnerId || !source.id || source.surface !== 'local' || source.roomCode != null
    || (source.mode !== 'hot_seat' && source.mode !== 'practice') || !source.variant
    || source.variant !== log.initial?.variant || source.startedAt !== log.initial.createdAt
    || ('id' in log && log.id !== source.id) || ('mode' in log && log.mode != null && log.mode !== source.mode)
    || ('turnBased' in log && log.turnBased) || !log.actions?.length || !Array.isArray(log.initial.players)) return false;
  const humans = log.initial.players.filter((player) => player?.controller === 'human');
  return humans.length === 1 && source.viewerWon === (humans[0].id === source.winnerId)
    && log.initial.players.length >= 2 && log.initial.players.every((p) => p === humans[0] || p?.controller === 'bot');
}

interface ReviewState extends ReviewSnapshot {
  phase: ReviewPhase;
  busy: boolean;
  index: number;
}

const initial: ReviewState = { phase: 'loading', index: 0, busy: true, decisions: [], frames: new Map() };

/** One owner per opt-in replay. A seek replaces work, it never queues behind a chart. */
export class ReviewController {
  private session?: ReviewSession;
  private readonly create: (() => ReviewSession) | undefined;
  private state = initial;
  private revision = 0;
  private subscribers = new Set<() => void>();

  constructor(create?: () => ReviewSession) {
    this.create = create;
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
  }

  async start(resumeIndex?: number) {
    this.close();
    const revision = this.revision;
    this.update(initial);
    if (!this.create) {
      this.update({ phase: 'unavailable', busy: false });
      return;
    }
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
        const index = resumeIndex ?? moments[0].index;
        this.update({ phase: 'ready', decisions: list.decisions, index });
        await this.seek(index, resumeIndex == null);
      }
    } catch {
      if (revision === this.revision) this.update({ phase: 'failed', busy: false });
    }
  }

  cancel() {
    this.revision++;
    this.session?.cancel();
    this.update({ busy: false });
  }

  async seek(index: number, overview = false) {
    const session = this.session;
    if (!session || this.state.phase !== 'ready') return;
    const revision = ++this.revision;
    session.cancel();
    this.update({ index, busy: true });
    const requests = new Set([index]);
    if (overview) {
      const { decisions } = this.state;
      const offset = decisions.findIndex((item) => item.index === index);
      if (offset >= 0) requests.add(index + 1); // Fresh information is its own position.
      for (const choice of keyMoments(this.state)) requests.add(choice.index);
      // Keep the initial work small. Adjacent decisions give the curve a readable run.
      if (offset >= 0) {
        const first = Math.max(0, Math.min(offset - 2, decisions.length - 5));
        for (const choice of decisions.slice(first, first + 5)) requests.add(choice.index);
      }
    }
    for (const target of requests) {
      if (revision !== this.revision) return;
      if (frameAt(this.state, target)) continue;
      let report: ReviewResult;
      try {
        report = session.cached(target) ?? await session.review(target);
      } catch {
        if (revision === this.revision) this.update({ busy: false });
        return;
      }
      if (revision !== this.revision) return;
      if (report.status === 'unavailable') break;
      if (report.version !== 1 || report.status !== 'ready' || report.position?.index !== target
        || (report.detail && report.detail.index !== target)) continue;
      const frames = new Map(this.state.frames);
      frames.set(target, report);
      this.update({ frames });
    }
    if (revision === this.revision) this.update({ busy: false });
  }
}
