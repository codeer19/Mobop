/** Small placement rules shared by the generator, the speed table and step(). */
import { DROP_BEHIND_LOOP_FRAC, DROP_BEHIND_MM, EDGE_MARGIN_MM, ENTRY_SAFE_MAX_FRAC, ENTRY_SAFE_S, GHOST_BACK_CLEAR_MM } from './constants.js';
import { obstacleHitbox } from './hitbox.js';
import type { Obstacle, Track } from './types.js';

/** Width of the no-obstacle zone after a phone's left (entry) edge at this speed. */
export function entryZoneMm(speed: number, phoneWidth: number): number {
  return Math.max(EDGE_MARGIN_MM, Math.min(speed * ENTRY_SAFE_S, ENTRY_SAFE_MAX_FRAC * phoneWidth));
}

/**
 * Passed obstacles stay visible this far behind the ghost (hitbox right edge), then they are dropped.
 * Shorter on short loops, so the spot frees up early for the next loop's obstacle.
 */
export function dropBehindMm(track: Track): number {
  return Math.min(DROP_BEHIND_MM, Math.max(GHOST_BACK_CLEAR_MM, DROP_BEHIND_LOOP_FRAC * track.length));
}

/**
 * step() commits an obstacle once its hitbox, drawn one loop earlier (x - length), lies fully behind every
 * live obstacle and dropBehindMm behind the ghost. This is a ghost x at which that has surely happened
 * (live blockers all end at or before prevX1 and are dropped dropBehindMm later).
 */
export function commitBoundX(track: Track, prevX1: number, o: Pick<Obstacle, 'kind' | 'x'>): number {
  const dB = dropBehindMm(track);
  const own = obstacleHitbox(o, track).x1 - track.length + dB + 1.01;
  return Math.max(own, prevX1 + dB + 0.01);
}
