/**
 * Ghost Chase snapshot interpolation. Pure and DOM-free: time comes in as arguments.
 * Same timing model as the Slime Volley SnapshotInterpolator: render INTERP_DELAY_TICKS (100 ms)
 * behind the estimated server tick, interpolate between the two snapshots around it, release
 * events when the render tick reaches them.
 *
 * The ghost's x is UNWRAPPED (it grows without limit around the loop), so plain lerp is continuous
 * across the seam from the last phone back to the first; renderers apply wrapX(track, x).
 */
import { SIM_HZ, type ChaseSnap } from '@mobop/protocol';
import type { ChaseEvent, Track } from '@mobop/chase-sim';
import type { ChaseFrame, ChaseTimedEvent } from './contract.js';
import { EVENT_FLUSH_TICKS, INTERP_DELAY_TICKS, MAX_EXTRAPOLATE_TICKS, type ServerClock } from './interpolation.js';

const MAX_SNAPSHOTS = 64;
const MAX_PENDING_EVENTS = 512;

interface Entry {
  snap: ChaseSnap;
  /** Client time at which the snapshot arrived (fallback clock before sync). */
  receivedAt: number;
}

const noClock: ServerClock = { serverTimeAt: () => null };

export class ChaseInterpolator {
  /** Sorted by tick, ascending, unique ticks. */
  private snaps: Entry[] = [];
  /** Events waiting for the render tick, sorted by tick (stable). */
  private pending: ChaseTimedEvent[] = [];
  /** Events released early by a clock jump; returned first by the next drain. */
  private flushed: ChaseTimedEvent[] = [];
  /** crash/runEnd events by arrival, for latest(). */
  private outcomes: ChaseTimedEvent[] = [];
  private lastRenderTick: number | null = null;
  private trackValue: Track | null = null;

  constructor(private readonly clock: ServerClock = noClock) {}

  /** Drop everything, including undelivered events and the track (new layout, new run, back to lobby, left). */
  reset(): void {
    this.dropRun();
    this.trackValue = null;
  }

  /** Drop the run (snapshots, undelivered events, render tick) but keep the track. */
  dropRun(): void {
    this.snaps = [];
    this.pending = [];
    this.flushed = [];
    this.outcomes = [];
    this.lastRenderTick = null;
  }

  setTrack(track: Track | null): void {
    this.trackValue = track;
  }

  get track(): Track | null {
    return this.trackValue;
  }

  get size(): number {
    return this.snaps.length;
  }

  /** Pending (not yet released) events; for tests and diagnostics. */
  get pendingEvents(): number {
    return this.pending.length + this.flushed.length;
  }

  get renderTick(): number | null {
    return this.lastRenderTick;
  }

  newest(): ChaseSnap | null {
    return this.snaps.at(-1)?.snap ?? null;
  }

  pushSnapshot(snap: ChaseSnap, receivedAt: number): void {
    if (snap.correctedFrom !== undefined) this.applyCorrection(snap.correctedFrom, receivedAt);
    const last = this.snaps.at(-1);
    // Tick went backwards: a new run (rematch) or a restarted server. Nothing of the old run may leak into it.
    if (last && snap.tick < last.snap.tick) this.dropRun();
    const entry: Entry = { snap, receivedAt };
    const tail = this.snaps.at(-1);
    if (tail && tail.snap.tick === snap.tick) this.snaps[this.snaps.length - 1] = entry;
    else this.snaps.push(entry);
    if (this.snaps.length > MAX_SNAPSHOTS) this.snaps.splice(0, this.snaps.length - MAX_SNAPSHOTS);
  }

