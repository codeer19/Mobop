import type { Court, DeviceSlot } from './types.js';

/**
 * CONTRACT (implementation: game-engineer).
 * Lays phones out left-to-right: rect_i.x = sum over j < i of (w_j + gap); y = 0; h = court height.
 * - Throws if slots is empty, if any team-1 slot comes before a team-0 slot, or if a team has no phone.
 * - Court height = min(heightMm). floorY = height - FLOOR_HEIGHT_MM.
 * - netX = middle of the gap between the last team-0 rect and the first team-1 rect.
 * - netHalfWidth = gap / 2 + NET_OVERLAP_MM; netTopY = floorY - NET_HEIGHT_FRACTION * height.
 */
export function buildCourt(slots: readonly DeviceSlot[], opts: { gapMm?: number } = {}): Court {
  void slots;
  void opts;
  throw new Error('buildCourt: not implemented');
}
