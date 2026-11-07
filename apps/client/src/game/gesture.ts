import { BALL_RADIUS_MM, HIT_RADIUS_FACTOR } from '@mobop/sim';
import { screenToWorld, type Camera } from './camera.js';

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
 * - slower drags: null (ignored).
 */
export function gestureToIntent(down: PointerSample, up: PointerSample, cam: Camera, dpr = 1): GestureIntent | null {
  const travelCss = Math.hypot(up.x - down.x, up.y - down.y) / dpr;
  if (travelCss < FLICK_MIN_PX) {
    const start = screenToWorld(cam, down.x, down.y);
    return { kind: 'tap', touchX: start.x, touchY: start.y };
  }
  if (up.t - down.t > FLICK_MAX_MS) return null;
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

/** True when a touch at (x, y) in world mm starts within the sim's hit radius of the ball. */
export function withinHitRadius(x: number, y: number, ball: { x: number; y: number }): boolean {
  const reach = HIT_RADIUS_FACTOR * BALL_RADIUS_MM;
  const dx = x - ball.x;
  const dy = y - ball.y;
  return dx * dx + dy * dy <= reach * reach;
}

/**
 * The finger landed at `touch` while the ball was drawn at `ballAtDown`. By the time the intent is sent
 * the ball is drawn at `ballNow`. Keep the touch's offset from the ball, so the server's hit-radius check
 * (made against the ball at the render tick of sending) judges where the finger hit the ball.
 */
export function anchorTouchToBall(
  touch: { x: number; y: number },
  ballAtDown: { x: number; y: number },
  ballNow: { x: number; y: number },
): { x: number; y: number } {
  return { x: touch.x + (ballNow.x - ballAtDown.x), y: touch.y + (ballNow.y - ballAtDown.y) };
}