  /**
   * Lag compensation: the server re-ran ticks >= `from` with a late input, so buffered snapshots from
   * `from` on are outdated. They are dropped. If the frame shown at the current render tick was built from
   * one of them, that frame is kept as an anchor snapshot at the render tick: the next frames then blend
   * from exactly what is on screen to the corrected snapshot (over the ~100 ms until the render tick
   * reaches it), so the correction never pops.
   */
  private applyCorrection(from: number, receivedAt: number): void {
    const stale = (e: Entry): boolean => e.snap.tick >= from;
    if (!this.snaps.some(stale)) return;
    const t = this.lastRenderTick;
    let anchor: Entry | null = null;
    if (t !== null) {
      let prev: Entry | undefined;
      let next: Entry | undefined;
      for (const e of this.snaps) {
        if (e.snap.tick <= t) prev = e;
        else {
          next = e;
          break;
        }
      }
      const shownFromStale = (prev !== undefined && stale(prev)) || (next !== undefined && stale(next));
      const frame = shownFromStale ? this.frameAt(t) : null;
      if (frame) {
        const ref = prev ?? next!;
        anchor = { snap: { ...frame, serverTime: ref.snap.serverTime }, receivedAt: Math.min(ref.receivedAt, receivedAt) };
      }
    }
    this.snaps = this.snaps.filter((e) => !stale(e) && (anchor === null || e.snap.tick < (t ?? 0)));
    if (anchor) this.snaps.push(anchor);
  }

  pushEvents(tick: number, events: readonly ChaseEvent[]): void {
    for (const event of events) {
      if (event.type === 'crash' || event.type === 'runEnd') this.outcomes.push({ tick, event });
      let i = this.pending.length;
      while (i > 0 && (this.pending[i - 1]?.tick ?? 0) > tick) i--;
      this.pending.splice(i, 0, { tick, event });
    }
    if (this.pending.length > MAX_PENDING_EVENTS) {
      this.flushed.push(...this.pending.splice(0, this.pending.length - MAX_PENDING_EVENTS));
    }
    if (this.outcomes.length > 16) this.outcomes.splice(0, this.outcomes.length - 16);
  }

  /** Newest snapshot with no delay, with any later crash/runEnd already received applied. */
  latest(): ChaseFrame | null {
    const newest = this.snaps.at(-1)?.snap;
    if (!newest) return null;
    const frame = toFrame(newest, newest.tick);
    for (const { tick, event } of this.outcomes) {
      if (tick <= newest.tick) continue;
      if (event.type === 'crash') {
        frame.crashedInto = event.obstacleId;
        frame.ghost = { ...frame.ghost, state: 'crash' };
      } else if (event.type === 'runEnd') {
        frame.phase = 'over';
        frame.distance = event.distance;
        frame.best = Math.max(frame.best, event.distance);
      }
    }
    return frame;
  }

  estimateServerTick(nowMs: number): number | null {
    const newest = this.snaps.at(-1);
    if (!newest) return null;
    const s = newest.snap;
    // A paused run does not advance; show the latest state with no delay.
    if (s.paused) return s.tick + INTERP_DELAY_TICKS;
    const serverNow = this.clock.serverTimeAt(nowMs) ?? s.serverTime + (nowMs - newest.receivedAt);
    return s.tick + ((serverNow - s.serverTime) * SIM_HZ) / 1000;
  }

  renderTickAt(nowMs: number): number | null {
    const est = this.estimateServerTick(nowMs);
    const newest = this.snaps.at(-1);
    if (est === null || !newest) return null;
    let t = Math.min(est - INTERP_DELAY_TICKS, newest.snap.tick + MAX_EXTRAPOLATE_TICKS);
    const prev = this.lastRenderTick;
    if (prev !== null) {
      if (Math.abs(t - prev) > EVENT_FLUSH_TICKS) this.flushPending();
      else if (t < prev) t = prev;
    }
    return Math.max(0, t);
  }

  sample(nowMs: number): ChaseFrame | null {
    const t = this.renderTickAt(nowMs);
    if (t === null) return null;
    this.lastRenderTick = t;
    this.prune(t);
    return this.frameAt(t);
  }

