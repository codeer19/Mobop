import {
  AIR_BOOSTS,
  AIR_DRAG,
  APEX_MAX_ABOVE_TOP_MM,
  BALL_RADIUS_MM,
  GRAVITY,
  GROUND_FRICTION,
  MAX_SPEED,
  MAX_UP_SPEED,
  MIN_BOUNCE_EVENT_SPEED,
  MIN_LAND_EVENT_SPEED,
  NET_TIE_EPS_MM,
  PLAYER_AIR_DRAG,
  PLAYER_GRAVITY,
  PLAYER_RADIUS_MM,
  RESTITUTION,
} from './constants.js';
import type { Ball, Court, PlayerBody, SimEvent, Team } from './types.js';

/*
 * Substep integrators. They MUTATE the working copies passed in; match.ts only ever passes fresh
 * copies of state objects, so step() stays pure.
 *
 * Ball tunnelling guarantee: match.ts picks the substep count so that the ball moves at most
 * MAX_SUBSTEP_MM (2 mm) per substep, while the capsule its centre must stay out of has radius
 * netHalfWidth + BALL_RADIUS_MM >= 9 mm. A centre that starts a substep outside the capsule therefore
 * ends it in the capsule's outer shell, never past its axis. In the straight part of the capsule the
 * push-out direction comes from the side the ball was on before the move, so it always goes back to
 * the side it came from. Slime push-outs are constrained the same way (see constrainBall).
 */

/**
 * Keeps the ball inside the outer walls and out of the net capsule, given that it was at x = px before
 * the latest move (integration or a slime push). Bounces with RESTITUTION. Pushes 'wall', 'net' and
 * 'cross' events. `tieSide` (-1 or 1) breaks the tie when the ball is exactly on top of the net.
 */
export function constrainBall(court: Court, b: Ball, px: number, tieSide: -1 | 1, events: SimEvent[]): void {
  const R = BALL_RADIUS_MM;
  const rr = court.netHalfWidth + R;
  const e = RESTITUTION;

  if (b.x - R < 0) {
    b.x = R;
    if (b.vx < 0) {
      if (-b.vx > MIN_BOUNCE_EVENT_SPEED) events.push({ type: 'wall', x: 0, y: b.y });
      b.vx = -b.vx * e;
    }
  } else if (b.x + R > court.width) {
    b.x = court.width - R;
    if (b.vx > 0) {
      if (b.vx > MIN_BOUNCE_EVENT_SPEED) events.push({ type: 'wall', x: court.width, y: b.y });
      b.vx = -b.vx * e;
    }
  }

  // net capsule: segment (netX, netTopY)-(netX, floorY), radius netHalfWidth
  const qy = clamp(b.y, court.netTopY, court.floorY);
  let dx = b.x - court.netX;
  const dy = b.y - qy;
  if (dx * dx + dy * dy < rr * rr) {
    let nx: number;
    let ny: number;
    if (b.y >= court.netTopY) {
      const side = px < court.netX ? -1 : px > court.netX ? 1 : tieSide;
      nx = side;
      ny = 0;
      b.x = court.netX + side * rr;
    } else {
      if (Math.abs(dx) < NET_TIE_EPS_MM) dx = tieSide * NET_TIE_EPS_MM;
      const d = Math.sqrt(dx * dx + dy * dy);
      nx = dx / d;
      ny = dy / d;
      b.x = court.netX + nx * rr;
      b.y = court.netTopY + ny * rr;
    }
    const vn = b.vx * nx + b.vy * ny;
    if (vn < 0) {
      if (-vn > MIN_BOUNCE_EVENT_SPEED) {
        events.push({ type: 'net', x: court.netX + nx * court.netHalfWidth, y: qy + ny * court.netHalfWidth });
      }
      b.vx -= (1 + e) * vn * nx;
      b.vy -= (1 + e) * vn * ny;
    }
  }

  if (px < court.netX !== b.x < court.netX) {
    events.push({ type: 'cross', toTeam: b.x < court.netX ? 0 : 1 });
  }
}

/**
 * One ball substep of length h: semi-implicit Euler with gravity and linear drag, then walls and net.
 * Returns the x where the ball touched the floor (the ball then rests on the floor, velocity 0), or null.
 */
