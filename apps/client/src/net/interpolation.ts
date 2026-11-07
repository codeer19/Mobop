/**
 * Snapshot interpolation for rendering. Pure and DOM-free: time comes in as arguments.
 *
 * The server sends snapshots at 30 Hz (every 2nd sim tick) and events on the tick they happen.
 * The client renders INTERP_DELAY_TICKS (100 ms) behind its estimate of the server tick, so there
 * is normally a snapshot on each side of the render tick to interpolate between.
 */
import { GRAVITY, TICK_HZ, type Ball, type SimEvent } from '@mobop/sim';
import type { GameSnap } from '@mobop/protocol';
import type { RenderFrame, TimedEvent } from './contract.js';

/** 6 ticks = 100 ms at 60 Hz. */
export const INTERP_DELAY_TICKS = 6;
/** When the buffer runs dry, move Bloop on for at most this many ticks, then hold. */
export const MAX_EXTRAPOLATE_TICKS = 3;
/** A ball jump larger than this between two snapshots is a reset, not motion: snap instead of sliding. */
export const SNAP_DISTANCE_MM = 30;
/** A render-tick jump larger than this (1 s) flushes the event queue. */
export const EVENT_FLUSH_TICKS = 60;
const MAX_SNAPSHOTS = 64;
const MAX_PENDING_EVENTS = 512;

/** Maps client time to server time. Returns null when not yet synced. */
export interface ServerClock {
  serverTimeAt(clientNowMs: number): number | null;
}

interface Entry {
  snap: GameSnap;
  /** Client time at which the snapshot arrived (fallback clock before sync). */
  receivedAt: number;
}

const noClock: ServerClock = { serverTimeAt: () => null };

export class SnapshotInterpolator {
  /** Sorted by tick, ascending, unique ticks. */
  private snaps: Entry[] = [];
  /** Events waiting for the render tick to reach them, sorted by tick (stable). */
  private pending: TimedEvent[] = [];
  /** Events released early by a flush; returned first by the next drain. */
  private flushed: TimedEvent[] = [];
  /** Ticks of recent 'serve' events (serve resets the ball). */
  private serveTicks: number[] = [];
  private lastRenderTick: number | null = null;

  constructor(private readonly clock: ServerClock = noClock) {}

  /** Drop everything, including undelivered events (new layout, back to lobby, left the room). */
  reset(): void {
    this.snaps = [];
    this.pending = [];
    this.flushed = [];
    this.serveTicks = [];
    this.lastRenderTick = null;
  }

  get size(): number {
    return this.snaps.length;
  }

  /** The render tick of the last sample() call, or null. */
  get renderTick(): number | null {
    return this.lastRenderTick;
  }

  newest(): GameSnap | null {
    return this.snaps.at(-1)?.snap ?? null;
  }

  pushSnapshot(snap: GameSnap, receivedAt: number): void {
    const last = this.snaps.at(-1);
    if (last && snap.tick < last.snap.tick) {
      // Tick went backwards: a new match (rematch) or a restarted server. Start over, keep events.
      this.flushPending();
      this.snaps = [];
      this.serveTicks = [];
      this.lastRenderTick = null;
    }
    const entry: Entry = { snap, receivedAt };
    const tail = this.snaps.at(-1);
    if (tail && tail.snap.tick === snap.tick) this.snaps[this.snaps.length - 1] = entry;
    else this.snaps.push(entry);
    if (this.snaps.length > MAX_SNAPSHOTS) this.snaps.splice(0, this.snaps.length - MAX_SNAPSHOTS);
  }

  pushEvents(tick: number, events: readonly SimEvent[]): void {
    for (const event of events) {
      if (event.type === 'serve') this.serveTicks.push(tick);
      // Insert after every event with tick <= this one (keeps arrival order within a tick).
      let i = this.pending.length;
      while (i > 0 && (this.pending[i - 1]?.tick ?? 0) > tick) i--;
      this.pending.splice(i, 0, { tick, event });
    }
    if (this.pending.length > MAX_PENDING_EVENTS) {
      this.flushed.push(...this.pending.splice(0, this.pending.length - MAX_PENDING_EVENTS));
    }
    if (this.serveTicks.length > 32) this.serveTicks.splice(0, this.serveTicks.length - 32);
  }

  /** Estimated current server tick (fractional), or null before the first snapshot. */
  estimateServerTick(nowMs: number): number | null {
    const newest = this.snaps.at(-1);
    if (!newest) return null;
    const s = newest.snap;
    // A paused match does not advance; show the latest state with no delay.
    if (s.paused) return s.tick + INTERP_DELAY_TICKS;
    const serverNow = this.clock.serverTimeAt(nowMs) ?? s.serverTime + (nowMs - newest.receivedAt);
    return s.tick + ((serverNow - s.serverTime) * TICK_HZ) / 1000;
  }

