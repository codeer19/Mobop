import {
  BALANCE_EPS_MM,
  BALANCE_NUDGE,
  BALL_RADIUS_MM,
  BUMP_RESTITUTION,
  BUMP_SPIN_FACTOR,
  AIR_BOOST_FACTOR,
  AIR_BOOSTS,
  AIR_DIVE,
  AIR_STEER,
  HIT_CARRY,
  HIT_MAX_SPEED,
  HIT_MIN_SPEED,
  HIT_SPIN_MAX,
  HIT_SPIN_MIN,
  IMPULSE_MAX,
  IMPULSE_MIN,
  JUMP_MIN_ANGLE,
  MAX_SPIN,
  MIN_BOUNCE_EVENT_SPEED,
  PLAYER_JUMP_MAX_SPEED,
  PLAYER_JUMP_MIN_SPEED,
  PLAYER_MAX_SPEED,
  PLAYER_MAX_VX,
  PLAYER_RADIUS_MM,
  POST_HIT_NO_BUMP_TICKS,
  SWING_TICKS,
  SWIPE_COOLDOWN_TICKS,
  SWIPE_MAX_SPEED,
  SWIPE_MIN_SPEED,
} from './constants.js';
import { capBallVelocity, clamp, constrainBall, lerp, slimeXRange } from './physics.js';
import type { Ball, Court, Intent, PlayerBody, SimEvent } from './types.js';

/** Normalised swipe power 0..1 from swipe speed (mm/s). */
export function swipePower(speed: number): number {
  if (!(speed > SWIPE_MIN_SPEED)) return 0;
  return clamp((speed - SWIPE_MIN_SPEED) / (SWIPE_MAX_SPEED - SWIPE_MIN_SPEED), 0, 1);
}

/** Size of the velocity change (impulse) of a swipe with the given power (mm/s). */
export function impulseSpeed(power: number): number {
  return lerp(IMPULSE_MIN, IMPULSE_MAX, clamp(power, 0, 1));
}

/** Upward launch speed of a ground jump whose impulse has upward part `up` (mm/s, >= 0). */
export function jumpSpeed(up: number): number {
  return clamp(up, PLAYER_JUMP_MIN_SPEED, PLAYER_JUMP_MAX_SPEED);
}

/** Minimal slime state the swipe rules read and write (PlayerBody and the client's predicted body). */
export interface SwipeBody {
  vx: number;
  vy: number;
  onGround: boolean;
  facing: -1 | 1;
  airBoostsLeft: number;
}

export interface SwipeResult {
  /** Unit swipe direction. */
  dirX: number;
  dirY: number;
  /** Normalised swipe power 0..1. */
  power: number;
}

/**
 * The swipe impulse rules (gameplay-rules.md "Control: swipe"), shared with the client's prediction.
 * Mutates `p`; returns null (and leaves `p` untouched) for a zero or non-finite swipe.
 * Δ = impulseSpeed(power) along the swipe direction, ADDED to the current momentum:
 * - on the ground, a swipe more than JUMP_MIN_ANGLE above horizontal LAUNCHES the slime along the swipe
 *   direction: launch = Δ (scaled down as a whole if its upward part exceeds PLAYER_JUMP_MAX_SPEED),
 *   vx += launch x, vy = -jumpSpeed(launch up). Flatter swipes slide: vx += Δx. Downward parts are ignored.
 * - in the air: vx += AIR_STEER Δx (steer); a downward part dives (vy += AIR_DIVE Δy); an upward part
 *   (above JUMP_MIN_ANGLE) boosts once per airtime: vy = min(vy, -AIR_BOOST_FACTOR jumpSpeed(up)).
 * Then |vx| <= PLAYER_MAX_VX, upward speed <= PLAYER_JUMP_MAX_SPEED and |v| <= PLAYER_MAX_SPEED.
 */
export function applySwipe(p: SwipeBody, vx: number, vy: number): SwipeResult | null {
  const dir = unit(vx, vy);
  if (!dir) return null;
  const power = swipePower(dir.len);
  const imp = impulseSpeed(power);
  const steep = -dir.y > Math.sin(JUMP_MIN_ANGLE);
  if (p.onGround) {
    if (steep) {
      const up = -dir.y * imp;
      const k = up > PLAYER_JUMP_MAX_SPEED ? PLAYER_JUMP_MAX_SPEED / up : 1;
      p.vx += dir.x * imp * k;
      p.vy = -jumpSpeed(up * k);
      p.onGround = false;
      p.airBoostsLeft = AIR_BOOSTS;
    } else {
      p.vx += dir.x * imp;
    }
  } else {
    p.vx += dir.x * imp * AIR_STEER;
    if (dir.y > 0) {
      p.vy += dir.y * imp * AIR_DIVE;
    } else if (steep && p.airBoostsLeft > 0) {
      p.vy = Math.min(p.vy, -AIR_BOOST_FACTOR * jumpSpeed(-dir.y * imp));
      p.airBoostsLeft -= 1;
    }
  }
  capSlimeVelocity(p);
  if (dir.x > 0.05) p.facing = 1;
  else if (dir.x < -0.05) p.facing = -1;
  return { dirX: dir.x, dirY: dir.y, power };
}

