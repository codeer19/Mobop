import { DEFAULT_GAP_MM, FLOOR_HEIGHT_MM, NET_HEIGHT_FRACTION, NET_OVERLAP_MM } from './constants.js';
import type { Court, CourtRect, DeviceSlot } from './types.js';

/**
 * CONTRACT (implementation: game-engineer).
 * Lays phones out left-to-right: rect_i.x = sum over j < i of (w_j + gap); y = 0; h = court height.
 * - Throws if slots is empty, if any team-1 slot comes before a team-0 slot, or if a team has no phone.
 * - Court height = min(heightMm). floorY = height - FLOOR_HEIGHT_MM.
 * - netX = middle of the gap between the last team-0 rect and the first team-1 rect.
 * - netHalfWidth = gap / 2 + NET_OVERLAP_MM; netTopY = floorY - NET_HEIGHT_FRACTION * height.
 */
export function buildCourt(slots: readonly DeviceSlot[], opts: { gapMm?: number } = {}): Court {
  if (slots.length === 0) throw new Error('buildCourt: no device slots');
  const gap = opts.gapMm ?? DEFAULT_GAP_MM;
  if (!Number.isFinite(gap) || gap < 0) throw new Error(`buildCourt: invalid gapMm ${gap}`);

  let seenCyan = false;
  const ids = new Set<string>();
  for (const slot of slots) {
    if (!(Number.isFinite(slot.widthMm) && slot.widthMm > 0 && Number.isFinite(slot.heightMm) && slot.heightMm > 0)) {
      throw new Error(`buildCourt: invalid size for ${slot.playerId}`);
    }
    if (ids.has(slot.playerId)) throw new Error(`buildCourt: duplicate playerId ${slot.playerId}`);
    ids.add(slot.playerId);
    if (slot.team === 1) seenCyan = true;
    else if (seenCyan) throw new Error('buildCourt: a team-1 slot comes before a team-0 slot');
  }

  const lastCoral = findLastIndex(slots, (s) => s.team === 0);
  if (lastCoral < 0) throw new Error('buildCourt: team 0 has no phone');
  if (lastCoral === slots.length - 1) throw new Error('buildCourt: team 1 has no phone');

  const height = Math.min(...slots.map((s) => s.heightMm));
  const floorY = height - FLOOR_HEIGHT_MM;
  if (floorY <= 0) throw new Error('buildCourt: phones are too short for the floor');

  const rects: CourtRect[] = [];
  let x = 0;
  for (const slot of slots) {
    rects.push({ playerId: slot.playerId, team: slot.team, x, y: 0, w: slot.widthMm, h: height });
    x += slot.widthMm + gap;
  }
  const last = rects[rects.length - 1]!;
  const coral = rects[lastCoral]!;
  const cyan = rects[lastCoral + 1]!;

  return {
    rects,
    width: last.x + last.w,
    height,
    floorY,
    netX: (coral.x + coral.w + cyan.x) / 2,
    netHalfWidth: gap / 2 + NET_OVERLAP_MM,
    netTopY: floorY - NET_HEIGHT_FRACTION * height,
    gapMm: gap,
  };
}

function findLastIndex<T>(arr: readonly T[], pred: (v: T) => boolean): number {
  for (let i = arr.length - 1; i >= 0; i--) if (pred(arr[i]!)) return i;
  return -1;
}
