import type { Camera } from './camera.js';
import { SwipeTracker, type PointerSample } from './gesture.js';

/** One drive: the finger's average swipe velocity in world mm/s (+y down), plus where the touch started (world mm). */
export interface DriveSwipe {
  vx: number;
  vy: number;
  touchX: number;
  touchY: number;
}

/**
 * Bumper Bash input: the same whole-swipe gesture as Slime Volley v2.2 (gesture.ts SwipeTracker). A touch must
 * travel 4 mm to count; taps send nothing; one drive per touch, sent at pointerup or early at 30 mm / 150 ms
 * after it became a swipe, so steering stays responsive. One tracker per pointer (several fingers work).
 */
export class BashGesture {
  private readonly touches = new Map<number, SwipeTracker>();

  down(id: number, s: PointerSample): void {
    let t = this.touches.get(id);
    if (!t) {
      t = new SwipeTracker();
      this.touches.set(id, t);
    }
    t.down(s);
  }

  move(id: number, s: PointerSample, cam: Camera): DriveSwipe | null {
    const g = this.touches.get(id)?.move(s, cam);
    return g ? { vx: g.vx, vy: g.vy, touchX: g.touchX, touchY: g.touchY } : null;
  }

  up(id: number, s: PointerSample, cam: Camera): DriveSwipe | null {
    const t = this.touches.get(id);
    if (!t) return null;
    const g = t.up(s, cam);
    return g ? { vx: g.vx, vy: g.vy, touchX: g.touchX, touchY: g.touchY } : null;
  }

  cancel(id: number): void {
    this.touches.delete(id);
  }
}
