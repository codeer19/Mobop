/**
 * Snapshot interpolation for rendering. Pure and DOM-free: time comes in as arguments.
 *
 * The server sends snapshots at 30 Hz (every 2nd sim tick) and events on the tick they happen.
 * The client renders INTERP_DELAY_TICKS (100 ms) behind its estimate of the server tick, so there
 * is normally a snapshot on each side of the render tick to interpolate between.
 */
import { BALL_RADIUS_MM, GRAVITY, PLAYER_RADIUS_MM, TICK_HZ, type Ball, type Court, type SimEvent } from '@mobop/sim';
import type { GameSnap, SnapPlayer } from '@mobop/protocol';
import type { RenderFrame, RenderPlayer, TimedEvent } from './contract.js';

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
  /** Recent point/matchEnd events by arrival (released or not), for latest(). */
  private outcomes: TimedEvent[] = [];
  /** Court bounds for clamping the drawn ball; null = no clamping. */
  private court: Court | null = null;

  constructor(private readonly clock: ServerClock = noClock) {}

  /** Drop everything, including undelivered events and the court (new layout, back to lobby, left the room). */
  reset(): void {
    this.snaps = [];
    this.pending = [];
    this.flushed = [];
    this.serveTicks = [];
    this.outcomes = [];
    this.lastRenderTick = null;
    this.court = null;
  }

  /** Court used to keep the drawn ball above the floor and inside the outer walls. Call after reset() on game:layout. */
  setCourt(court: Court | null): void {
    this.court = court;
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

  /** Client time at which the newest snapshot arrived (diagnostics), or null. */
  newestReceivedAt(): number | null {
    return this.snaps.at(-1)?.receivedAt ?? null;
  }

  pushSnapshot(snap: GameSnap, receivedAt: number): void {
    const last = this.snaps.at(-1);
    if (last && snap.tick < last.snap.tick) {
      // Tick went backwards: a new match (rematch) or a restarted server. Start over, keep events.
      this.flushPending();
      this.snaps = [];
      this.serveTicks = [];
      this.outcomes = [];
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
      if (event.type === 'point' || event.type === 'matchEnd') this.outcomes.push({ tick, event });
      // Insert after every event with tick <= this one (keeps arrival order within a tick).
      let i = this.pending.length;
      while (i > 0 && (this.pending[i - 1]?.tick ?? 0) > tick) i--;
      this.pending.splice(i, 0, { tick, event });
    }
    if (this.pending.length > MAX_PENDING_EVENTS) {
      this.flushed.push(...this.pending.splice(0, this.pending.length - MAX_PENDING_EVENTS));
    }
    if (this.serveTicks.length > 32) this.serveTicks.splice(0, this.serveTicks.length - 32);
    if (this.outcomes.length > 32) this.outcomes.splice(0, this.outcomes.length - 32);
  }

  /**
   * The newest snapshot with no delay, with every point/matchEnd event received for a later tick
   * applied (the snapshot does not reflect those yet). Does not advance the render tick or drain events.
   */
  latest(): RenderFrame | null {
    const newest = this.snaps.at(-1)?.snap;
    if (!newest) return null;
    const frame = this.toFrame(newest, newest.tick);
    const later = this.outcomes.filter((o) => o.tick > newest.tick).sort((a, b) => a.tick - b.tick);
    for (const { event } of later) {
      if (event.type === 'point') {
        frame.score = [event.score[0], event.score[1]];
        if (frame.phase !== 'matchEnd') frame.phase = 'point';
      } else if (event.type === 'matchEnd') {
        frame.score = [event.score[0], event.score[1]];
        frame.winner = event.winner;
        frame.phase = 'matchEnd';
      }
    }
    return frame;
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
    let t = Math.min(est - INTERP_DELAY_TICKS, newest.snap.tick + extrapolationLimit(newest.snap));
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
    if (ai < 0) return this.toFrame(first.snap, t); // before the buffer: hold the oldest
    const a = (this.snaps[ai] as Entry).snap;
    const bEntry = this.snaps[ai + 1];
    // Past the newest snapshot: the ball is extrapolated; slimes and the ball angle hold.
    if (!bEntry) return this.toFrame(a, t, { ball: extrapolate(a, t) });
    const b = bEntry.snap;
    const k = (t - a.tick) / (b.tick - a.tick);

    // A serve resets the ball and every slime to their start spots: snap at the serve tick.
    const serve = this.serveTicks.find((s) => s > a.tick && s <= b.tick);
    if (serve !== undefined) return this.toFrame(t >= serve ? b : a, t);

    let ball: Ball;
    let ballAngle: number;
    if (Math.hypot(b.ball.x - a.ball.x, b.ball.y - a.ball.y) > SNAP_DISTANCE_MM) {
      const near = k < 0.5 ? a : b;
      ball = near.ball;
      ballAngle = near.ballAngle;
    } else {
      ball = {
        x: lerp(a.ball.x, b.ball.x, k),
        y: lerp(a.ball.y, b.ball.y, k),
        vx: lerp(a.ball.vx, b.ball.vx, k),
        vy: lerp(a.ball.vy, b.ball.vy, k),
      };
      ballAngle = lerpAngle(a.ballAngle, b.ballAngle, k);
    }
    return this.toFrame(a, t, { ball, ballAngle, players: interpolatePlayers(a.players, b.players, k) });
  }

  /** Frame from snapshot `s`; `over` replaces the moving parts (ball, angle, slimes) with interpolated ones. */
  private toFrame(s: GameSnap, tick: number, over: Partial<Pick<RenderFrame, 'ball' | 'ballAngle' | 'players'>> = {}): RenderFrame {
    const players = (over.players ?? s.players).map((p) => clampPlayerToCourt(p, this.court));
    return snapToFrame(s, tick, clampBallToCourt(over.ball ?? s.ball, this.court), over.ballAngle ?? s.ballAngle, players);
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

/** Countdown and point pause: Bloop is parked and the phase length is known, so the state is predictable. */
function isTimedRest(s: GameSnap): boolean {
  return !s.paused && s.phaseTicks > 0 && (s.phase === 'countdown' || s.phase === 'point');
}

/**
 * How far past snapshot `s` the render tick may run without newer data (QA-12).
 * In a rally only MAX_EXTRAPOLATE_TICKS: past that the drawn ball would be a guess, and a flick's
 * renderTick must match the ball the player sees. During a countdown or point pause nothing moves
 * until the phase ends at s.tick + s.phaseTicks, so a phone whose snapshots arrive late (busy main
 * thread) keeps following its clock up to the last tick of that phase and stays in step with the others.
 */
function extrapolationLimit(s: GameSnap): number {
  return isTimedRest(s) ? Math.max(MAX_EXTRAPOLATE_TICKS, s.phaseTicks - 1) : MAX_EXTRAPOLATE_TICKS;
}

/** phaseTicks of `s` advanced to render tick `tick` (countdown / point pause only; never below 1 in that phase). */
function phaseTicksAt(s: GameSnap, tick: number): number {
  if (!isTimedRest(s)) return s.phaseTicks;
  const elapsed = Math.max(0, Math.floor(tick - s.tick));
  return Math.max(1, s.phaseTicks - elapsed);
}

function lerp(a: number, b: number, k: number): number {
  return a + (b - a) * k;
}

/** Ballistic step for up to MAX_EXTRAPOLATE_TICKS past the newest snapshot, only while the ball is in play. */
function extrapolate(s: GameSnap, t: number): Ball {
  const ticks = Math.min(Math.max(0, t - s.tick), MAX_EXTRAPOLATE_TICKS);
  // A ball at rest with no touch yet is waiting for the serve: it hangs still (no gravity).
  const waitingForServe = s.touches.count === 0 && s.ball.vx === 0 && s.ball.vy === 0;
  if (ticks === 0 || s.phase !== 'rally' || s.paused || waitingForServe) return s.ball;
  const dt = ticks / TICK_HZ;
  return {
    x: s.ball.x + s.ball.vx * dt,
    y: s.ball.y + s.ball.vy * dt + 0.5 * GRAVITY * dt * dt,
    vx: s.ball.vx,
    vy: s.ball.vy + GRAVITY * dt,
  };
}

/**
 * Keep the drawn ball where the sim can put it: centre at most BALL_RADIUS_MM above the floor
 * surface and inside the outer walls. No ceiling (the sky is open). Velocity is left as is.
 */
export function clampBallToCourt(ball: Ball, court: Court | null): Ball {
  if (!court) return ball;
  const r = BALL_RADIUS_MM;
  const maxX = Math.max(r, court.width - r);
  const x = Math.min(maxX, Math.max(r, ball.x));
  const y = Math.min(court.floorY - r, ball.y);
  return x === ball.x && y === ball.y ? ball : { ...ball, x, y };
}

/** Shortest-arc interpolation between two angles in radians (the result is not wrapped). */
export function lerpAngle(a: number, b: number, k: number): number {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * k;
}

/**
 * Slimes in snapshot `a` moved toward their state in `b` by k (position and velocity lerp; onGround,
 * facing and swinging from the older snapshot, like every discrete field). A slime missing from `b`
 * holds; a jump over SNAP_DISTANCE_MM (reset to the start spot) snaps at the midpoint.
 */
export function interpolatePlayers(a: readonly SnapPlayer[], b: readonly SnapPlayer[], k: number): RenderPlayer[] {
  return a.map((pa) => {
    const pb = b.find((p) => p.id === pa.id);
    if (!pb) return toRenderPlayer(pa);
    if (Math.hypot(pb.x - pa.x, pb.y - pa.y) > SNAP_DISTANCE_MM) return toRenderPlayer(k < 0.5 ? pa : pb);
    return {
      ...toRenderPlayer(pa),
      x: lerp(pa.x, pb.x, k),
      y: lerp(pa.y, pb.y, k),
      vx: lerp(pa.vx, pb.vx, k),
      vy: lerp(pa.vy, pb.vy, k),
    };
  });
}

function toRenderPlayer(p: SnapPlayer): RenderPlayer {
  return { id: p.id, team: p.team, x: p.x, y: p.y, vx: p.vx, vy: p.vy, onGround: p.onGround, facing: p.facing, swinging: p.swinging };
}

/** Keep the drawn slime's centre at most PLAYER_RADIUS_MM above the floor surface (no other clamping). */
export function clampPlayerToCourt(p: RenderPlayer, court: Court | null): RenderPlayer {
  if (!court) return p;
  const maxY = court.floorY - PLAYER_RADIUS_MM;
  return p.y > maxY ? { ...p, y: maxY } : p;
}

function snapToFrame(s: GameSnap, tick: number, ball: Ball, ballAngle: number, players: RenderPlayer[]): RenderFrame {
  return {
    tick,
    ball: { x: ball.x, y: ball.y, vx: ball.vx, vy: ball.vy },
    ballAngle,
    players: players.map((p) => ({ ...p })),
    phase: s.phase,
    phaseTicks: phaseTicksAt(s, tick),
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
