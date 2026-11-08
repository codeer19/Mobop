import {
  AIR_BOOSTS,
  PLAYER_RADIUS_MM,
  SWIPE_COOLDOWN_TICKS,
  TICK_HZ,
  applySwipe,
  slimeSubstep,
  slimeXRange,
  type Court,
  type CourtRect,
  type Phase,
  type SimEvent,
  type SlimeKinematics,
} from '@mobop/sim';
import type { RenderPlayer } from '../net/contract.js';

/*
 * Cosmetic prediction of THIS phone's slime (docs/decisions/0006). The server stays authoritative and
 * the client never sends positions. On a swipe the drawn local slime starts moving at once with the
 * sim's OWN code (applySwipe for the impulse rules, slimeSubstep for gravity, friction, team-side walls
 * and landing), so prediction cannot drift from the rules. The server's interpolated slime shows the
 * same motion later (interpolation delay + latency); the 'dash' event tells us which server tick applied
 * the input, so the server state is compared with the prediction at the matching moment. That error is
 * blended into the drawn slime over ~150 ms, or snapped when it is larger than SNAP_MM (a reset to the
 * start spot, a rejected input, a push).
 */

/** Error blend time constant (ms). */
export const CORRECT_MS = 150;
/** Errors larger than this (mm) snap to the server state. */
export const SNAP_MM = 25;
/** History kept for the time-shifted comparison (ms). */
export const HISTORY_MS = 1500;
/** An input without a matching server 'dash' event after this long is treated as rejected (ms). */
export const ACK_TIMEOUT_MS = 700;
/** Integration substep (s): about the sim's own substep length (it budgets 2 mm per substep, ~10 per tick). */
const SUBSTEP_S = 1 / 600;
const TICK_MS = 1000 / TICK_HZ;
const COOLDOWN_MS = SWIPE_COOLDOWN_TICKS * TICK_MS;

export interface PredictedSlime {
  x: number;
  y: number;
  vx: number;
  vy: number;
  onGround: boolean;
  facing: -1 | 1;
  /** Upward air boosts left (not in snapshots; tracked locally, refilled on landing). */
  airBoostsLeft: number;
}

/** A swipe on this phone, world mm/s. Taps are not inputs (v2.1). */
export interface LocalInput {
  vx: number;
  vy: number;
}

interface Sample {
  t: number;
  x: number;
  y: number;
}

interface PendingInput {
  t: number;
}

/** Phases in which the sim applies intents. */
export function acceptsInput(phase: Phase, paused: boolean): boolean {
  return !paused && (phase === 'rally' || phase === 'point');
}

/** One slime integration step of length h with the sim's slimeSubstep. Returns true on a touch-down with a 'land' event. */
export function integrateSlime(court: Court, rect: CourtRect, p: PredictedSlime, h: number): boolean {
  const body: SlimeKinematics & { facing: -1 | 1 } = { id: rect.playerId, team: rect.team, ...p };
  const events: SimEvent[] = [];
  slimeSubstep(court, body, h, events);
  p.x = body.x;
  p.y = body.y;
  p.vx = body.vx;
  p.vy = body.vy;
  p.onGround = body.onGround;
  p.airBoostsLeft = body.airBoostsLeft;
  return events.length > 0;
}

/** Applies a swipe to the predicted body with the sim's applySwipe. Returns false for a zero / non-finite swipe. */
export function applyLocalInput(p: PredictedSlime, input: LocalInput): boolean {
  return applySwipe(p, input.vx, input.vy) !== null;
}

export class SlimePredictor {
  /** Raw predicted body (rules applied locally). The drawn slime is raw + correction. */
  private raw: PredictedSlime | null = null;
  private corr = { x: 0, y: 0 };
  private history: Sample[] = [];
  private lastMs: number | null = null;
  private lastInputMs = -Infinity;
  private pending: PendingInput[] = [];
  /** Latest acknowledged input: local time it was applied and the server tick that applied it. */
  private acked: { t: number; tick: number } | null = null;
  private landedAt = -Infinity;
  private landSpeed = 0;
  /** Length of the last advance (ms). */
  private lastDt = 0;

  constructor(
    private readonly court: Court,
    private readonly rect: CourtRect,
  ) {}

  /** Swipe on this phone. Returns whether the input was predicted (the caller sends it either way). */
  input(input: LocalInput, nowMs: number, phase: Phase, paused: boolean): boolean {
    if (!this.raw || !acceptsInput(phase, paused) || nowMs - this.lastInputMs < COOLDOWN_MS) return false;
    this.advance(nowMs);
    if (!applyLocalInput(this.raw, input)) return false;
    this.lastInputMs = nowMs;
    this.pending.push({ t: nowMs });
    // the sample at the input time already carries the new velocity, like the sim state of the tick that applied it
    this.history.push({ t: nowMs, x: this.raw.x, y: this.raw.y });
    return true;
  }

  /** A server 'dash' event of this player arrived (sim tick of the state that includes it). */
  ack(tick: number): void {
    const p = this.pending.shift();
    if (!p) return;
    this.acked = { t: p.t, tick };
  }

