/**
 * Bumper Bash snapshot interpolation. Pure and DOM-free: time comes in as arguments.
 * Same timing model as the other games: render INTERP_DELAY_TICKS (100 ms) behind the estimated server
 * tick, interpolate between the two snapshots around it, release events when the render tick reaches them.
 *
 * Cars: x, y, vx, vy, spin are lerped; angle is lerped along the shortest arc (never the long way round
 * through ±π). A car whose state differs between the two snapshots (drive → falling, respawning → drive)
 * is taken from the newer snapshot as is, so a respawn snaps to the spawn point instead of sliding there.
 * Phase, line, clock, winner and ranking come from the newer snapshot.
 */
import { SIM_HZ, type BashSnap, type SnapCar } from '@mobop/protocol';
import type { Arena, BashEvent } from '@mobop/bash-sim';
import type { BashFrame, BashTimedEvent, RenderCar } from './contract.js';
import { EVENT_FLUSH_TICKS, INTERP_DELAY_TICKS, MAX_EXTRAPOLATE_TICKS, type ServerClock } from './interpolation.js';

const MAX_SNAPSHOTS = 64;
const MAX_PENDING_EVENTS = 512;
const MAX_OUTCOMES = 32;
const TAU = Math.PI * 2;

interface Entry {
  snap: BashSnap;
  /** Client time at which the snapshot arrived (fallback clock before sync). */
  receivedAt: number;
}

const noClock: ServerClock = { serverTimeAt: () => null };

export class BashInterpolator {
  /** Sorted by tick, ascending, unique ticks. */
  private snaps: Entry[] = [];
  /** Events waiting for the render tick, sorted by tick (stable). */
  private pending: BashTimedEvent[] = [];
  /** Events released early by a clock jump; returned first by the next drain. */
  private flushed: BashTimedEvent[] = [];
  /** ko/out/matchEnd events by arrival, for latest(). */
  private outcomes: BashTimedEvent[] = [];
  private lastRenderTick: number | null = null;
  private arenaValue: Arena | null = null;

  constructor(private readonly clock: ServerClock = noClock) {}

  /** Drop everything, including undelivered events and the arena (new layout, back to lobby, left). */
  reset(): void {
    this.dropMatch();
    this.arenaValue = null;
  }

  /** Drop the match (snapshots, undelivered events, render tick) but keep the arena. */
  dropMatch(): void {
    this.snaps = [];
    this.pending = [];
    this.flushed = [];
    this.outcomes = [];
    this.lastRenderTick = null;
  }

  setArena(arena: Arena | null): void {
    this.arenaValue = arena;
  }

