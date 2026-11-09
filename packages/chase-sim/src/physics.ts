import {
  DT,
  EXTRA_FRAC_END,
  EXTRA_FRAC_START,
  FAST_FALL_GRAVITY_MULT,
  GRAVITY,
  JUMP_SPEED,
  MAX_SUBSTEP_MM,
  PAIR_CHANCE_END,
  PAIR_CHANCE_START,
  REACTION_END_S,
  REACTION_START_S,
  SKIP_CHANCE_END,
  SKIP_CHANCE_START,
  SLIDE_TICKS,
  SPEED_MAX,
  SPEED_RAMP_MM,
  SPEED_START,
} from './constants.js';
import { ghostHitbox, obstacleHitbox, overlaps } from './hitbox.js';
import type { Ghost, Obstacle } from './types.js';

/** 0..1 progress of the difficulty ramp, ease-out (smooth at the cap, never decreasing). */
export function rampAt(distanceMm: number): number {
  const u = Math.min(1, Math.max(0, distanceMm / SPEED_RAMP_MM));
  return 1 - (1 - u) * (1 - u);
}

/** Forward speed (mm/s) after running `distanceMm`. Monotonic, SPEED_START..SPEED_MAX. */
export function speedAt(distanceMm: number): number {
  return SPEED_START + (SPEED_MAX - SPEED_START) * rampAt(distanceMm);
}

/** Reaction time the generator leaves after the ghost is free again (s). */
export function reactionAt(distanceMm: number): number {
  return REACTION_START_S + (REACTION_END_S - REACTION_START_S) * rampAt(distanceMm);
}

/** Upper bound of the random extra spacing, as a fraction of the minimum spacing. */
export function extraFracAt(distanceMm: number): number {
  return EXTRA_FRAC_START + (EXTRA_FRAC_END - EXTRA_FRAC_START) * rampAt(distanceMm);
}

export function skipChanceAt(distanceMm: number): number {
  return SKIP_CHANCE_START + (SKIP_CHANCE_END - SKIP_CHANCE_START) * rampAt(distanceMm);
}

export function pairChanceAt(distanceMm: number): number {
  return PAIR_CHANCE_START + (PAIR_CHANCE_END - PAIR_CHANCE_START) * rampAt(distanceMm);
}

export function substepsFor(speed: number): number {
  return Math.max(1, Math.ceil((speed * DT) / MAX_SUBSTEP_MM));
}

/** Mutable working copy of the ghost plus the run distance. */
export interface Body extends Ghost {
  distance: number;
}

export function applyJump(b: Body): boolean {
  if (!b.onGround || b.state === 'crash') return false;
  b.onGround = false;
  b.vy = -JUMP_SPEED;
  b.state = 'jump';
  b.stateTicks = 0;
  b.fastFall = false;
  return true;
}

/** Returns 'slide' when a slide started now, 'fastFall' when it was queued for the landing, else null. */
export function applySlide(b: Body): 'slide' | 'fastFall' | null {
  if (b.state === 'crash') return null;
  if (b.onGround) {
    b.state = 'slide';
    b.stateTicks = 0;
    return 'slide';
  }
  if (b.fastFall) return null;
  b.fastFall = true;
  return 'fastFall';
}

export interface TickOutcome {
  crash: Obstacle | null;
  landed: boolean;
  /** The ghost landed from a fast fall and started sliding. */
  slideOnLanding: boolean;
}

/** Collision cull: obstacles farther than this from the ghost anchor cannot touch it. */
const CULL_MM = 40;

function firstHit(b: Body, obstacles: readonly Obstacle[], floorY: number): Obstacle | null {
  const gb = ghostHitbox(b);
  for (const o of obstacles) {
    if (Math.abs(o.x - b.x) > CULL_MM) continue;
    if (overlaps(gb, obstacleHitbox(o, { floorY }))) return o;
  }
  return null;
}

/**
 * One tick of ghost motion at constant forward `speed`, substepped so the ghost moves at most
 * MAX_SUBSTEP_MM per collision check. Mutates `b`. Stops at the first collision (b stays there).
 * Shared by step() and the generator's clearability check, so both see exactly the same physics.
 */
export function advanceTick(b: Body, speed: number, floorY: number, obstacles: readonly Obstacle[]): TickOutcome {
  const out: TickOutcome = { crash: null, landed: false, slideOnLanding: false };
  const n = substepsFor(speed);
  const h = DT / n;
  for (let i = 0; i < n; i++) {
    b.x += speed * h;
    b.distance += speed * h;
    if (!b.onGround) {
      const g = GRAVITY * (b.fastFall ? FAST_FALL_GRAVITY_MULT : 1);
      b.y += b.vy * h + 0.5 * g * h * h;
      b.vy += g * h;
      if (b.y >= floorY) {
        b.y = floorY;
        b.vy = 0;
        b.onGround = true;
        out.landed = true;
        b.state = b.fastFall ? 'slide' : 'run';
        out.slideOnLanding = b.fastFall;
        b.stateTicks = 0;
        b.fastFall = false;
      }
    }
    const hit = firstHit(b, obstacles, floorY);
    if (hit) {
      out.crash = hit;
      return out;
    }
  }
  b.stateTicks++;
  if (b.state === 'slide' && b.stateTicks >= SLIDE_TICKS) {
    b.state = 'run';
    b.stateTicks = 0;
  }
  return out;
}
