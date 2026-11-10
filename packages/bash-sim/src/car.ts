import {
  DRIVE_COOLDOWN_TICKS,
  DT,
  FRICTION_DECEL,
  FRICTION_LINEAR,
  IMPULSE_MAX,
  IMPULSE_MIN,
  MAX_SPEED,
  MAX_SPIN,
  MAX_TURN_RATE,
  MIN_TURN_SPEED,
  SPIN_DECAY,
  SUBSTEPS,
  SWIPE_MAX_SPEED,
  SWIPE_MIN_SPEED,
  TURN_RATE_PER_SPEED,
} from './constants.js';
import type { Car } from './types.js';

/** CONTRACT. A car is on the floor and obeys input / collides only in state 'drive'. */
export function carAlive(car: Car): boolean {
  return car.state === 'drive';
}

/** CONTRACT. Swipe speed (mm/s) -> power 0..1 (SWIPE_MIN_SPEED -> 0, SWIPE_MAX_SPEED -> 1, clamped). */
export function swipePower(speed: number): number {
  if (!Number.isFinite(speed)) return 0;
  const p = (speed - SWIPE_MIN_SPEED) / (SWIPE_MAX_SPEED - SWIPE_MIN_SPEED);
  return Math.min(1, Math.max(0, p));
}

/**
 * CONTRACT. The swipe rule: the impulse (mm/s, added to the car's velocity) for a swipe velocity (vx, vy).
 * Direction = swipe direction, size IMPULSE_MIN..IMPULSE_MAX by swipePower. null for a zero or invalid swipe.
 */
export function driveImpulse(vx: number, vy: number): { ix: number; iy: number } | null {
  if (!Number.isFinite(vx) || !Number.isFinite(vy)) return null;
  const speed = Math.hypot(vx, vy);
  if (speed < 1e-6) return null;
  const size = IMPULSE_MIN + (IMPULSE_MAX - IMPULSE_MIN) * swipePower(speed);
  return { ix: (vx / speed) * size, iy: (vy / speed) * size };
}

/** Scale (vx, vy) down to at most `max` (direction kept). */
export function capSpeed(vx: number, vy: number, max: number): { vx: number; vy: number } {
  const s = Math.hypot(vx, vy);
  if (s <= max) return { vx, vy };
  return { vx: (vx / s) * max, vy: (vy / s) * max };
}

/**
 * Apply a swipe to a car at `tick` (pure; the client's local prediction uses this too). Returns the new car
 * and the applied impulse, or null if the swipe is not accepted (not driving, cooldown, invalid swipe).
 * Does not check spawn protection: protected cars can drive.
 */
export function applyDrive(
  car: Car,
  vx: number,
  vy: number,
  tick: number,
): { car: Car; ix: number; iy: number } | null {
  if (!carAlive(car) || tick < car.nextInputTick) return null;
  const imp = driveImpulse(vx, vy);
  if (!imp) return null;
  const v = capSpeed(car.vx + imp.ix, car.vy + imp.iy, MAX_SPEED);
  return { car: { ...car, vx: v.vx, vy: v.vy, nextInputTick: tick + DRIVE_COOLDOWN_TICKS }, ix: imp.ix, iy: imp.iy };
}

/** Wrap an angle to (-PI, PI]. */
export function wrapAngle(a: number): number {
  let r = a % (2 * Math.PI);
  if (r <= -Math.PI) r += 2 * Math.PI;
  else if (r > Math.PI) r -= 2 * Math.PI;
  return r;
}

/** Fields carSubstep reads and writes. */
export type Motion = Pick<Car, 'x' | 'y' | 'vx' | 'vy' | 'angle' | 'spin'>;

/**
 * Speed after dt of friction: dv/dt = -k v - c, solved exactly; never below 0 (friction never reverses).
 * With k = 0 (falling) only the linear part applies when c = 0.
 */
export function frictionSpeed(speed: number, dt: number, k: number, c: number): number {
  if (speed <= 0) return 0;
  if (k <= 0) return Math.max(0, speed - c * dt);
  const ck = c / k;
  return Math.max(0, (speed + ck) * Math.exp(-k * dt) - ck);
}

/** Distance (mm) a lone car at `speed` glides before friction stops it (continuous-time formula). */
export function glideDistance(speed: number, k = FRICTION_LINEAR, c = FRICTION_DECEL): number {
  if (!(speed > 0)) return 0;
  if (k <= 0) return (speed * speed) / (2 * c);
  return (speed - (c / k) * Math.log(1 + (k * speed) / c)) / k;
}

/** In place: one integration step of a driving car (friction, move, facing, spin). */
export function integrate(m: Motion, dt: number, k = FRICTION_LINEAR, c = FRICTION_DECEL): void {
  const speed = Math.hypot(m.vx, m.vy);
  if (speed > 0) {
    const s2 = frictionSpeed(speed, dt, k, c);
    const f = s2 / speed;
    m.vx *= f;
    m.vy *= f;
  }
  m.x += m.vx * dt;
  m.y += m.vy * dt;
  // facing: turn toward the velocity, rate proportional to speed (no snap)
  const s = Math.hypot(m.vx, m.vy);
  let angle = m.angle;
  if (s >= MIN_TURN_SPEED) {
    const diff = wrapAngle(Math.atan2(m.vy, m.vx) - angle);
    const maxTurn = Math.min(MAX_TURN_RATE, TURN_RATE_PER_SPEED * s) * dt;
    angle += Math.max(-maxTurn, Math.min(maxTurn, diff));
  }
  angle += m.spin * dt;
  m.angle = wrapAngle(angle);
  m.spin = Math.max(-MAX_SPIN, Math.min(MAX_SPIN, m.spin)) * Math.exp(-SPIN_DECAY * dt);
  if (Math.abs(m.spin) < 1e-4) m.spin = 0;
}

/**
 * CONTRACT (client prediction). One substep (DT / SUBSTEPS) of a lone driving car: friction, motion,
 * facing and spin. Pure. Collisions and the line are handled by step().
 */
export function carSubstep(car: Car, dt: number = DT / SUBSTEPS): Car {
  const next = { ...car };
  integrate(next, dt);
  return next;
}

/** A lone driving car advanced one full tick (SUBSTEPS substeps), as step() does without contacts. Pure. */
export function carTick(car: Car): Car {
  const next = { ...car };
  for (let i = 0; i < SUBSTEPS; i++) integrate(next, DT / SUBSTEPS);
  return next;
}