  /** Time the last predicted touch-down happened (performance.now() ms), for the land squash. */
  lastLandMs(): number {
    return this.landedAt;
  }

  /** Downward speed (mm/s) of the last predicted touch-down. */
  lastLandSpeed(): number {
    return this.landSpeed;
  }

  /**
   * Advances the prediction to `nowMs`, corrects it against the server-interpolated slime (shown at
   * fractional sim tick `renderTick`) and returns the body to draw.
   */
  update(nowMs: number, server: RenderPlayer, renderTick: number): PredictedSlime {
    if (!this.raw) {
      this.reset(server, nowMs);
      return this.drawn();
    }
    this.advance(nowMs);
    this.pending = this.pending.filter((p) => nowMs - p.t < ACK_TIMEOUT_MS);

    const tMatch = this.matchTime(nowMs, renderTick);
    // first input not yet seen by the server: nothing to compare with, the prediction runs free
    if (tMatch === null) return this.drawn();
    const then = this.sampleAt(tMatch);
    const ex = server.x - (then.x + this.corr.x);
    const ey = server.y - (then.y + this.corr.y);
    if (Math.hypot(ex, ey) > SNAP_MM) {
      this.reset(server, nowMs);
      return this.drawn();
    }
    const dt = this.lastDt;
    const k = 1 - Math.exp(-dt / CORRECT_MS);
    this.corr.x += ex * k;
    this.corr.y += ey * k;
    // at rest on the same spot as the server: fold the correction into the body
    if (this.pending.length === 0 && this.raw.onGround && server.onGround && this.raw.vx === 0 && Math.abs(server.vx) < 1) {
      const cx = this.corr.x;
      this.raw.x += cx;
      for (const s of this.history) s.x += cx;
      this.corr = { x: 0, y: 0 };
      this.raw.facing = server.facing;
    }
    return this.drawn();
  }

  /** Local time at which the prediction corresponds to the server state shown at renderTick. */
  private matchTime(nowMs: number, renderTick: number): number | null {
    const a = this.acked;
    if (a && nowMs - a.t < HISTORY_MS) return a.t + (renderTick - a.tick + 1) * TICK_MS;
    // an input is in flight and no older ack can line the timelines up: wait for its ack (or timeout)
    if (this.pending.length > 0) return null;
    // nothing acknowledged recently and nothing in flight: the prediction is at rest, compare with now
    return nowMs;
  }

  private sampleAt(t: number): Sample {
    const h = this.history;
    const last = h[h.length - 1];
    if (!last || t >= last.t) return last ?? { t, x: this.raw!.x, y: this.raw!.y };
    const first = h[0]!;
    if (t <= first.t) return first;
    // newest samples are last; the match time is usually recent
    for (let i = h.length - 1; i > 0; i--) {
      const a = h[i - 1]!;
      const b = h[i]!;
      if (t >= a.t && t <= b.t) {
        const k = b.t > a.t ? (t - a.t) / (b.t - a.t) : 1;
        return { t, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
      }
    }
    return first;
  }

  private advance(nowMs: number): void {
    const p = this.raw!;
    const last = this.lastMs ?? nowMs;
    const dt = Math.min(250, Math.max(0, nowMs - last));
    this.lastDt = dt;
    this.lastMs = nowMs;
    let left = dt / 1000;
    while (left > 1e-9) {
      const h = Math.min(SUBSTEP_S, left);
      const vy = p.vy;
      if (integrateSlime(this.court, this.rect, p, h)) {
        this.landedAt = nowMs - (left - h) * 1000;
        this.landSpeed = Math.max(0, vy);
      }
      left -= h;
    }
    if (dt > 0) this.history.push({ t: nowMs, x: p.x, y: p.y });
    const cutoff = nowMs - HISTORY_MS;
    while (this.history.length > 2 && this.history[0]!.t < cutoff) this.history.shift();
  }

  private reset(server: RenderPlayer, nowMs: number): void {
    const boosts = server.onGround ? AIR_BOOSTS : (this.raw?.airBoostsLeft ?? AIR_BOOSTS);
    this.raw = { x: server.x, y: server.y, vx: server.vx, vy: server.vy, onGround: server.onGround, facing: server.facing, airBoostsLeft: boosts };
    this.corr = { x: 0, y: 0 };
    this.history = [{ t: nowMs, x: server.x, y: server.y }];
    this.lastMs = nowMs;
    this.pending = [];
    this.acked = null;
  }

  private drawn(): PredictedSlime {
    const p = this.raw!;
    const { lo, hi } = slimeXRange(this.court, this.rect.team);
    const x = Math.min(hi, Math.max(lo, p.x + this.corr.x));
    const y = Math.min(this.court.floorY - PLAYER_RADIUS_MM, p.y + this.corr.y);
    return { x, y, vx: p.vx, vy: p.vy, onGround: p.onGround, facing: p.facing, airBoostsLeft: p.airBoostsLeft };
  }
}
