import { GHOST_RUN_HITBOX, GHOST_SLIDE_HITBOX, OBSTACLES, OVERHEAD_BOTTOM_MM } from './constants.js';
import type { Ghost, Obstacle, ObstacleKind, Track } from './types.js';

/** Axis-aligned box in UNWRAPPED world mm (+y down): x0 < x1, y0 (top) < y1 (bottom). */
export interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export function isGround(kind: ObstacleKind): boolean {
  return OBSTACLES[kind].ground;
}

/** CONTRACT. The ghost's hitbox: the low slide box while sliding, otherwise the run box. */
export function ghostHitbox(ghost: Pick<Ghost, 'x' | 'y' | 'state'>): Box {
  const hb = ghost.state === 'slide' ? GHOST_SLIDE_HITBOX : GHOST_RUN_HITBOX;
  return { x0: ghost.x + hb.x0, x1: ghost.x + hb.x1, y0: ghost.y - hb.y1, y1: ghost.y - hb.y0 };
}

/**
 * CONTRACT. Obstacle hitbox. Ground: from the ground up to its height. Overhead: from its bottom edge
 * (OVERHEAD_BOTTOM_MM above the ground) all the way up to y = 0, because the hang line counts as well,
 * so jumping into an overhead obstacle is a hit.
 */
export function obstacleHitbox(o: Pick<Obstacle, 'kind' | 'x'>, track: Pick<Track, 'floorY'>): Box {
  const spec = OBSTACLES[o.kind];
  const hb = spec.hitbox;
  if (spec.ground) {
    return { x0: o.x + hb.x0, x1: o.x + hb.x1, y0: track.floorY - hb.y1, y1: track.floorY - hb.y0 };
  }
  return { x0: o.x + hb.x0, x1: o.x + hb.x1, y0: 0, y1: track.floorY - OVERHEAD_BOTTOM_MM - hb.y0 };
}

/** Strict overlap: touching edges do not count. */
export function overlaps(a: Box, b: Box): boolean {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}
