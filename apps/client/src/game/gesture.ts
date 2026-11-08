import { SWIPE_MIN_TRAVEL_MM } from '@mobop/sim';
import { screenToWorld, type Camera } from './camera.js';

/*
 * Swipe recognition (gameplay-rules.md "Control: swipe", v2.1). Only a real swipe is an input: at least
 * SWIPE_MIN_MM of travel on the screen, measured in world mm through the camera, so the thresholds are
 * the same physical size on every phone. Taps, touches and tiny jitters send nothing. Swipes count
 * anywhere on the phone. Velocity = displacement / max(duration, MIN_GESTURE_MS) in world mm/s.
 */

/** A touch must travel at least this far (mm) to be a swipe. */
export const SWIPE_MIN_MM = SWIPE_MIN_TRAVEL_MM;
/** A swipe is sent early, before pointerup, once it has travelled this far (mm)... */
export const EARLY_SWIPE_MM = 6;
/**
 * ...and lasted at least this long. Also the shortest duration used for velocity, so a one-frame flick
 * cannot produce an absurd speed, and an early send never under-measures a fast flick.
 */
export const MIN_GESTURE_MS = 40;
/** Gestures longer than this use only the last RECENT_MS of motion for their velocity (hold, then swipe). */
export const LONG_DRAG_MS = 600;
export const RECENT_MS = 150;
/** A gap between pointer samples longer than this means the finger held still (browsers send no moves then). */
const STILL_GAP_MS = 50;

export interface PointerSample {
  /** Canvas px (the camera maps canvas px to world mm). */
  x: number;
  y: number;
  /** ms (performance.now()). */
  t: number;
}

export interface GestureIntent {
  kind: 'flick';
  /** World mm of the pointerdown (diagnostics only). */
  touchX: number;
  touchY: number;
  /** Swipe velocity, world mm/s. */
  vx: number;
  vy: number;
}

/** Screen travel between two samples in world mm. */
export function travelMm(a: PointerSample, b: PointerSample, cam: Camera): number {
  return Math.hypot(b.x - a.x, b.y - a.y) / cam.scale;
}

/**
 * The finished gesture (pointerup): a swipe intent, or null when the touch travelled less than
 * SWIPE_MIN_MM (a tap or a touch does nothing). `samples[0]` is the pointerdown, the last one the pointerup.
 */
export function gestureToIntent(samples: readonly PointerSample[], cam: Camera): GestureIntent | null {
  const down = samples[0];
  const end = samples[samples.length - 1];
  if (!down || !end || travelMm(down, end, cam) < SWIPE_MIN_MM) return null;
  return swipeFrom(samples, cam);
}

/**
 * Called on pointermove: returns the swipe as soon as it is clearly one (EARLY_SWIPE_MM travelled and
 * MIN_GESTURE_MS elapsed), so the input reaches the sim while the finger is still moving.
 */
export function earlyFlick(samples: readonly PointerSample[], cam: Camera): GestureIntent | null {
  const down = samples[0];
  const now = samples[samples.length - 1];
  if (!down || !now) return null;
  if (now.t - down.t < MIN_GESTURE_MS || travelMm(down, now, cam) < EARLY_SWIPE_MM) return null;
  return swipeFrom(samples, cam);
}

/** Velocity from the start of the gesture, or from its last RECENT_MS when it is a long, slow drag. */
function swipeFrom(samples: readonly PointerSample[], cam: Camera): GestureIntent {
  const down = samples[0]!;
  const end = samples[samples.length - 1]!;
  const from = end.t - down.t > LONG_DRAG_MS ? sampleAt(samples, end.t - RECENT_MS) : down;
  const dt = Math.max(MIN_GESTURE_MS, end.t - from.t) / 1000;
  const start = screenToWorld(cam, down.x, down.y);
  return {
    kind: 'flick',
    touchX: start.x,
    touchY: start.y,
    vx: (end.x - from.x) / cam.scale / dt,
    vy: (end.y - from.y) / cam.scale / dt,
  };
}

/** Pointer position at time t, interpolated between samples (clamped to the first / last sample). */
export function sampleAt(samples: readonly PointerSample[], t: number): PointerSample {
  const first = samples[0]!;
  if (t <= first.t) return first;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1]!;
    const b = samples[i]!;
    if (t <= b.t) {
      // no pointermove for a while = the finger was holding still at a
      if (b.t - a.t > STILL_GAP_MS) return { x: a.x, y: a.y, t };
      const k = b.t > a.t ? (t - a.t) / (b.t - a.t) : 1;
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, t };
    }
  }
  return samples[samples.length - 1]!;
}

/**
 * Keeps the pointer samples of one touch: the pointerdown plus the recent moves (enough for RECENT_MS
 * windows). Sends at most one swipe per touch.
 */
export class SwipeTracker {
  private samples: PointerSample[] = [];
  private sent = false;

  down(s: PointerSample): void {
    this.samples = [s];
    this.sent = false;
  }

  get active(): boolean {
    return this.samples.length > 0;
  }

  /** pointermove: the early swipe, once. */
  move(s: PointerSample, cam: Camera): GestureIntent | null {
    if (!this.active || this.sent) return null;
    this.push(s);
    const g = earlyFlick(this.samples, cam);
    if (g) this.sent = true;
    return g;
  }

  /** pointerup: the swipe if it was not sent early and travelled far enough; ends the touch. */
  up(s: PointerSample, cam: Camera): GestureIntent | null {
    if (!this.active) return null;
    this.push(s);
    const g = this.sent ? null : gestureToIntent(this.samples, cam);
    this.samples = [];
    this.sent = false;
    return g;
  }

  private push(s: PointerSample): void {
    this.samples.push(s);
    // keep the pointerdown and about the last RECENT_MS + one sample of motion
    const keepFrom = s.t - RECENT_MS - 50;
    while (this.samples.length > 3 && this.samples[1]!.t < keepFrom) this.samples.splice(1, 1);
  }
}
