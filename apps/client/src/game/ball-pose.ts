import { MAX_SPEED, type Mood } from '@mobop/sim';
import { BALL_FACES, type BallFace } from '../assets/manifest.js';

/** Frame index in ASSETS.sprites.ballFaces for a sim mood. Every sim mood has a face of the same name. */
export function moodFrame(mood: Mood): number {
  const face: BallFace = mood;
  const i = BALL_FACES.indexOf(face);
  return i < 0 ? BALL_FACES.indexOf('happy') : i;
}

/**
 * Ball art geometry, measured from the approved 256 px face cells (alpha bounding box):
 * body (with outline) spans x 54..201 and y 66..243; the skirt bottom touches the floor when the
 * ball centre is one radius above it. So the visible body width is 148/256 of the cell, and the
 * physics centre sits 74 px (half the body width) above the bottom: y = 169/256.
 */
export const BALL_ART = { bodyWidthFraction: 148 / 256, originX: 0.5, originY: 169 / 256 } as const;

/** Sprite display width (world mm) so the visible body diameter equals 2 * radius. */
export function ballSpriteSize(radiusMm: number): number {
  return (2 * radiusMm) / BALL_ART.bodyWidthFraction;
}

export interface BallPose {
  /** Axis of the deformation (radians). */
  angle: number;
  /** Scale along the axis. */
  along: number;
  /** Scale across the axis (keeps area about constant). */
  across: number;
  /** Small visual lean of the face in radians. */
  tilt: number;
}

/** Max stretch from speed alone. */
export const SPEED_STRETCH = 0.22;
/** How long an impact squash rings (s). */
export const SQUASH_TIME = 0.28;

export interface Squash {
  /** Seconds since the impact. */
  age: number;
  /** Peak amount (0.3 = 30% shorter along the axis at the first moment). */
  amount: number;
  /** Impact axis (radians). */
  angle: number;
}

/**
 * Procedural squash and stretch. A fresh impact squash wins over the speed stretch; it decays as
 * a damped spring so Bloop wobbles once. Without an impact, Bloop stretches along its velocity.
 */
export function ballPose(vx: number, vy: number, squash: Squash | null): BallPose {
  const speed = Math.hypot(vx, vy);
  const tilt = clamp(vx / MAX_SPEED, -1, 1) * 0.18;
  if (squash && squash.age < SQUASH_TIME) {
    const t = squash.age / SQUASH_TIME;
    const s = squash.amount * Math.exp(-4 * t) * Math.cos(t * Math.PI * 2.2);
    return { angle: squash.angle, along: 1 - s, across: 1 + s * 0.7, tilt };
  }
  if (speed < 1) return { angle: 0, along: 1, across: 1, tilt };
  const k = SPEED_STRETCH * Math.min(1, speed / MAX_SPEED);
  return { angle: Math.atan2(vy, vx), along: 1 + k, across: 1 / (1 + k), tilt };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
