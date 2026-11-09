/**
 * Ghost Chase frame -> what this phone draws. Pure (no Phaser), so it is unit tested.
 * World mm, +y down, unwrapped track x (decision 0008); a phone shows its rect of ONE loop.
 */
import { COUNTDOWN_TICKS, TICK_HZ, controlSlotAt, wrapX, type Ghost, type Track, type TrackRect } from '@mobop/chase-sim';
import { GHOST_CHASE_PX_PER_MM_1X } from '../assets/ghost-chase/manifest.js';
import type { ChaseFrame } from '../net/contract.js';

/** World mm per file px of the @2x Ghost Chase art (1x = 5.57143 px/mm). */
export const CHASE_MM_PER_PX2X = 1 / (GHOST_CHASE_PX_PER_MM_1X * 2);
/** World mm per 1x design px. */
export const CHASE_MM_PER_PX1X = 1 / GHOST_CHASE_PX_PER_MM_1X;

/** Ghost art reaches this far from its anchor (tail -5.9 mm, nose ~+5 mm): draw it when within this of the rect. */
export const GHOST_DRAW_MARGIN_MM = 7;
/** Widest obstacle art (beam / garland 144 px at 1x = 25.8 mm, bat wings): half width plus slack. */
export const OBSTACLE_DRAW_MARGIN_MM = 16;

/**
 * Where an unwrapped track x is drawn on `rect`, or null when it is not visible there. Candidates are
 * the wrapped x and one loop to either side, so near the loop seam the same object is drawn both at the
 * right edge of the last phone and at the left edge of the first phone.
 */
export function drawXOnRect(track: Pick<Track, 'length'>, rect: Pick<TrackRect, 'x' | 'w'>, x: number, margin: number): number | null {
  const l = track.length;
  const w = ((x % l) + l) % l;
  if (w + margin > rect.x && w - margin < rect.x + rect.w) return w;
  const a = w - l;
  if (a + margin > rect.x && a - margin < rect.x + rect.w) return a;
  const b = w + l;
  if (b + margin > rect.x && b - margin < rect.x + rect.w) return b;
  return null;
}

/** The phone after `slot` along the run (the last phone's next is phone 1); null with one phone. */
export function nextSlotOf(slot: number, phones: number): number | null {
  return phones > 1 ? (slot + 1) % phones : null;
}

export interface PhoneRole {
  /** This phone controls the ghost (lantern badge, glow). */
  active: boolean;
  /** This phone takes over next (next-up pill and edge). */
  nextUp: boolean;
}

/** Active / next-up for this phone. During countdown and after a crash the roles still show. */
export function phoneRole(frame: Pick<ChaseFrame, 'activeSlot'> | null, slot: number | null, phones: number): PhoneRole {
  if (!frame || slot === null) return { active: false, nextUp: false };
  const next = nextSlotOf(frame.activeSlot, phones);
  return { active: frame.activeSlot === slot, nextUp: next !== null && next === slot && next !== frame.activeSlot };
}

/** Lead (s) used to guess the server's control slot from the interpolated frame (~100 ms behind). */
export const CONTROL_LEAD_S = 0.1;

/**
 * Whether a tap / swipe on this phone will probably count on the server: it is the active phone, the
 * grace phone, or the ghost has (on the server, ~100 ms ahead) already reached this phone. Used only
 * for local prediction and the "not your turn" ripple; inputs are always sent (the server decides).
 */
export function mayAct(frame: Pick<ChaseFrame, 'activeSlot' | 'graceSlot' | 'ghost' | 'speed' | 'phase'>, track: Track, slot: number | null): boolean {
  if (slot === null || frame.phase !== 'run') return false;
  if (frame.activeSlot === slot || frame.graceSlot === slot) return true;
  return controlSlotAt(track, frame.ghost.x + frame.speed * CONTROL_LEAD_S) === slot;
}

export type EdgeMarker = 'exit' | 'enter' | 'loopExit' | 'loopEntry';

/** Seam markers: run-out arrows on the right edge, run-in on the left; the loop portals at the two ends of the row. */
export function markersFor(slot: number, phones: number): { left: EdgeMarker; right: EdgeMarker } {
  return { left: slot === 0 ? 'loopEntry' : 'enter', right: slot === phones - 1 ? 'loopExit' : 'exit' };
}

export type GhostAnim = 'run' | 'jump' | 'fall' | 'land' | 'slide' | 'hit' | 'death' | 'celebrate';

/** The ghost's base animation from its (drawn) state; land/celebrate/death are timed on top by the actor. */
export function ghostBaseAnim(g: Pick<Ghost, 'state' | 'onGround' | 'vy'>): GhostAnim {
  if (g.state === 'crash') return 'hit';
  if (g.state === 'slide') return 'slide';
  if (!g.onGround) return g.vy < 0 ? 'jump' : 'fall';
  return 'run';
}

export type CountdownShown = 3 | 2 | 1 | 'go' | null;

/** GO stays up this long after the run starts. */
export const GO_SHOWN_TICKS = 40;

export function countdownShown(frame: Pick<ChaseFrame, 'phase' | 'phaseTicks' | 'paused'> | null): CountdownShown {
  if (!frame || frame.paused) return null;
  if (frame.phase === 'countdown') {
    const left = Math.ceil((COUNTDOWN_TICKS - frame.phaseTicks) / TICK_HZ);
    return left >= 3 ? 3 : left === 2 ? 2 : 1;
  }
  if (frame.phase === 'run' && frame.phaseTicks < GO_SHOWN_TICKS) return 'go';
  return null;
}

/** Number of 7 mm hang-line tiles from the sprite top (world y) up past the top of the view. */
export function hangTileCount(spriteTopY: number, viewTopY: number, tileMm: number): number {
  return Math.max(0, Math.ceil((spriteTopY - viewTopY) / tileMm));
}

/**
 * First tile index and x of a world-anchored repeating layer scrolled left by `offsetMm` (parallax):
 * tile k covers [k * tileW - offset, (k + 1) * tileW - offset). Same on every phone, so seams line up.
 */
export function firstTile(rectX: number, tileW: number, offsetMm: number): { index: number; x: number } {
  const index = Math.floor((rectX + offsetMm) / tileW);
  return { index, x: index * tileW - offsetMm };
}

/** Tiles needed to cover a rect of width w with tiles of width tileW at any offset. */
export function tilesToCover(w: number, tileW: number): number {
  return Math.ceil(w / tileW) + 1;
}

/** Wrapped ghost x (diagnostics). */
export function wrappedGhostX(track: Track, x: number): number {
  return wrapX(track, x);
}
