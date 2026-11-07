import { screenToWorld, type Camera } from './camera.js';

/*
 * Any touch on the canvas becomes an intent: a tap or a flick. There is no client-side radius filter,
 * because the whole screen is the player's zone; the server decides whether Bloop was over this phone.
 */

/** A flick must end within this time after pointerdown. */
export const FLICK_MAX_MS = 350;
/** Travel in CSS px below which a gesture is a tap. */
export const FLICK_MIN_PX = 12;
/** A flick is sent early (before pointerup) once it has travelled this far (CSS px)... */
export const EARLY_FLICK_PX = 28;
/** ...or travelled FLICK_MIN_PX for at least this long. Keeps input latency low. */
export const EARLY_FLICK_MS = 70;
/** Shortest duration used for velocity, so a single-frame swipe cannot produce an infinite speed. */
export const MIN_GESTURE_MS = 16;

export interface PointerSample {
  /** Canvas px (the canvas is rendered at devicePixelRatio, so 1 CSS px = dpr canvas px). */
  x: number;
  y: number;
  /** ms (performance.now()). */
  t: number;
}

export type GestureIntent =
  | { kind: 'flick'; touchX: number; touchY: number; vx: number; vy: number }
  | { kind: 'tap'; touchX: number; touchY: number };

/**
 * Converts a finished (pointerup) gesture into an intent. `dpr` = canvas px per CSS px.
 * - travel < FLICK_MIN_PX CSS px: tap at the pointerdown position.
 * - travel >= FLICK_MIN_PX within FLICK_MAX_MS: flick, velocity = displacement / duration in world mm/s.
 * - slower drags: a tap as well, so no touch is ever silently dropped.
 */
export function gestureToIntent(down: PointerSample, up: PointerSample, cam: Camera, dpr = 1): GestureIntent {
  const travelCss = Math.hypot(up.x - down.x, up.y - down.y) / dpr;
  if (travelCss < FLICK_MIN_PX || up.t - down.t > FLICK_MAX_MS) {
    const start = screenToWorld(cam, down.x, down.y);
    return { kind: 'tap', touchX: start.x, touchY: start.y };
  }
  return flickFrom(down, up, cam);
}

/**
 * Called on pointermove: returns a flick as soon as the swipe is clearly a flick, so the intent
 * reaches the server before the ball has moved far from where the finger landed.
 */
export function earlyFlick(down: PointerSample, now: PointerSample, cam: Camera, dpr = 1): GestureIntent | null {
  const travelCss = Math.hypot(now.x - down.x, now.y - down.y) / dpr;
  const dt = now.t - down.t;
  if (dt > FLICK_MAX_MS) return null;
  if (travelCss >= EARLY_FLICK_PX || (travelCss >= FLICK_MIN_PX && dt >= EARLY_FLICK_MS)) {
    return flickFrom(down, now, cam);
  }
  return null;
}

function flickFrom(down: PointerSample, end: PointerSample, cam: Camera): GestureIntent {
  const start = screenToWorld(cam, down.x, down.y);
  const dt = Math.max(MIN_GESTURE_MS, end.t - down.t) / 1000;
  return {
    kind: 'flick',
    touchX: start.x,
    touchY: start.y,
    vx: (end.x - down.x) / cam.scale / dt,
    vy: (end.y - down.y) / cam.scale / dt,
  };
}
