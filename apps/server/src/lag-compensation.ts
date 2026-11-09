/**
 * Server-side lag compensation (Ghost Chase, decision 0008 amendment "lag compensation").
 *
 * Phones render about 100 ms in the past and stamp each intent with the render tick they saw. The
 * compensator keeps the last few authoritative steps (state before the step, the intents applied, the
 * events produced and the events already sent). An intent aimed at a past tick t is inserted there and
 * the steps t..now-1 are re-run through the pure sim with every intent re-applied at its own tick. The
 * sim's own rules (relay control and its grace, one jump until landing, ...) decide at tick t.
 *
 * Wire guarantees:
 * - Nothing sent is ever contradicted. A rewind is accepted only if every event already sent for the
 *   replayed ticks is produced again at the same tick (the replay may only add events), and only if a
 *   crash it causes lies at or after the newest snapshot tick sent. Otherwise the intent applies now.
 * - Exactly one run end. The step that ends the run is held for `maxRewindTicks` steps: its events
 *   (crash, runEnd, ...) and all broadcast snapshots wait, so a late intent inside the window can still
 *   undo the crash. After the window nothing can rewind before the crash, and the held events go out.
 * - Rewinds never cross a pause or the start of the run (history is dropped on pause, countdown states
 *   are not rewind targets) and never reach further back than `maxRewindTicks`.
 *
 * Pure with respect to time: everything is driven by step() calls, so the same inputs in the same
 * arrival order give the same result.
 */

export interface LagCompSpec<S, E> {
  /** Furthest rewind, in ticks (9 = 150 ms at 60 Hz). Also the hold of a run end. */
  readonly maxRewindTicks: number;
  /** Steps kept in the history (must exceed maxRewindTicks). */
  readonly historySize: number;
  /** Late intents rewound per step; the rest apply now (bounds the replay cost per tick). */
  readonly maxRewindsPerStep: number;
  /** May an intent be inserted before a step from this state? (the run phase, not paused) */
  canRewindTo(state: S): boolean;
  /** This event ends the run. */
  endsRun(event: E): boolean;
  /** The outcome-relevant part of a state, to tell whether a replay changed anything. */
  fingerprint(state: S): string;
  tickOf(state: S): number;
}

export interface TimedIntent<I> {
  intent: I;
  /** Fractional render tick the phone showed when the player acted; null = apply on the current tick. */
  renderTick: number | null;
}

export interface EventBatch<E> {
  /** Tick of the state the step produced (the label the sim's events carry on the wire). */
  tick: number;
  events: E[];
}

export interface CompStep<S, E> {
  state: S;
  /** Events to broadcast now, in this order (past ticks from accepted rewinds first). */
  send: EventBatch<E>[];
  /** The run end was confirmed on this step. */
  over: boolean;
  /** Late intents that were rewound into the past on this step. */
  rewound: number;
}

interface Entry<S, I, E> {
  /** Step counter (equals the sim tick while running; keeps counting while a run end is held). */
  wallTick: number;
  before: S;
  intents: I[];
  /** Everything this step produced. */
  events: readonly E[];
  /** What of `events` already went on the wire. Always a subsequence of `events`. */
  sent: readonly E[];
}

interface PendingEnd<E> {
  wallTick: number;
  tick: number;
  /** Held events of the ending step (not sent yet). */
  events: E[];
}

type StepFn<S, I, E> = (state: S, intents: readonly I[]) => { state: S; events: readonly E[] };

const sameEvent = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Is `sub` a subsequence of `all` (deep-equal items, same order)? */
export function isSubsequence<E>(sub: readonly E[], all: readonly E[]): boolean {
  let i = 0;
  for (const e of all) if (i < sub.length && sameEvent(sub[i], e)) i++;
  return i === sub.length;
}

/** The items of `all` that are not matched by the subsequence `sub` (requires isSubsequence(sub, all)). */
export function complement<E>(sub: readonly E[], all: readonly E[]): E[] {
  const out: E[] = [];
  let i = 0;
  for (const e of all) {
    if (i < sub.length && sameEvent(sub[i], e)) i++;
    else out.push(e);
  }
  return out;
}

