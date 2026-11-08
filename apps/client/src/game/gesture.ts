import { SWIPE_MIN_TRAVEL_MM } from '@mobop/sim';
import { screenToWorld, type Camera } from './camera.js';

/*
 * Swipe recognition (gameplay-rules.md "Control: swipe", v2.2). Only a real swipe is an input: at least
 * SWIPE_MIN_MM of travel on the screen, measured in world mm through the camera, so the thresholds are
 * the same physical size on every phone. Taps, touches and tiny jitters send nothing. Swipes count
 * anywhere on the phone. One swipe per touch.
 *
 * The WHOLE swipe is measured, not its slow start: it is sent at pointerup, or early (so latency stays
 * bounded) once it has travelled EARLY_SWIPE_MM or EARLY_SWIPE_MS have passed since it became a swipe.
 * Direction and speed = displacement from touchdown / elapsed (at least MIN_GESTURE_MS): the average
 * finger speed. If the last RECENT_MS of motion were faster (hold or slow drift, then a flick), that
 * recent window is used instead.
 */

/** A touch must travel at least this far (mm) to be a swipe. */
export const SWIPE_MIN_MM = SWIPE_MIN_TRAVEL_MM;
/** A swipe is sent early, before pointerup, once it has travelled this far from touchdown (mm)... */
export const EARLY_SWIPE_MM = 30;
/** ...or once this long (ms) has passed since it travelled SWIPE_MIN_MM (it became a swipe). */
export const EARLY_SWIPE_MS = 150;
/** Shortest duration used for velocity, so a one-frame flick cannot produce an absurd speed. */
export const MIN_GESTURE_MS = 25;
/** Recent-motion window (ms): a hold or slow drift followed by a flick is measured over this window. */
export const RECENT_MS = 150;
/** Gestures longer than this are long drags (documentation; the recent window rule covers them). */
export const LONG_DRAG_MS = 600;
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

/** Time of the first sample that is SWIPE_MIN_MM or more from the pointerdown (null: not a swipe yet). */
export function swipeStartTime(samples: readonly PointerSample[], cam: Camera): number | null {
  const down = samples[0];
  if (!down) return null;
  for (const s of samples) if (travelMm(down, s, cam) >= SWIPE_MIN_MM) return s.t;
  return null;
}

/**
 * Called on pointermove: returns the swipe once it has travelled EARLY_SWIPE_MM, or EARLY_SWIPE_MS after
 * it became a swipe (`swipeStartT`, computed from the samples when omitted). Otherwise null (the swipe is
 * sent at pointerup).
 */
export function earlyFlick(samples: readonly PointerSample[], cam: Camera, swipeStartT?: number | null): GestureIntent | null {
  const down = samples[0];
  const now = samples[samples.length - 1];
  if (!down || !now) return null;
  const travel = travelMm(down, now, cam);
  if (travel < SWIPE_MIN_MM) return null;
  const since = swipeStartT ?? swipeStartTime(samples, cam);
  if (travel < EARLY_SWIPE_MM && (since === null || now.t - since < EARLY_SWIPE_MS)) return null;
  return swipeFrom(samples, cam);
}

/**
 * Average velocity from touchdown to the last sample; if the last RECENT_MS of motion were faster
 * (a hold or slow drift, then a flick), the velocity of that recent window instead.
 */
function swipeFrom(samples: readonly PointerSample[], cam: Camera): GestureIntent {
  const down = samples[0]!;
  const end = samples[samples.length - 1]!;
  const whole = velocity(down, end, cam);
  const recent = velocity(sampleAt(samples, end.t - RECENT_MS), end, cam);
  const v = Math.hypot(recent.vx, recent.vy) > Math.hypot(whole.vx, whole.vy) ? recent : whole;
  const start = screenToWorld(cam, down.x, down.y);
  return { kind: 'flick', touchX: start.x, touchY: start.y, vx: v.vx, vy: v.vy };
}

/** World mm/s from a to b, over at least MIN_GESTURE_MS. */
function velocity(a: PointerSample, b: PointerSample, cam: Camera): { vx: number; vy: number } {
  const dt = Math.max(MIN_GESTURE_MS, b.t - a.t) / 1000;
  return { vx: (b.x - a.x) / cam.scale / dt, vy: (b.y - a.y) / cam.scale / dt };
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
 * windows), and the time the touch became a swipe. Sends at most one swipe per touch.
 */
export class SwipeTracker {
  private samples: PointerSample[] = [];
  private sent = false;
  private swipeAt: number | null = null;

  down(s: PointerSample): void {
    this.samples = [s];
    this.sent = false;
    this.swipeAt = null;
  }

  get active(): boolean {
    return this.samples.length > 0;
  }

  /** pointermove: the early swipe, once. */
  move(s: PointerSample, cam: Camera): GestureIntent | null {
    if (!this.active || this.sent) return null;
    this.push(s, cam);
    const g = earlyFlick(this.samples, cam, this.swipeAt);
    if (g) this.sent = true;
    return g;
  }

  /** pointerup: the swipe if it was not sent early and travelled far enough; ends the touch. */
  up(s: PointerSample, cam: Camera): GestureIntent | null {
    if (!this.active) return null;
    this.push(s, cam);
    const g = this.sent ? null : gestureToIntent(this.samples, cam);
    this.samples = [];
    this.sent = false;
    this.swipeAt = null;
    return g;
  }

  private push(s: PointerSample, cam: Camera): void {
    this.samples.push(s);
    if (this.swipeAt === null && travelMm(this.samples[0]!, s, cam) >= SWIPE_MIN_MM) this.swipeAt = s.t;
    // keep the pointerdown and about the last RECENT_MS + one sample of motion
    const keepFrom = s.t - RECENT_MS - 50;
    while (this.samples.length > 3 && this.samples[1]!.t < keepFrom) this.samples.splice(1, 1);
  }
}
