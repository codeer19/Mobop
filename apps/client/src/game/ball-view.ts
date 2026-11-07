import { BALL_RADIUS_MM, MAX_SPEED } from '@mobop/sim';
import { ASSETS } from '../assets/manifest.js';

/*
 * Pure drawing math for the volleyball (no Phaser). Every sprite is scaled so its outlined
 * silhouette (`diameter` in the manifest, px of the file) is 2 x BALL_RADIUS_MM in world mm.
 */

/** The spin sheet's seam pattern repeats every 120 degrees (8 frames of 15 degrees). */
export const SPIN_REPEAT_RAD = (2 * Math.PI) / 3;
/** Above this speed the motion-blur ("fast") sprite replaces the spin frames. */
export const FAST_SPEED = 0.7 * MAX_SPEED;
/** Below this speed no trail is drawn. */
export const TRAIL_MIN_SPEED = 120;
/** Trail opacity at MAX_SPEED. */
export const TRAIL_MAX_ALPHA = 0.85;

/** World mm per file px so that `diameterPx` maps onto the ball diameter. */
export function ballScale(diameterPx: number, radiusMm = BALL_RADIUS_MM): number {
  return (2 * radiusMm) / diameterPx;
}

/** Spin-sheet frame for a ball rotation (radians, any sign): angle modulo the 120 degree pattern repeat. */
export function spinFrame(angle: number, frameCount: number = ASSETS.ball.spin.frameCount): number {
  if (!Number.isFinite(angle)) return 0;
  const a = ((angle % SPIN_REPEAT_RAD) + SPIN_REPEAT_RAD) % SPIN_REPEAT_RAD;
  return Math.min(frameCount - 1, Math.floor((a / SPIN_REPEAT_RAD) * frameCount));
}

export type BallLook = 'spin' | 'fast';

export function ballLook(speed: number): BallLook {
  return speed >= FAST_SPEED ? 'fast' : 'spin';
}

export interface TrailPose {
  visible: boolean;
  /** Rotation of the trail (head at the ball centre, tail behind the ball). */
  angle: number;
  /** Length in world mm. */
  length: number;
  alpha: number;
}

/** Motion trail: rotated to the velocity, longer and more opaque with speed. */
export function trailPose(vx: number, vy: number, radiusMm = BALL_RADIUS_MM): TrailPose {
  const speed = Math.hypot(vx, vy);
  if (!(speed > TRAIL_MIN_SPEED)) return { visible: false, angle: 0, length: 0, alpha: 0 };
  const t = Math.min(1, (speed - TRAIL_MIN_SPEED) / (MAX_SPEED - TRAIL_MIN_SPEED));
  return {
    visible: true,
    angle: Math.atan2(vy, vx),
    // the trail art is 4:1; at full speed it is 4 ball diameters long
    length: 2 * radiusMm * (1.5 + 2.5 * t),
    alpha: TRAIL_MAX_ALPHA * t,
  };
}

/** Floor shadow under the ball: shrinks with height (ink 18%). Returns the ellipse width in mm. */
export function shadowWidth(heightAboveFloorMm: number, radiusMm = BALL_RADIUS_MM): number {
  return 2 * Math.max(0.4 * radiusMm, 0.99 * radiusMm - Math.max(0, heightAboveFloorMm) / 14);
}

/** Size factor of the hit burst for a hit power 0..1 (the power indicator). */
export function hitBurstScale(power: number): number {
  const p = Number.isFinite(power) ? Math.min(1, Math.max(0, power)) : 0;
  return 1 + 0.35 * p;
}
