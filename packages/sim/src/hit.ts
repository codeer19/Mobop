import {
  BALANCE_EPS_MM,
  BALANCE_NUDGE,
  BALL_RADIUS_MM,
  BUMP_RESTITUTION,
  BUMP_SPIN_FACTOR,
  DASH_MAX_SPEED,
  DASH_MIN_SPEED,
  HIT_MAX_SPEED,
  HIT_MIN_SPEED,
  HIT_SPIN_MAX,
  HIT_SPIN_MIN,
  HOP_SPEED,
  MAX_SPIN,
  MIN_BOUNCE_EVENT_SPEED,
  PLAYER_RADIUS_MM,
  POST_HIT_NO_BUMP_TICKS,
  SWING_TICKS,
  SWIPE_COOLDOWN_TICKS,
  SWIPE_MAX_SPEED,
  SWIPE_MIN_SPEED,
  TAP_SWING_POWER,
  TAP_SWING_X,
} from './constants.js';
import { capBallVelocity, clamp, constrainBall, lerp, slimeXRange } from './physics.js';
import type { Ball, Court, CourtRect, Intent, PlayerBody, SimEvent } from './types.js';

/** Normalised swipe power 0..1 from swipe speed (mm/s). */
export function swipePower(speed: number): number {
  if (!(speed > SWIPE_MIN_SPEED)) return 0;
  return clamp((speed - SWIPE_MIN_SPEED) / (SWIPE_MAX_SPEED - SWIPE_MIN_SPEED), 0, 1);
}

/** Dash speed of a swipe with the given power. */
export function dashSpeed(power: number): number {
  return lerp(DASH_MIN_SPEED, DASH_MAX_SPEED, clamp(power, 0, 1));
}

/** Ball speed of a swing hit with the given power, before the MAX_UP_SPEED cap. */
export function hitSpeed(power: number): number {
  return lerp(HIT_MIN_SPEED, HIT_MAX_SPEED, clamp(power, 0, 1));
}

/** Unit vector and length of (vx, vy) without overflow; null for a zero or non-finite vector. */
function unit(vx: number, vy: number): { x: number; y: number; len: number } | null {
  if (!Number.isFinite(vx) || !Number.isFinite(vy)) return null;
  const m = Math.max(Math.abs(vx), Math.abs(vy));
  if (!(m > 0)) return null;
  const ux = vx / m;
  const uy = vy / m;
  const l = Math.sqrt(ux * ux + uy * uy);
  return { x: ux / l, y: uy / l, len: m * l };
}

/**
 * Applies one swipe or tap to the player's working copy (mutated). Returns false when the intent is
 * ignored (non-finite values, zero swipe, cooldown). The caller checks phase and player existence.
 * - flick: velocity = dir x dashSpeed(power) (in the air too); opens a swing in the swipe direction.
 * - tap: hop straight up when on the ground; always opens a gentle upward swing toward the net.
 */
export function applyIntent(
  court: Court,
  p: PlayerBody,
  intent: Intent,
  tick: number,
  cooldownUntil: Record<string, number>,
  events: SimEvent[],
): boolean {
  if (!Number.isFinite(intent.touchX) || !Number.isFinite(intent.touchY) || !Number.isFinite(intent.renderTick)) {
    return false;
  }
  const until = cooldownUntil[p.id];
  if (until !== undefined && tick < until) return false;

  if (intent.kind === 'flick') {
    const dir = unit(intent.vx, intent.vy);
    if (!dir) return false;
    const power = swipePower(dir.len);
    const speed = dashSpeed(power);
    p.vx = dir.x * speed;
    const vy = dir.y * speed;
    if (p.onGround) {
      // jumping only from the ground
      p.vy = vy;
      if (vy < 0) p.onGround = false;
    } else {
      // in the air a swipe steers sideways or slams down, but never adds lift (no flying)
      p.vy = Math.max(p.vy, vy);
    }
    if (dir.x > 0.05) p.facing = 1;
    else if (dir.x < -0.05) p.facing = -1;
    p.swingUntil = tick + SWING_TICKS;
    p.swingDirX = dir.x;
    p.swingDirY = dir.y;
    p.swingPower = power;
    events.push({ type: 'dash', playerId: p.id, vx: p.vx, vy: p.vy });
  } else {
    const toward = court.netX >= p.x ? 1 : -1;
    const d = unit(toward * TAP_SWING_X, -1)!;
    if (p.onGround) {
      p.vy = -HOP_SPEED;
      p.onGround = false;
      events.push({ type: 'dash', playerId: p.id, vx: p.vx, vy: p.vy });
    }
    p.swingUntil = tick + SWING_TICKS;
    p.swingDirX = d.x;
    p.swingDirY = d.y;
    p.swingPower = TAP_SWING_POWER;
  }
  cooldownUntil[p.id] = tick + SWIPE_COOLDOWN_TICKS;
  return true;
}