/** Slime speed caps: horizontal, upward, then overall (scaling the whole vector). */
export function capSlimeVelocity(p: { vx: number; vy: number }): void {
  p.vx = clamp(p.vx, -PLAYER_MAX_VX, PLAYER_MAX_VX);
  if (p.vy < -PLAYER_JUMP_MAX_SPEED) p.vy = -PLAYER_JUMP_MAX_SPEED;
  const s = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
  if (s > PLAYER_MAX_SPEED) {
    const k = PLAYER_MAX_SPEED / s;
    p.vx *= k;
    p.vy *= k;
  }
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
 * Applies one intent to the player's working copy (mutated). Returns false when the intent is ignored:
 * taps (v2.1: taps and touches do nothing), non-finite values, a zero swipe, or the input cooldown.
 * The caller checks phase and player existence. An accepted swipe applies its impulse (applySwipe),
 * opens a swing in the swipe direction, starts the cooldown and pushes a 'dash' event.
 */
export function applyIntent(
  p: PlayerBody,
  intent: Intent,
  tick: number,
  cooldownUntil: Record<string, number>,
  events: SimEvent[],
): boolean {
  if (intent.kind !== 'flick') return false;
  if (!Number.isFinite(intent.touchX) || !Number.isFinite(intent.touchY) || !Number.isFinite(intent.renderTick)) {
    return false;
  }
  const until = cooldownUntil[p.id];
  if (until !== undefined && tick < until) return false;
  const r = applySwipe(p, intent.vx, intent.vy);
  if (!r) return false;
  p.swingUntil = tick + SWING_TICKS;
  p.swingDirX = r.dirX;
  p.swingDirY = r.dirY;
  p.swingPower = r.power;
  events.push({ type: 'dash', playerId: p.id, vx: p.vx, vy: p.vy });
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
 * - Active swing (tick < swingUntil): HIT. Ball velocity = swingDir x hitSpeed(power)
 *   + HIT_CARRY x slime velocity (capped); the swing ends so one swipe hits at most once.
 * - Otherwise: passive BUMP. The ball's velocity relative to the slime is reflected along the contact
 *   normal with BUMP_RESTITUTION (so the slime's normal velocity is carried over).
 * In both cases the ball is moved out of the slime and then kept out of walls and the net
 * (the slime is not moved: it is player-controlled and heavy).
 * Returns null when the bodies do not touch.
 */
export function resolveContact(
  court: Court,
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
    const hs = hitSpeed(p.swingPower);
    const v = capBallVelocity(p.swingDirX * hs + HIT_CARRY * p.vx, p.swingDirY * hs + HIT_CARRY * p.vy, b.y);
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
  separateSlime(court, p, b);
  return result;
}

/**
 * Moves the slime (not the ball) out of the ball, within its team side, the screen and the floor.
 * Used when the ball cannot move: pinned at a wall or the net, or squeezed between two teammates
 * (slimes of one team may share space, so a later contact can push the ball back into an earlier slime).
 */
export function separateSlime(court: Court, p: PlayerBody, b: Ball): void {
  const rr = PLAYER_RADIUS_MM + BALL_RADIUS_MM;
  const dx = p.x - b.x;
  const dy = p.y - b.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d >= rr - 1e-9) return;
  const nx = d < 1e-9 ? 0 : dx / d;
  const ny = d < 1e-9 ? 1 : dy / d;
  const { lo, hi } = slimeXRange(court, p.team);
  p.x = clamp(b.x + nx * rr, lo, hi);
  p.y = clamp(b.y + ny * rr, PLAYER_RADIUS_MM, court.floorY - PLAYER_RADIUS_MM);
}

/**
 * End of a contact substep with several slimes: teammates can share space, so the ball can end up
 * squeezed between two slimes (or between a slime and a slime pinned at the net). Moves free slimes
 * out of the ball; a slime that cannot move (at its wall) pushes the ball out instead (position only),
 * then the others are separated again. Mutates players and ball.
 */
export function untangle(court: Court, players: PlayerBody[], b: Ball, tieSide: -1 | 1, events: SimEvent[]): void {
  const rr = PLAYER_RADIUS_MM + BALL_RADIUS_MM;
  for (const p of players) separateSlime(court, p, b);
  for (const p of players) {
    const dx = b.x - p.x;
    const dy = b.y - p.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d >= rr - 1e-9) continue;
    const px = b.x;
    const nx = d < 1e-9 ? 0 : dx / d;
    const ny = d < 1e-9 ? -1 : dy / d;
    b.x = p.x + nx * rr;
    b.y = p.y + ny * rr;
    constrainBall(court, b, px, tieSide, events);
    for (const q of players) if (q !== p) separateSlime(court, q, b);
  }
}

/** True when a bump is strong enough to report (resting contacts are silent). */
export function isAudibleBump(r: ContactResult): boolean {
  return r.kind === 'bump' && r.impact > MIN_BOUNCE_EVENT_SPEED;
}