export function ballSubstep(court: Court, b: Ball, h: number, tieSide: -1 | 1, events: SimEvent[]): number | null {
  const drag = 1 - AIR_DRAG * h;
  b.vy += GRAVITY * h;
  b.vx *= drag;
  b.vy *= drag;
  const px = b.x;
  b.x += b.vx * h;
  b.y += b.vy * h;
  constrainBall(court, b, px, tieSide, events);
  if (b.y + BALL_RADIUS_MM >= court.floorY) {
    b.y = court.floorY - BALL_RADIUS_MM;
    b.vx = 0;
    b.vy = 0;
    return b.x;
  }
  return null;
}

/** The PlayerBody fields slime motion reads and writes (also used by the client's local prediction). */
export type SlimeKinematics = Pick<PlayerBody, 'id' | 'team' | 'x' | 'y' | 'vx' | 'vy' | 'onGround' | 'airBoostsLeft'>;

/**
 * Allowed x range of a slime's centre: its TEAM's whole side of the court (teammates' phones and the
 * gaps between them included). The outer court edge and the net plane are walls for slimes over the
 * full height (also above the net top).
 */
export function slimeXRange(court: Pick<Court, 'width' | 'netX' | 'netHalfWidth'>, team: Team): { lo: number; hi: number } {
  const R = PLAYER_RADIUS_MM;
  const lo = team === 0 ? R : court.netX + court.netHalfWidth + R;
  const hi = team === 0 ? court.netX - court.netHalfWidth - R : court.width - R;
  if (lo > hi) {
    const mid = (lo + hi) / 2;
    return { lo: mid, hi: mid };
  }
  return { lo, hi };
}

/**
 * One slime substep: gravity and light air drag in the air, ground friction on the floor (a push glides,
 * then settles), confinement to its team's side (x; only the into-wall velocity is zeroed), the top of
 * the screen (y >= R) and the floor (landing: vy = 0, no bounce, air boosts refilled). Pushes 'land'.
 */
export function slimeSubstep(court: Court, p: SlimeKinematics, h: number, events: SimEvent[]): void {
  const R = PLAYER_RADIUS_MM;
  const groundY = court.floorY - R;
  if (p.onGround && p.vy >= 0 && p.y >= groundY - 1e-6) {
    p.vy = 0;
    p.y = groundY;
    const dv = GROUND_FRICTION * h;
    p.vx = Math.abs(p.vx) <= dv ? 0 : p.vx - Math.sign(p.vx) * dv;
  } else {
    p.onGround = false;
    p.vy += PLAYER_GRAVITY * h;
    const drag = 1 - PLAYER_AIR_DRAG * h;
    p.vx *= drag;
    p.vy *= drag;
  }
  p.x += p.vx * h;
  p.y += p.vy * h;

  const { lo, hi } = slimeXRange(court, p.team);
  if (p.x < lo) {
    p.x = lo;
    if (p.vx < 0) p.vx = 0;
  } else if (p.x > hi) {
    p.x = hi;
    if (p.vx > 0) p.vx = 0;
  }
  if (p.y < R) {
    p.y = R;
    if (p.vy < 0) p.vy = 0;
  }
  if (p.y >= groundY) {
    if (!p.onGround && p.vy > MIN_LAND_EVENT_SPEED) events.push({ type: 'land', playerId: p.id, x: p.x });
    p.y = groundY;
    p.vy = 0;
    p.onGround = true;
    p.airBoostsLeft = AIR_BOOSTS;
  }
}

/**
 * Largest upward speed a ball at height y may get from a hit or bump: MAX_UP_SPEED, and low enough that
 * the drag-free apex stays at most APEX_MAX_ABOVE_TOP_MM above the top edge of the screens (y = 0).
 */
export function maxUpSpeedAt(y: number): number {
  const rise = y + APEX_MAX_ABOVE_TOP_MM;
  return rise <= 0 ? 0 : Math.min(MAX_UP_SPEED, Math.sqrt(2 * GRAVITY * rise));
}

/**
 * Scales (vx, vy) down as a whole so that speed <= MAX_SPEED and upward speed <= maxUpSpeedAt(y)
 * (y defaults to the floor-free case: only MAX_UP_SPEED applies). The direction is kept.
 */
export function capBallVelocity(vx: number, vy: number, y = Infinity): { vx: number; vy: number } {
  const mag = Math.sqrt(vx * vx + vy * vy);
  let k = 1;
  if (mag > MAX_SPEED) k = MAX_SPEED / mag;
  const up = maxUpSpeedAt(y);
  if (-vy * k > up) k = up / -vy;
  return { vx: vx * k, vy: vy * k };
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
