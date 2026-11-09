/**
 * Ghost Chase touch classifier (decision 0008): tap = jump, swipe down = slide, anything else = nothing.
 * Distances are measured in world mm (through the camera scale), so thresholds are the same physical
 * size on every phone. One action per touch at most.
 *
 * - Swipe down: at least SLIDE_MIN_MM of travel, pointing down within SLIDE_MAX_ANGLE_DEG of vertical.
 *   Fired on the move that recognises it (as early as possible).
 * - Any other movement of SLIDE_MIN_MM or more consumes the touch (no action).
 * - Tap: fired on lift when the touch travelled less than TAP_MAX_MM and lasted less than TAP_MAX_MS.
 *   A tap must wait for the lift: firing on touchdown would also jump at the start of every swipe down.
 */
export const SLIDE_MIN_MM = 4;
export const SLIDE_MAX_ANGLE_DEG = 35;
export const TAP_MAX_MM = 4;
export const TAP_MAX_MS = 300;

export type ChaseAction = 'jump' | 'slide';

export interface TouchSample {
  /** Canvas px. */
  x: number;
  y: number;
  /** ms. */
  t: number;
}

interface Touch {
  x: number;
  y: number;
  t: number;
  done: boolean;
}

const COS_MAX = Math.cos((SLIDE_MAX_ANGLE_DEG * Math.PI) / 180);

/** Classifies a finished or ongoing movement (dx, dy in mm, +y down). */
export function classifyMove(dxMm: number, dyMm: number): 'slide' | 'other' | 'none' {
  const d = Math.hypot(dxMm, dyMm);
  if (d < SLIDE_MIN_MM) return 'none';
  return dyMm / d >= COS_MAX ? 'slide' : 'other';
}

export class ChaseGesture {
  private readonly touches = new Map<number, Touch>();

  down(id: number, s: TouchSample): void {
    const t = this.touches.get(id);
    if (t) {
      t.x = s.x;
      t.y = s.y;
      t.t = s.t;
      t.done = false;
    } else this.touches.set(id, { x: s.x, y: s.y, t: s.t, done: false });
  }

  /** pointermove: 'slide' once when the touch becomes a swipe down. `pxPerMm` = canvas px per world mm. */
  move(id: number, s: TouchSample, pxPerMm: number): ChaseAction | null {
    const t = this.touches.get(id);
    if (!t || t.done) return null;
    const c = classifyMove((s.x - t.x) / pxPerMm, (s.y - t.y) / pxPerMm);
    if (c === 'none') return null;
    t.done = true;
    return c === 'slide' ? 'slide' : null;
  }

  /** pointerup: 'jump' for a short, still touch; a swipe down not seen by move() is still a slide. Ends the touch. */
  up(id: number, s: TouchSample, pxPerMm: number): ChaseAction | null {
    const t = this.touches.get(id);
    if (!t) return null;
    this.touches.delete(id);
    if (t.done) return null;
    const c = classifyMove((s.x - t.x) / pxPerMm, (s.y - t.y) / pxPerMm);
    if (c === 'slide') return 'slide';
    if (c === 'other') return null;
    return s.t - t.t < TAP_MAX_MS ? 'jump' : null;
  }

  cancel(id: number): void {
    this.touches.delete(id);
  }

  get activeTouches(): number {
    return this.touches.size;
  }
}
