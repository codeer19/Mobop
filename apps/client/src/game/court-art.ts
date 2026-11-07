import type { CourtRect } from '@mobop/sim';

/**
 * Which of the four approved court backgrounds (0..3 = court-phone-1..4-of-4) a phone shows.
 * Art 1-2 are coral (art 2 sits next to the net), art 3-4 are cyan (art 3 next to the net).
 * The coral phone next to the net gets art 2 and the ones further out get art 1; mirrored for cyan.
 *   4 phones 2v2 -> 1,2,3,4   2 phones -> 2,3   3 phones coral-coral-cyan -> 1,2,3, coral-cyan-cyan -> 2,3,4
 */
export function courtArtIndex(rects: readonly Pick<CourtRect, 'team'>[], index: number): number {
  const rect = rects[index];
  if (!rect) return 0;
  const lastCoral = lastCoralIndex(rects);
  if (rect.team === 0) return index === lastCoral ? 1 : 0;
  return index === lastCoral + 1 ? 2 : 3;
}

/** Which inner edge of this phone carries a net half, if any. */
export function netEdge(rects: readonly Pick<CourtRect, 'team'>[], index: number): 'left' | 'right' | null {
  const lastCoral = lastCoralIndex(rects);
  if (index === lastCoral) return 'right';
  if (index === lastCoral + 1) return 'left';
  return null;
}

function lastCoralIndex(rects: readonly Pick<CourtRect, 'team'>[]): number {
  let last = -1;
  rects.forEach((r, i) => {
    if (r.team === 0) last = i;
  });
  return last;
}

/**
 * Placement of a full-phone art image (390 x 844 at 1x, floor line 100 px above the bottom) in world mm.
 * The art is scaled to the rect width and its floor line is put on the court floor.
 */
export const ART_1X = { w: 390, h: 844, floorFromTop: 744 } as const;

export function artPlacement(rect: Pick<CourtRect, 'x' | 'w'>, floorY: number): { x: number; y: number; w: number; h: number } {
  const k = rect.w / ART_1X.w;
  return { x: rect.x, y: floorY - ART_1X.floorFromTop * k, w: rect.w, h: ART_1X.h * k };
}