/** Counters for diagnostics and the latency report. */
export interface LagStats {
  /** Late intents that changed the past. */
  rewinds: number;
  /** Late intents replayed without effect (e.g. not in control at that tick). */
  noops: number;
  /** Late intents refused (the replay would contradict sent events); applied now instead. */
  refused: number;
  /** Late intents whose render tick was older than the cap. */
  clamped: number;
  /** Deepest accepted rewind (ticks). */
  maxDepth: number;
  /** Sum of accepted rewind depths (ticks), for the mean. */
  depthTotal: number;
}

export class LagCompensator<S, I, E> {
  readonly stats: LagStats = { rewinds: 0, noops: 0, refused: 0, clamped: 0, maxDepth: 0, depthTotal: 0 };
  private history: Entry<S, I, E>[] = [];
  private pendingEnd: PendingEnd<E> | null = null;
  private wall = 0;
  private corrected: number | null = null;
  /** Newest sim tick any phone holds a snapshot of. */
  private lastSnap = -1;

  constructor(
    private readonly spec: LagCompSpec<S, E>,
    private readonly simStep: StepFn<S, I, E>,
  ) {
    if (spec.historySize <= spec.maxRewindTicks) throw new Error('historySize must exceed maxRewindTicks');
  }

  /** A new run starts from `state`. */
  reset(state: S): void {
    this.history = [];
    this.pendingEnd = null;
    this.wall = this.spec.tickOf(state);
    this.corrected = null;
    this.lastSnap = -1;
  }

  /** Pause or resume: no rewind may cross it. A held run end is confirmed on the next step. */
  dropHistory(): void {
    this.history = [];
  }

  /** The step counter of the next step. */
  get wallTick(): number {
    return this.wall;
  }

  /** A run end is being held (no broadcast snapshots until it is confirmed or undone). */
  get holdingEnd(): boolean {
    return this.pendingEnd !== null;
  }

  /** The last state before the held run end (for a player-directed catch-up snapshot), or null. */
  preEndState(): S | null {
    const p = this.pendingEnd;
    if (!p) return null;
    return this.history.find((e) => e.wallTick === p.wallTick)?.before ?? null;
  }

  /** First sim tick whose snapshots changed since the last broadcast snapshot, or null. */
  get correctedFrom(): number | null {
    return this.corrected;
  }

  /** Call after a snapshot of `tick` went out; `broadcast` clears the correction mark. */
  snapshotSent(tick: number, broadcast: boolean): void {
    this.lastSnap = Math.max(this.lastSnap, tick);
    if (broadcast) this.corrected = null;
  }

  /** The tick an intent rendered at `renderTick` is inserted at, or null for "now". Exposed for tests. */
  targetTick(renderTick: number | null): number | null {
    if (renderTick === null || !Number.isFinite(renderTick)) return null;
    const now = this.wall;
    const wanted = Math.round(renderTick);
    if (wanted < now - this.spec.maxRewindTicks) this.stats.clamped++;
    const t = Math.min(now, Math.max(now - this.spec.maxRewindTicks, wanted));
    if (t >= now) return null;
    // Not before the run started: the first rewindable step at or after t.
    for (const e of this.history) {
      if (e.wallTick >= t && this.spec.canRewindTo(e.before)) return e.wallTick;
    }
    return null;
  }