  /** Render tick for `nowMs`: server tick − delay, never ahead of the extrapolation cap, monotonic for small jitter. */
  renderTickAt(nowMs: number): number | null {
    const est = this.estimateServerTick(nowMs);
    const newest = this.snaps.at(-1);
    if (est === null || !newest) return null;
    let t = Math.min(est - INTERP_DELAY_TICKS, newest.snap.tick + MAX_EXTRAPOLATE_TICKS);
    const prev = this.lastRenderTick;
    if (prev !== null) {
      if (Math.abs(t - prev) > EVENT_FLUSH_TICKS) this.flushPending();
      else if (t < prev) t = prev; // jitter in the clock estimate must not run time backwards
    }
    return Math.max(0, t);
  }

  /** Interpolated frame for client time `nowMs`. Advances the render tick used by drainEvents(). */
  sample(nowMs: number): RenderFrame | null {
    const t = this.renderTickAt(nowMs);
    if (t === null) return null;
    this.lastRenderTick = t;
    this.prune(t);
    return this.frameAt(t);
  }

  /** Events whose tick the render tick has reached, in tick order, each exactly once. */
  drainEvents(): TimedEvent[] {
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
  frameAt(t: number): RenderFrame | null {
    const first = this.snaps[0];
    if (!first) return null;
    let ai = -1;
    for (let i = this.snaps.length - 1; i >= 0; i--) {
      if ((this.snaps[i]?.snap.tick ?? Infinity) <= t) {
        ai = i;
        break;
      }
    }
    if (ai < 0) return toFrame(first.snap, t, first.snap.ball); // before the buffer: hold the oldest
    const a = (this.snaps[ai] as Entry).snap;
    const bEntry = this.snaps[ai + 1];
    if (!bEntry) return toFrame(a, t, extrapolate(a, t));
    const b = bEntry.snap;

    const serve = this.serveTicks.find((s) => s > a.tick && s <= b.tick);
    let ball: Ball;
    if (serve !== undefined) {
      ball = t >= serve ? b.ball : a.ball;
    } else if (Math.hypot(b.ball.x - a.ball.x, b.ball.y - a.ball.y) > SNAP_DISTANCE_MM) {
      ball = (t - a.tick) / (b.tick - a.tick) < 0.5 ? a.ball : b.ball;
    } else {
      const k = (t - a.tick) / (b.tick - a.tick);
      ball = {
        x: lerp(a.ball.x, b.ball.x, k),
        y: lerp(a.ball.y, b.ball.y, k),
        vx: lerp(a.ball.vx, b.ball.vx, k),
        vy: lerp(a.ball.vy, b.ball.vy, k),
      };
    }
    return toFrame(a, t, ball);
  }

  private flushPending(): void {
    this.flushed.push(...this.pending);
    this.pending = [];
  }

  /** Keep the newest snapshot at or before t (and everything after it). */
  private prune(t: number): void {
    let keepFrom = 0;
    for (let i = 0; i < this.snaps.length; i++) {
      if ((this.snaps[i]?.snap.tick ?? Infinity) <= t) keepFrom = i;
      else break;
    }
    if (keepFrom > 0) this.snaps.splice(0, keepFrom);
    const oldest = this.snaps[0]?.snap.tick ?? 0;
    this.serveTicks = this.serveTicks.filter((s) => s > oldest);
  }
}

function lerp(a: number, b: number, k: number): number {
  return a + (b - a) * k;
}

/** Ballistic step for up to MAX_EXTRAPOLATE_TICKS past the newest snapshot, only while the ball is in play. */
function extrapolate(s: GameSnap, t: number): Ball {
  const ticks = Math.min(Math.max(0, t - s.tick), MAX_EXTRAPOLATE_TICKS);
  if (ticks === 0 || s.phase !== 'rally' || s.paused) return s.ball;
  const dt = ticks / TICK_HZ;
  return {
    x: s.ball.x + s.ball.vx * dt,
    y: s.ball.y + s.ball.vy * dt + 0.5 * GRAVITY * dt * dt,
    vx: s.ball.vx,
    vy: s.ball.vy + GRAVITY * dt,
  };
}

function toFrame(s: GameSnap, tick: number, ball: Ball): RenderFrame {
  return {
    tick,
    ball: { x: ball.x, y: ball.y, vx: ball.vx, vy: ball.vy },
    phase: s.phase,
    phaseTicks: s.phaseTicks,
    paused: s.paused,
    score: [s.score[0], s.score[1]],
    serving: s.serving,
    touches: { team: s.touches.team, count: s.touches.count },
    clockTicks: s.clockTicks,
    goldenPoint: s.goldenPoint,
    winner: s.winner,
    mood: s.mood,
  };
}
