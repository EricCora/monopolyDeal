import type { ReviewDetail, ReviewResult, ReviewSummary } from '../gameReview/types';
import type { GameReplayLog } from '../persistence/replays';
import type { MatchRecordV1 } from '../stats/types';

export const MAX_ACTIONS = 1024;
export const MAX_REQUEST_BYTES = 256 * 1024;
const MAX_RESULT_BYTES = 128 * 1024;

export interface Recording {
  version: 1;
  log: GameReplayLog;
  source: MatchRecordV1;
}

export const unavailable = (): ReviewResult => ({ version: 1, status: 'unavailable', decisions: [] });

export function inRange(value: unknown, low: number, high: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= low && value <= high;
}

// No dependency on TextEncoder in bare JavaScriptCore.
function fits(text: string, bytes: number) {
  if (typeof text !== 'string' || text.length > bytes) return false;
  for (const c of text) {
    const point = c.codePointAt(0)!;
    bytes -= point < 128 ? 1 : point < 2048 ? 2 : point < 65536 ? 3 : 4;
    if (bytes < 0) return false;
  }
  return true;
}

// Reject non-JSON graphs and oversized fields before serialization or engine work.
// Opening states contain no event history. Only the log and recorded result enter.
function bounded(root: unknown): boolean {
  let budget = 24000;
  let remaining = MAX_REQUEST_BYTES;
  function visit(value: unknown, depth: number): boolean {
    if (--budget < 0 || depth > 10) return false;
    if (value == null || typeof value === 'boolean') return true;
    if (typeof value === 'number') return Number.isFinite(value);
    if (typeof value === 'string') return value.length <= 256 && (remaining -= value.length) >= 0;
    if (typeof value !== 'object') return false;
    if (Array.isArray(value)) {
      if (value.length > MAX_ACTIONS) return false;
      for (const element of value) if (!visit(element, depth + 1)) return false;
      return true;
    }
    for (const key in value) {
      if (!Object.hasOwn(value, key) || key.length > 64 || key === '__proto__' || key === 'constructor'
        || key === 'prototype' || key === 'toJSON' || !visit((value as Record<string, unknown>)[key], depth + 1)) return false;
    }
    return true;
  }
  return visit(root, 0);
}

// Cheap prerequisite only. The evaluator verifies the complete replay and winner
// with the rules engine off-thread before it returns any decision or estimate.
function eligible({ version, log, source }: Recording) {
  if (version !== 1 || !source || source.surface !== 'local' || source.roomCode != null
    || (source.mode !== 'practice' && source.mode !== 'hot_seat')
    || !source.winnerId || typeof source.viewerWon !== 'boolean'
    || !Array.isArray(log?.actions) || !inRange(log.actions.length, 1, MAX_ACTIONS)) return false;
  if (!source.id || ('id' in log && log.id !== source.id)
    || ('mode' in log && log.mode != null && log.mode !== source.mode)
    || ('endedAt' in log && log.endedAt !== source.endedAt)
    || ('turnBased' in log && log.turnBased)) return false;
  const state = log.initial;
  if (state?.version !== 1 || state.deckVersion !== 'v1' || state.createdAt !== source.startedAt
    || !Number.isFinite(source.endedAt) || source.endedAt < source.startedAt
    || !inRange(source.turnCount, 1, log.actions.length + 1)
    || (state.variant !== 'classic' && state.variant !== 'no_mercy') || source.variant !== state.variant
    || !Array.isArray(state.players) || !inRange(state.players.length, 2, 5)
    || !Array.isArray(source.players) || source.players.length !== state.players.length
    || state.turnCount !== 1 || state.currentPlayerIndex !== 0 || state.turn?.phase !== 'draw'
    || state.winnerId != null || state.pending != null || state.history?.length !== 0) return false;
  const humans = state.players.filter((p) => p.controller === 'human');
  return humans.length === 1 && source.viewerWon === (source.winnerId === humans[0].id)
    && state.players.some((p) => p.id === source.winnerId)
    && state.players.every((p, i) => p.name === source.players[i] && (p === humans[0] || p.controller === 'bot'));
}

export function encodeRecording(log: GameReplayLog, source: MatchRecordV1): string | undefined {
  try {
    if (!eligible({ version: 1, log, source })) return;
    const input: Recording = { version: 1, log: { initial: log.initial, actions: log.actions }, source };
    if (!bounded(input)) return;
    const json = JSON.stringify(input);
    if (fits(json, MAX_REQUEST_BYTES)) return json;
  } catch { /* Broken or cyclic recordings are unavailable. */ }
}

export function decodeRecording(json: string): Recording | undefined {
  try {
    if (!fits(json, MAX_REQUEST_BYTES)) return;
    const input: Recording = JSON.parse(json);
    if (eligible(input) && bounded(input)) return input;
  } catch { /* Never surface an exception containing replay data. */ }
}

function keys(object: object, allowed: string[]) {
  return object != null && typeof object === 'object' && !Array.isArray(object)
    && Object.keys(object).every((key) => allowed.includes(key));
}

function label(text: string) {
  return typeof text === 'string' && text.length > 0 && text.length <= 192 && !/#\d|[\r\n]/.test(text);
}

type Estimate = NonNullable<ReviewResult['position']>['before'];

