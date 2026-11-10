import {
  CAR_MASS,
  CAR_RADIUS_MM,
  MAX_SPIN,
  RESTITUTION,
  SPIN_PER_IMPULSE,
  TANGENT_FRICTION,
  TANGENT_MU,
} from './constants.js';
import type { Motion } from './car.js';

export interface ContactResult {
  /** Normal impulse per unit mass (mm/s of velocity change of each car), 0 if not closing. */
  jn: number;
  /** Tangential impulse per unit mass (signed, along t = (-ny, nx)). */
  jt: number;
  /** Unit normal from a to b. */
  nx: number;
  ny: number;
}

/** Unit normal from a to b; coincident centres use +x (deterministic). */
export function contactNormal(a: Motion, b: Motion): { nx: number; ny: number; d: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-9) return { nx: 1, ny: 0, d };
  return { nx: dx / d, ny: dy / d, d };
}

/**
 * In place: the velocity part of a car-car contact (equal masses). Applies only while the cars overlap
 * or touch AND close in on each other:
 *   normal:     j = (1 + e) * v_rel_n / (1/m + 1/m)
 *   tangential: removes TANGENT_FRICTION of the tangential relative velocity, capped at TANGENT_MU * j
 *   spin:       both cars get -SPIN_PER_IMPULSE * jt (glancing hits spin them)
 * Momentum is conserved and kinetic energy never increases (e <= 1, tangential fraction <= 1).
 */
export function resolveContact(a: Motion, b: Motion, radius = CAR_RADIUS_MM): ContactResult {
  const { nx, ny, d } = contactNormal(a, b);
  if (d > 2 * radius) return { jn: 0, jt: 0, nx, ny };
  const rvx = a.vx - b.vx;
  const rvy = a.vy - b.vy;
  const vn = rvx * nx + rvy * ny;
  if (vn <= 0) return { jn: 0, jt: 0, nx, ny };
  const invMassSum = 1 / CAR_MASS + 1 / CAR_MASS;
  const j = ((1 + RESTITUTION) * vn) / invMassSum; // impulse
  const jn = j / CAR_MASS; // per unit mass
  a.vx -= jn * nx;
  a.vy -= jn * ny;
  b.vx += jn * nx;
  b.vy += jn * ny;
  const tx = -ny;
  const ty = nx;
  const vt = rvx * tx + rvy * ty;
  let jt = (TANGENT_FRICTION * vt) / invMassSum / CAR_MASS;
  const cap = TANGENT_MU * jn;
  jt = Math.max(-cap, Math.min(cap, jt));
  a.vx -= jt * tx;
  a.vy -= jt * ty;
  b.vx += jt * tx;
  b.vy += jt * ty;
  const dSpin = -SPIN_PER_IMPULSE * jt;
  a.spin = Math.max(-MAX_SPIN, Math.min(MAX_SPIN, a.spin + dSpin));
  b.spin = Math.max(-MAX_SPIN, Math.min(MAX_SPIN, b.spin + dSpin));
  return { jn, jt, nx, ny };
}

/** In place: push two overlapping cars apart, half the overlap each, along the normal. True if moved. */
export function separate(a: Motion, b: Motion, radius = CAR_RADIUS_MM): boolean {
  const { nx, ny, d } = contactNormal(a, b);
  const overlap = 2 * radius - d;
  if (overlap <= 0) return false;
  const half = overlap / 2 + 1e-6;
  a.x -= nx * half;
  a.y -= ny * half;
  b.x += nx * half;
  b.y += ny * half;
  return true;
}