export type ContactKind = 'hit' | 'bump';

export interface ContactResult {
  kind: ContactKind;
  /** New ball spin (rad/s). */
  spin: number;
  /** Bump only: normal approach speed (mm/s, >= 0). */
  impact: number;
}

/**
 * Ball-slime contact (circle-circle). Mutates the ball and the slime's swing.
 * - Active swing (tick < swingUntil): HIT. Ball velocity = swingDir x hitSpeed(power) (capped);
 *   the swing ends so one swipe hits at most once.
 * - Otherwise: passive BUMP. The ball's velocity relative to the slime is reflected along the contact
 *   normal with BUMP_RESTITUTION (so the slime's normal velocity is carried over).
 * In both cases the ball is moved out of the slime and then kept out of walls and the net
 * (the slime is not moved: it is player-controlled and heavy).
 * Returns null when the bodies do not touch.
 */
export function resolveContact(
  court: Court,
  rect: CourtRect | undefined,
  p: PlayerBody,
  b: Ball,
  spin: number,
  tick: number,
  tieSide: -1 | 1,
  events: SimEvent[],
): ContactResult | null {
  const rr = PLAYER_RADIUS_MM + BALL_RADIUS_MM;
  let dx = b.x - p.x;
  let dy = b.y - p.y;
  const d2 = dx * dx + dy * dy;
  if (d2 >= rr * rr) return null;
  const d = Math.sqrt(d2);
  if (d < 1e-9) {
    dx = 0;
    dy = -1;
  } else {
    dx /= d;
    dy /= d;
  }
  const px = b.x;
  if (tick >= p.swingUntil && dy < 0 && Math.abs(b.x - p.x) < BALANCE_EPS_MM) {
    // a ball exactly on top of a still slime would balance forever: tip it toward the net
    const toward = court.netX >= p.x ? 1 : -1;
    dx = toward * BALANCE_NUDGE;
    dy = -Math.sqrt(Math.max(0, 1 - dx * dx));
  }
  b.x = p.x + dx * rr;
  b.y = p.y + dy * rr;

  let result: ContactResult;
  if (tick < p.swingUntil) {
    const v = capBallVelocity(p.swingDirX * hitSpeed(p.swingPower), p.swingDirY * hitSpeed(p.swingPower), b.y);
    b.vx = v.vx;
    b.vy = v.vy;
    const s = p.swingDirX * lerp(HIT_SPIN_MIN, HIT_SPIN_MAX, p.swingPower);
    result = { kind: 'hit', spin: clamp(s, -MAX_SPIN, MAX_SPIN), impact: 0 };
    p.swingUntil = 0;
    p.noBumpUntil = tick + POST_HIT_NO_BUMP_TICKS;
  } else if (tick < p.noBumpUntil) {
    // just hit by this slime: keep the hit's velocity; only the position push above applies
    result = { kind: 'bump', spin, impact: 0 };
  } else {
    const rvx = b.vx - p.vx;
    const rvy = b.vy - p.vy;
    const vn = rvx * dx + rvy * dy;
    let s = spin;
    let impact = 0;
    if (vn < 0) {
      impact = -vn;
      const vt = rvx * -dy + rvy * dx;
      s = clamp(spin + (vt / BALL_RADIUS_MM) * BUMP_SPIN_FACTOR, -MAX_SPIN, MAX_SPIN);
      const v = capBallVelocity(
        b.vx - (1 + BUMP_RESTITUTION) * vn * dx,
        b.vy - (1 + BUMP_RESTITUTION) * vn * dy,
        b.y,
      );
      b.vx = v.vx;
      b.vy = v.vy;
    }
    result = { kind: 'bump', spin: s, impact };
  }
  constrainBall(court, b, px, tieSide, events);
  // Ball pinned against a wall or the net: move the slime back instead, so the bodies never stay overlapped.
  if (rect) separateSlime(court, rect, p, b);
  return result;
}

function separateSlime(court: Court, rect: CourtRect, p: PlayerBody, b: Ball): void {
  const rr = PLAYER_RADIUS_MM + BALL_RADIUS_MM;
  const dx = p.x - b.x;
  const dy = p.y - b.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d >= rr - 1e-9) return;
  const nx = d < 1e-9 ? 0 : dx / d;
  const ny = d < 1e-9 ? 1 : dy / d;
  const { lo, hi } = slimeXRange(rect);
  p.x = clamp(b.x + nx * rr, lo, hi);
  p.y = clamp(b.y + ny * rr, PLAYER_RADIUS_MM, court.floorY - PLAYER_RADIUS_MM);
}

/** True when a bump is strong enough to report (resting contacts are silent). */
export function isAudibleBump(r: ContactResult): boolean {
  return r.kind === 'bump' && r.impact > MIN_BOUNCE_EVENT_SPEED;
}