  drainEvents(): ChaseTimedEvent[] {
    const out = this.flushed;
    this.flushed = [];
    const t = this.lastRenderTick;
    if (t === null) return out;
    let n = 0;
    while (n < this.pending.length && (this.pending[n]?.tick ?? Infinity) <= t) n++;
    if (n > 0) out.push(...this.pending.splice(0, n));
    return out;
  }

  /** The frame shown at fractional tick `t` (pure with respect to the buffer). */
  frameAt(t: number): ChaseFrame | null {
    const first = this.snaps[0];
    if (!first) return null;
    let ai = -1;
    for (let i = this.snaps.length - 1; i >= 0; i--) {
      if ((this.snaps[i]?.snap.tick ?? Infinity) <= t) {
        ai = i;
        break;
      }
    }
    if (ai < 0) return toFrame(first.snap, t);
    const a = (this.snaps[ai] as Entry).snap;
    const bEntry = this.snaps[ai + 1];
    if (!bEntry) return extrapolate(a, t);
    return interpolateChase(a, bEntry.snap, (t - a.tick) / (bEntry.snap.tick - a.tick), t);
  }

  private flushPending(): void {
    this.flushed.push(...this.pending);
    this.pending = [];
  }

  private prune(t: number): void {
    let keepFrom = 0;
    for (let i = 0; i < this.snaps.length; i++) {
      if ((this.snaps[i]?.snap.tick ?? Infinity) <= t) keepFrom = i;
      else break;
    }
    if (keepFrom > 0) this.snaps.splice(0, keepFrom);
  }
}

const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;

/**
 * Frame between snapshots a and b at fraction k (tick t). Continuous values (ghost x/y/vy, speed,
 * distance) are lerped; the ghost's discrete fields come from `a`; phase, slots, crash, obstacles
 * and best from `b`.
 */
export function interpolateChase(a: ChaseSnap, b: ChaseSnap, k: number, t: number): ChaseFrame {
  const sameState = a.ghost.state === b.ghost.state;
  return {
    ...toFrame(b, t),
    phaseTicks: a.phase === b.phase ? Math.floor(lerp(a.phaseTicks, b.phaseTicks, k)) : b.phaseTicks,
    ghost: {
      ...a.ghost,
      x: lerp(a.ghost.x, b.ghost.x, k),
      y: lerp(a.ghost.y, b.ghost.y, k),
      vy: lerp(a.ghost.vy, b.ghost.vy, k),
      stateTicks: sameState ? Math.floor(lerp(a.ghost.stateTicks, b.ghost.stateTicks, k)) : a.ghost.stateTicks,
    },
    speed: lerp(a.speed, b.speed, k),
    distance: lerp(a.distance, b.distance, k),
  };
}

/** Past the newest snapshot: the running ghost moves on at its speed for up to MAX_EXTRAPOLATE_TICKS; y holds. */
function extrapolate(s: ChaseSnap, t: number): ChaseFrame {
  const frame = toFrame(s, t);
  const ticks = Math.min(Math.max(0, t - s.tick), MAX_EXTRAPOLATE_TICKS);
  if (ticks === 0 || s.phase !== 'run' || s.paused || s.ghost.state === 'crash') return frame;
  const dx = (s.speed * ticks) / SIM_HZ;
  frame.ghost = { ...frame.ghost, x: s.ghost.x + dx };
  frame.distance = s.distance + dx;
  return frame;
}

function toFrame(s: ChaseSnap, tick: number): ChaseFrame {
  return {
    tick,
    phase: s.phase,
    phaseTicks: s.phaseTicks,
    paused: s.paused,
    ghost: { ...s.ghost },
    speed: s.speed,
    distance: s.distance,
    obstacles: s.obstacles.map((o) => ({ ...o })),
    activeSlot: s.activeSlot,
    graceSlot: s.graceSlot,
    crashedInto: s.crashedInto,
    best: s.best,
  };
}