  /** One authoritative step at `wallTick` from `state` (the caller's current state). */
  step(state: S, inputs: readonly TimedIntent<I>[], paused: boolean): CompStep<S, E> {
    const send: EventBatch<E>[] = [];
    if (paused) {
      // Inputs are not accepted while paused and history is gone: nothing can undo a held end.
      const over = this.confirmEnd(send);
      return { state, send, over, rewound: 0 };
    }
    let cur = state;
    const now: I[] = [];
    let rewound = 0;
    let attempts = 0;
    for (const { intent, renderTick } of inputs) {
      const t = attempts < this.spec.maxRewindsPerStep ? this.targetTick(renderTick) : null;
      if (t !== null) {
        attempts++;
        const depth = this.wall - t;
        const r = this.rewind(intent, t, cur, send);
        if (r === null) {
          this.stats.refused++;
        } else {
          cur = r.state;
          if (r.changed) {
            rewound++;
            this.stats.rewinds++;
            this.stats.maxDepth = Math.max(this.stats.maxDepth, depth);
            this.stats.depthTotal += depth;
          } else {
            this.stats.noops++;
          }
          continue;
        }
      }
      now.push(intent);
    }

    const wallTick = this.wall;
    const r = this.simStep(cur, now);
    const entry: Entry<S, I, E> = { wallTick, before: cur, intents: now, events: r.events, sent: [] };
    if (this.pendingEnd === null && r.events.some((e) => this.spec.endsRun(e))) {
      this.pendingEnd = { wallTick, tick: this.spec.tickOf(r.state), events: [...r.events] };
    } else if (r.events.length > 0) {
      send.push({ tick: this.spec.tickOf(r.state), events: [...r.events] });
      entry.sent = r.events;
    }
    this.history.push(entry);
    if (this.history.length > this.spec.historySize) this.history.splice(0, this.history.length - this.spec.historySize);
    this.wall = wallTick + 1;

    let over = false;
    if (this.pendingEnd !== null && wallTick - this.pendingEnd.wallTick >= this.spec.maxRewindTicks) {
      over = this.confirmEnd(send);
    }
    return { state: r.state, send, over, rewound };
  }

  private confirmEnd(send: EventBatch<E>[]): boolean {
    const p = this.pendingEnd;
    if (!p) return false;
    this.pendingEnd = null;
    if (p.events.length > 0) send.push({ tick: p.tick, events: p.events });
    const e = this.history.find((h) => h.wallTick === p.wallTick);
    if (e) e.sent = e.events;
    return true;
  }

  /**
   * Insert `intent` before the step at wallTick `t` and re-run up to now. Returns the new current
   * state, or null when the rewind is refused (the caller then applies the intent now).
   */
  private rewind(intent: I, t: number, current: S, send: EventBatch<E>[]): { state: S; changed: boolean } | null {
    const i = this.history.findIndex((e) => e.wallTick === t);
    if (i < 0) return null;
    const old = this.history.slice(i);
    const first = old[0]!;
    const fresh: Entry<S, I, E>[] = [];
    let s = first.before;
    for (let j = 0; j < old.length; j++) {
      const e = old[j]!;
      const intents = j === 0 ? [...e.intents, intent] : e.intents;
      const r = this.simStep(s, intents);
      fresh.push({ wallTick: e.wallTick, before: s, intents, events: r.events, sent: e.sent });
      s = r.state;
    }

    // Never contradict what is already on the wire.
    let endAt = -1;
    for (let j = 0; j < fresh.length; j++) {
      const f = fresh[j]!;
      if (!isSubsequence(f.sent, f.events)) return null;
      if (endAt < 0 && f.events.some((e) => this.spec.endsRun(e))) endAt = j;
    }
    if (endAt >= 0) {
      const endState = fresh[endAt + 1]?.before ?? s;
      if (this.spec.tickOf(endState) < this.lastSnap) return null;
    }

    const changed =
      this.spec.fingerprint(s) !== this.spec.fingerprint(current) ||
      fresh.some((f, j) => !sameEventList(f.events, old[j]!.events));

    this.history.splice(i, old.length, ...fresh);
    if (!changed) return { state: s, changed: false };

    this.pendingEnd = null;
    for (let j = 0; j < fresh.length; j++) {
      const f = fresh[j]!;
      const extra = complement(f.sent, f.events);
      const tick = this.spec.tickOf(fresh[j + 1]?.before ?? s);
      if (j === endAt) {
        this.pendingEnd = { wallTick: f.wallTick, tick, events: extra };
        continue;
      }
      if (extra.length > 0) send.push({ tick, events: extra });
      f.sent = f.events;
    }
    const from = this.spec.tickOf(first.before) + 1;
    this.corrected = this.corrected === null ? from : Math.min(this.corrected, from);
    return { state: s, changed: true };
  }
}

function sameEventList(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((x, i) => sameEvent(x, b[i]));
}
