import {
  AIR_DRAG,
  BALL_RADIUS_MM,
  DT,
  GRAVITY,
  MAX_SUBSTEP_MM,
  MIN_BOUNCE_EVENT_SPEED,
  MIN_SUBSTEPS,
  NET_TIE_EPS_MM,
  RESTITUTION,
} from './constants.js';
import type { Ball, Court, SimEvent } from './types.js';

export interface BallStepResult {
  ball: Ball;
  /** x where the ball touched the floor this tick, or null. The ball stops on the floor. */
  floorX: number | null;
}

/**
 * Advances the ball by one tick (DT) in substeps. Semi-implicit Euler with gravity and linear drag.
 * Collisions: outer walls (x = 0 and x = court.width), the net capsule, the floor (ends the tick).
 *
 * Tunnelling guarantee: each substep moves the ball at most MAX_SUBSTEP_MM (2 mm), while the capsule
 * that the ball centre must stay out of has radius netHalfWidth + BALL_RADIUS_MM >= 12 mm. A centre
 * that starts a substep outside the capsule therefore always ends it in the capsule's outer shell,
 * never past its axis. In the straight part of the capsule the push-out direction is taken from the
 * side the ball was on before the substep, so it is always pushed back to the side it came from.
 *
 * `tieSide` (-1 or 1) breaks the tie when the ball lands exactly on top of the net's cap.
 * Pushes 'wall', 'net' and 'cross' events.
 */
export function stepBall(court: Court, start: Ball, tieSide: -1 | 1, events: SimEvent[]): BallStepResult {
  const R = BALL_RADIUS_MM;
  const rr = court.netHalfWidth + R;
  const speed = Math.sqrt(start.vx * start.vx + start.vy * start.vy) + GRAVITY * DT;
  const n = Math.max(MIN_SUBSTEPS, Math.ceil((speed * DT) / MAX_SUBSTEP_MM));
  const h = DT / n;
  const drag = 1 - AIR_DRAG * h;
  const e = RESTITUTION;
  let { x, y, vx, vy } = start;

  for (let i = 0; i < n; i++) {
    vy += GRAVITY * h;
    vx *= drag;
    vy *= drag;
    const px = x;
    x += vx * h;
    y += vy * h;

    // outer walls
    if (x - R < 0) {
      x = R;
      if (vx < 0) {
        if (-vx > MIN_BOUNCE_EVENT_SPEED) events.push({ type: 'wall', x: 0, y });
        vx = -vx * e;
      }
    } else if (x + R > court.width) {
      x = court.width - R;
      if (vx > 0) {
        if (vx > MIN_BOUNCE_EVENT_SPEED) events.push({ type: 'wall', x: court.width, y });
        vx = -vx * e;
      }
    }

    // net capsule: segment (netX, netTopY)-(netX, floorY), radius netHalfWidth
    const qy = clamp(y, court.netTopY, court.floorY);
    let dx = x - court.netX;
    const dy = y - qy;
    if (dx * dx + dy * dy < rr * rr) {
      let nx: number;
      let ny: number;
      if (y >= court.netTopY) {
        const side = px < court.netX ? -1 : px > court.netX ? 1 : tieSide;
        nx = side;
        ny = 0;
        x = court.netX + side * rr;
      } else {
        if (Math.abs(dx) < NET_TIE_EPS_MM) dx = tieSide * NET_TIE_EPS_MM;
        const d = Math.sqrt(dx * dx + dy * dy);
        nx = dx / d;
        ny = dy / d;
        x = court.netX + nx * rr;
        y = court.netTopY + ny * rr;
      }
      const vn = vx * nx + vy * ny;
      if (vn < 0) {
        if (-vn > MIN_BOUNCE_EVENT_SPEED) {
          events.push({ type: 'net', x: court.netX + nx * court.netHalfWidth, y: qy + ny * court.netHalfWidth });
        }
        vx -= (1 + e) * vn * nx;
        vy -= (1 + e) * vn * ny;
      }
    }

    if (px < court.netX !== x < court.netX) {
      events.push({ type: 'cross', toTeam: x < court.netX ? 0 : 1 });
    }

    if (y + R >= court.floorY) {
      y = court.floorY - R;
      return { ball: { x, y, vx: 0, vy: 0 }, floorX: x };
    }
  }
  return { ball: { x, y, vx, vy }, floorX: null };
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
