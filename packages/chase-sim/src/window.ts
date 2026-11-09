/**
 * Action windows at a CONSTANT forward speed, as anchor offsets relative to the obstacle anchor.
 * Used for planning (where can an obstacle go on a phone) and for the per-track speed table.
 * The generator then verifies every obstacle exactly on the real run timeline (timeline.ts).
 */
import { GHOST_RUN_HITBOX, GHOST_SLIDE_HITBOX, OBSTACLES } from './constants.js';
import { obstacleHitbox } from './hitbox.js';
import { advanceTick, applyJump, applySlide, type Body } from './physics.js';
import type { ObstacleKind } from './types.js';

/** Furthest-back ghost hitbox edge: the ghost is past an obstacle once anchor + BACK_MM > its right edge. */
export const BACK_MM = Math.min(GHOST_RUN_HITBOX.x0, GHOST_SLIDE_HITBOX.x0);

/** Anchor offsets (mm, relative to the obstacle x) of the earliest and latest action that clear it. */
export interface WindowOffsets {
  e: number;
  l: number;
}

const FLOOR_Y = 100;

function clearsFrom(kind: ObstacleKind, anchor: number, v: number): boolean {
  const o = { id: 0, kind, x: 0 };
  const b: Body = { x: anchor, y: FLOOR_Y, vy: 0, onGround: true, state: 'run', stateTicks: 0, fastFall: false, distance: 0 };
  if (OBSTACLES[kind].ground) applyJump(b);
  else applySlide(b);
  const x1 = obstacleHitbox(o, { floorY: FLOOR_Y }).x1;
  for (let i = 0; i < 600; i++) {
    if (advanceTick(b, v, FLOOR_Y, [o]).crash) return false;
    if (b.x + BACK_MM > x1) return true;
  }
  return false;
}

/** Bisect the boundary between a clearing anchor `ok` and a failing anchor `bad`. */
function bisect(kind: ObstacleKind, ok: number, bad: number, v: number): number {
  for (let i = 0; i < 8; i++) {
    const mid = (ok + bad) / 2;
    if (clearsFrom(kind, mid, v)) ok = mid;
    else bad = mid;
  }
  return ok;
}

const cache = new Map<string, WindowOffsets | null>();

/**
 * Window offsets for `kind` at constant speed v (rounded to 0.5 mm/s for caching). Null when no action
 * clears it. The window is contiguous: every anchor between e and l clears.
 */
export function windowOffsets(kind: ObstacleKind, speed: number): WindowOffsets | null {
  const v = Math.round(speed * 2) / 2;
  const key = `${kind}|${v}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const step = v / 60;
  const contact = OBSTACLES[kind].hitbox.x0 - GHOST_RUN_HITBOX.x1;
  let a = contact - step / 2;
  let l: number | null = null;
  for (let i = 0; i < 120; i++, a -= step) {
    if (clearsFrom(kind, a, v)) {
      l = bisect(kind, a, a + step, v);
      break;
    }
  }
  let res: WindowOffsets | null = null;
  if (l !== null) {
    let b = l - step;
    while (clearsFrom(kind, b, v)) b -= step;
    res = { e: bisect(kind, b + step, b, v), l };
  }
  cache.set(key, res);
  return res;
}