  get arena(): Arena | null {
    return this.arenaValue;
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

  newest(): BashSnap | null {
    return this.snaps.at(-1)?.snap ?? null;
  }

  pushSnapshot(snap: BashSnap, receivedAt: number): void {
    const last = this.snaps.at(-1);
    // Tick went backwards: a new match (rematch) or a restarted server. Nothing of the old match may leak into it.
    if (last && snap.tick < last.snap.tick) this.dropMatch();
    const entry: Entry = { snap, receivedAt };
    const tail = this.snaps.at(-1);
    if (tail && tail.snap.tick === snap.tick) this.snaps[this.snaps.length - 1] = entry;
    else this.snaps.push(entry);
    if (this.snaps.length > MAX_SNAPSHOTS) this.snaps.splice(0, this.snaps.length - MAX_SNAPSHOTS);
  }

  pushEvents(tick: number, events: readonly BashEvent[]): void {
    for (const event of events) {
      if (event.type === 'ko' || event.type === 'out' || event.type === 'matchEnd') this.outcomes.push({ tick, event });
      let i = this.pending.length;
      while (i > 0 && (this.pending[i - 1]?.tick ?? 0) > tick) i--;
      this.pending.splice(i, 0, { tick, event });
    }
    if (this.pending.length > MAX_PENDING_EVENTS) {
      this.flushed.push(...this.pending.splice(0, this.pending.length - MAX_PENDING_EVENTS));
    }
    if (this.outcomes.length > MAX_OUTCOMES) this.outcomes.splice(0, this.outcomes.length - MAX_OUTCOMES);
  }

  /** Newest snapshot with no delay, with any later ko/out/matchEnd already received applied. */
  latest(): BashFrame | null {
    const newest = this.snaps.at(-1)?.snap;
    if (!newest) return null;
    const frame = toFrame(newest, newest.tick);
    for (const { tick, event } of this.outcomes) {
      if (tick <= newest.tick) continue;
      if (event.type === 'ko') {
        frame.cars = frame.cars.map((c) => (c.playerId === event.playerId ? { ...c, lives: event.livesLeft } : c));
      } else if (event.type === 'out') {
        frame.cars = frame.cars.map((c) => (c.playerId === event.playerId ? { ...c, state: 'out', lives: 0 } : c));
      } else if (event.type === 'matchEnd') {
        frame.phase = 'over';
        frame.winner = event.winner;
        frame.ranking = [...event.ranking];
        frame.clockTicks = 0;
      }
    }
    return frame;
  }

  estimateServerTick(nowMs: number): number | null {
    const newest = this.snaps.at(-1);
    if (!newest) return null;
    const s = newest.snap;
    // A paused match does not advance; show the latest state with no delay.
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

  sample(nowMs: number): BashFrame | null {
    const t = this.renderTickAt(nowMs);
    if (t === null) return null;
    this.lastRenderTick = t;
    this.prune(t);
    return this.frameAt(t);
  }

  drainEvents(): BashTimedEvent[] {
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
  frameAt(t: number): BashFrame | null {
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
    return interpolateBash(a, bEntry.snap, (t - a.tick) / (bEntry.snap.tick - a.tick), t);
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

/** Signed difference b − a wrapped to (−π, π]: the shortest way from a to b. */
export function shortestArc(a: number, b: number): number {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  else if (d <= -Math.PI) d += TAU;
  return d;
}

/** Angle between a and b at fraction k along the shortest arc. Not wrapped (stays near a); draw as is. */
export function lerpAngle(a: number, b: number, k: number): number {
  return a + shortestArc(a, b) * k;
}

function interpolateCar(a: SnapCar | undefined, b: SnapCar, k: number): RenderCar {
  // A new car, or a state change (knockout, respawn): no sliding, show the newer car as is.
  if (!a || a.state !== b.state) return { ...b };
  return {
    ...b,
    x: lerp(a.x, b.x, k),
    y: lerp(a.y, b.y, k),
    vx: lerp(a.vx, b.vx, k),
    vy: lerp(a.vy, b.vy, k),
    angle: lerpAngle(a.angle, b.angle, k),
    spin: lerp(a.spin, b.spin, k),
    stateTicks: Math.floor(lerp(a.stateTicks, b.stateTicks, k)),
    // Discrete fields from the older snapshot until the newer one is reached (no early life loss / protection end).
    lives: a.lives,
    protected: a.protected,
    kos: a.kos,
  };
}

/** Frame between snapshots a and b at fraction k (tick t). */
export function interpolateBash(a: BashSnap, b: BashSnap, k: number, t: number): BashFrame {
  const byId = new Map(a.cars.map((c) => [c.playerId, c]));
  return {
    ...toFrame(b, t),
    phaseTicks: a.phase === b.phase ? Math.floor(lerp(a.phaseTicks, b.phaseTicks, k)) : b.phaseTicks,
    cars: b.cars.map((c) => interpolateCar(byId.get(c.playerId), c, k)),
  };
}

/** Past the newest snapshot: driving cars move on at their velocity and spin for up to MAX_EXTRAPOLATE_TICKS. */
function extrapolate(s: BashSnap, t: number): BashFrame {
  const frame = toFrame(s, t);
  const ticks = Math.min(Math.max(0, t - s.tick), MAX_EXTRAPOLATE_TICKS);
  const live = s.phase === 'battle' || s.phase === 'overtime';
  if (ticks === 0 || !live || s.paused) return frame;
  const dt = ticks / SIM_HZ;
  frame.cars = frame.cars.map((c) =>
    c.state === 'drive' ? { ...c, x: c.x + c.vx * dt, y: c.y + c.vy * dt, angle: c.angle + c.spin * dt } : c,
  );
  return frame;
}

function toFrame(s: BashSnap, tick: number): BashFrame {
  return {
    tick,
    phase: s.phase,
    phaseTicks: s.phaseTicks,
    paused: s.paused,
    line: { ...s.line },
    clockTicks: s.clockTicks,
    cars: s.cars.map((c) => ({ ...c })),
    winner: s.winner,
    ranking: [...s.ranking],
  };
}