function estimate(value: Estimate) {
  return keys(value, ['percent', 'low', 'high', 'simulations', 'censored', 'wins'])
    && inRange(value.low, 0, 100) && inRange(value.high, value.low, 100)
    && (value.percent === null || inRange(value.percent, value.low, value.high))
    && inRange(value.simulations, 0, 100000) && inRange(value.censored, 0, value.simulations)
    && (value.wins === undefined || (value.censored === 0 && value.simulations >= 16
      && value.percent !== null && inRange(value.wins, 0, value.simulations)))
    && (value.simulations === 0
      ? (value.percent === 0 || value.percent === 100) && value.low === value.percent && value.high === value.percent
      : value.percent === null || value.censored < value.simulations);
}

function validSummary(summary: ReviewSummary, last: number) {
  return keys(summary, ['accuracy', 'low', 'high', 'evaluated', 'total'])
    && inRange(summary.total, 0, last) && inRange(summary.evaluated, 0, summary.total)
    && inRange(summary.low, 0, 100) && inRange(summary.high, summary.low, 100)
    && (summary.evaluated === 0 ? summary.accuracy === null : inRange(summary.accuracy, summary.low, summary.high));
}

function validDetail(detail: ReviewDetail) {
  const { lossRange, award, alternatives, best } = detail;
  if (!keys(detail, ['index', 'after', 'alternatives', 'best', 'award', 'lossRange'])
    || !estimate(detail.after) || !Array.isArray(alternatives) || !alternatives.length || alternatives.length > 16) return false;
  if (lossRange !== undefined && (!keys(lossRange, ['low', 'high'])
    || !inRange(lossRange.low, 0, 100) || !inRange(lossRange.high, lossRange.low, 100))) return false;
  if (award !== undefined && (!lossRange || detail.after.percent === null
    || (award !== 'brilliant' && award !== 'blunder')
    || (award === 'blunder' && (best === null || lossRange.low < 10))
    || (award === 'brilliant' && (best !== null || lossRange.high !== 0 || !alternatives.every(a => a.status === 'worse'))))) return false;
  return alternatives.every((a) => keys(a, ['label', 'estimate', 'delta', 'low', 'high', 'status'])
    && label(a.label) && estimate(a.estimate) && inRange(a.low, -100, 100) && inRange(a.high, a.low, 100)
    && (a.delta === null || inRange(a.delta, a.low, a.high))
    && ['supported', 'uncertain', 'sensitive', 'insufficient', 'worse'].includes(a.status)
    && (a.status !== 'supported' || (a.delta != null && a.delta > 0 && a.low > 0))
    && (a.status !== 'worse' || (a.delta != null && a.delta < 0 && a.high < 0)))
    && (best === null || (inRange(best, 0, alternatives.length - 1) && alternatives[best].status === 'supported'));
}

// The report is also the boundary to presentation. Only documented, aligned,
// finite values can cross it. Withheld estimates must stay null.
export function validReport(result: ReviewResult, index: number | undefined, last: number) {
  if (!keys(result, ['version', 'status', 'decisions', 'position', 'detail', 'summary', 'qualification']) || result.version !== 1
    || !Array.isArray(result.decisions) || result.decisions.length > last) return false;
  const { decisions, position, detail, summary, qualification } = result;
  if (qualification !== undefined && (result.status !== 'ready'
    || !['conditional', 'illustrative', 'withhold'].includes(qualification))) return false;
  if (summary !== undefined && (result.status !== 'ready' || !validSummary(summary, last)
    || (qualification !== 'conditional' && summary.evaluated !== 0))) return false;
  if (result.status !== 'ready' && result.status !== 'unsupported') {
    return result.status === 'unavailable' && decisions.length === 0 && !position && !detail;
  }
  if (!decisions.every((d, i) => keys(d, ['index', 'turn', 'kind', 'played', 'choices'])
    && inRange(d.index, 0, last - 1) && (!i || d.index > decisions[i - 1].index)
    && inRange(d.turn, 1, last + 1) && label(d.kind) && label(d.played) && inRange(d.choices, 2, 100000))) return false;
  if (!position) return !detail && (index === undefined || result.status === 'unsupported');
  if (!keys(position, ['index', 'before', 'terminal']) || index === undefined || position.index !== index
    || position.terminal !== (index === last) || !estimate(position.before)) return false;
  if (!detail) return true;
  return detail.index === index && decisions.some(d => d.index === index) && validDetail(detail);
}

/** Only previously verified, bounded, on-device detail snapshots can be
 * restored if a scrub has to interrupt an in-progress worker/context. */
export function decodeHistory(text: string[], list: ReviewResult, last: number): Map<number, ReviewDetail> {
  const details = new Map<number, ReviewDetail>();
  if (!Array.isArray(text) || text.length > list.decisions.length) throw new Error('Invalid history');
  const eligible = new Set(list.decisions.map(d => d.index));
  for (const entry of text) {
    if (!fits(entry, MAX_RESULT_BYTES)) throw new Error('Invalid report');
    const result: ReviewResult = JSON.parse(entry);
    const index = result.detail?.index;
    if (!result.detail || index === undefined || !eligible.has(index) || result.qualification !== list.qualification
      || !validReport(result, index, last)) {
      throw new Error('Invalid detail');
    }
    details.set(index, result.detail);
  }
  return details;
}

export function decodeReport(text: string, index: number | undefined, last: number): ReviewResult {
  try {
    if (fits(text, MAX_RESULT_BYTES)) {
      const report: ReviewResult = JSON.parse(text);
      if (validReport(report, index, last)) return report;
    }
  } catch { /* Treat malformed replies exactly like absent replies. */ }
  return unavailable();
}
