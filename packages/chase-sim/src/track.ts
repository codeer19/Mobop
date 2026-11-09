import { DEFAULT_GAP_MM, FLOOR_HEIGHT_MM, MAX_PHONES, START_BACK_MM } from './constants.js';
import type { Track, TrackSlot } from './types.js';

function positive(n: number): boolean {
  return Number.isFinite(n) && n > 0;
}

/**
 * CONTRACT. Lay the phones out left to right: x_i = sum of (w_j + gap) for j < i, y 0, h = shortest phone.
 * length = sum of widths + n * gap (the last gap leads back to phone 1). 1 slot is allowed (solo practice).
 */
export function buildTrack(slots: readonly TrackSlot[], opts: { gapMm?: number } = {}): Track {
  if (slots.length < 1 || slots.length > MAX_PHONES) {
    throw new Error(`buildTrack: need 1..${MAX_PHONES} phones, got ${slots.length}`);
  }
  const gapMm = opts.gapMm ?? DEFAULT_GAP_MM;
  if (!Number.isFinite(gapMm) || gapMm < 0) throw new Error(`buildTrack: invalid gap ${gapMm}`);
  let height = Infinity;
  for (const s of slots) {
    if (!positive(s.widthMm) || !positive(s.heightMm)) {
      throw new Error(`buildTrack: invalid phone size ${s.widthMm} x ${s.heightMm}`);
    }
    height = Math.min(height, s.heightMm);
  }
  if (height <= FLOOR_HEIGHT_MM) throw new Error(`buildTrack: phone too short (${height} mm)`);
  let x = 0;
  const rects = slots.map((s) => {
    const r = { playerId: s.playerId, x, y: 0, w: s.widthMm, h: height };
    x += s.widthMm + gapMm;
    return r;
  });
  return { rects, length: x, height, floorY: height - FLOOR_HEIGHT_MM, gapMm };
}

/** CONTRACT. Unwrapped track x -> position within one loop, in [0, length). */
export function wrapX(track: Track, x: number): number {
  const l = track.length;
  const w = ((x % l) + l) % l;
  return w >= l ? 0 : w;
}

/** CONTRACT. Index of the rect containing wrappedX; in a gap, the NEXT rect (wrapping to 0 after the last). */
export function slotAt(track: Track, wrappedX: number): number {
  const rects = track.rects;
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i]!;
    if (wrappedX < r.x + r.w) return i;
  }
  return 0;
}

/**
 * The phone that controls the ghost when its anchor is at unwrapped x: control changes at the MIDDLE of
 * each gap (while the ghost is "under the bezel"). With gap 0 it equals the rect under the ghost.
 */
export function controlSlotAt(track: Track, x: number): number {
  const shifted = wrapX(track, x + track.gapMm / 2);
  const rects = track.rects;
  let slot = 0;
  for (let i = 0; i < rects.length; i++) {
    if (rects[i]!.x <= shifted) slot = i;
  }
  return slot;
}

/** Where the ghost starts a run: a little left of the centre of phone 1. Pure function of the track. */
export function runStartX(track: Track): number {
  const r = track.rects[0]!;
  return r.x + Math.max(0, r.w / 2 - START_BACK_MM);
}
