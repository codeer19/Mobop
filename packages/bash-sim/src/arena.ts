import {
  DEFAULT_GAP_MM,
  LINE_CORNER_RADIUS_MM,
  LINE_INSET_BOTTOM_MM,
  LINE_INSET_SIDE_MM,
  LINE_INSET_TOP_MM,
  MAX_PHONES,
  MIN_LINE_SIZE_MM,
  MIN_PHONES,
  OVERTIME_MIN_SCALE,
  OVERTIME_SHRINK_PER_S,
  TICK_HZ,
} from './constants.js';
import type { Arena, ArenaSlot, RoundRect } from './types.js';

function positive(n: number): boolean {
  return Number.isFinite(n) && n > 0;
}

/** A rounded rect with the radius clamped so it fits (r <= half of each side). */
export function roundRect(x0: number, y0: number, x1: number, y1: number, r: number): RoundRect {
  return { x0, y0, x1, y1, r: Math.max(0, Math.min(r, (x1 - x0) / 2, (y1 - y0) / 2)) };
}

/**
 * CONTRACT. Lay the phones out left to right: x_i = sum of (w_j + gap) for j < i, y 0, h = shortest phone.
 * width = last phone's right edge. line = the knockout line, inset from the outer edges as in the art
 * (9 mm left/right/bottom, 25 mm top, corner radius 21 mm). 1 slot is allowed (solo practice).
 */
export function buildArena(slots: readonly ArenaSlot[], opts: { gapMm?: number } = {}): Arena {
  if (slots.length < MIN_PHONES || slots.length > MAX_PHONES) {
    throw new Error(`buildArena: need ${MIN_PHONES}..${MAX_PHONES} phones, got ${slots.length}`);
  }
  const gapMm = opts.gapMm ?? DEFAULT_GAP_MM;
  if (!Number.isFinite(gapMm) || gapMm < 0) throw new Error(`buildArena: invalid gap ${gapMm}`);
  let height = Infinity;
  for (const s of slots) {
    if (!positive(s.widthMm) || !positive(s.heightMm)) {
      throw new Error(`buildArena: invalid phone size ${s.widthMm} x ${s.heightMm}`);
    }
    height = Math.min(height, s.heightMm);
  }
  let x = 0;
  const rects = slots.map((s, i) => {
    if (i > 0) x += gapMm;
    const r = { playerId: s.playerId, x, y: 0, w: s.widthMm, h: height };
    x += s.widthMm;
    return r;
  });
  const width = x;
  const line = roundRect(
    LINE_INSET_SIDE_MM,
    LINE_INSET_TOP_MM,
    width - LINE_INSET_SIDE_MM,
    height - LINE_INSET_BOTTOM_MM,
    LINE_CORNER_RADIUS_MM,
  );
  if (line.x1 - line.x0 < MIN_LINE_SIZE_MM || line.y1 - line.y0 < MIN_LINE_SIZE_MM) {
    throw new Error(`buildArena: arena too small (${width} x ${height} mm)`);
  }
  return { rects, width, height, gapMm, line };
}

/** Nearest point of the line's inner (straight-edged) core, i.e. the rect shrunk by r. */
function core(line: RoundRect, x: number, y: number): { cx: number; cy: number } {
  const cx = Math.min(Math.max(x, line.x0 + line.r), line.x1 - line.r);
  const cy = Math.min(Math.max(y, line.y0 + line.r), line.y1 - line.r);
  return { cx, cy };
}

/** CONTRACT. True if (x, y) is inside or on the knockout line (rounded corners included). */
export function insideLine(line: RoundRect, x: number, y: number): boolean {
  if (x < line.x0 || x > line.x1 || y < line.y0 || y > line.y1) return false;
  const { cx, cy } = core(line, x, y);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= line.r * line.r;
}

/**
 * Outward normal of the line at the boundary point nearest to (x, y), and that boundary point.
 * Works for points inside and outside. Used for falling direction and the protected-car wall.
 */
export function lineNormal(line: RoundRect, x: number, y: number): { nx: number; ny: number; bx: number; by: number } {
  const { cx, cy } = core(line, x, y);
  const dx = x - cx;
  const dy = y - cy;
  const d = Math.hypot(dx, dy);
  if (d > 1e-9) {
    const nx = dx / d;
    const ny = dy / d;
    return { nx, ny, bx: cx + nx * line.r, by: cy + ny * line.r };
  }
  // Inside the core rect: nearest straight edge.
  const left = x - line.x0;
  const right = line.x1 - x;
  const top = y - line.y0;
  const bottom = line.y1 - y;
  const m = Math.min(left, right, top, bottom);
  if (m === left) return { nx: -1, ny: 0, bx: line.x0, by: y };
  if (m === right) return { nx: 1, ny: 0, bx: line.x1, by: y };
  if (m === top) return { nx: 0, ny: -1, bx: x, by: line.y0 };
  return { nx: 0, ny: 1, bx: x, by: line.y1 };
}

/** The line inset by m on every side (radius reduced by m). */
export function insetLine(line: RoundRect, m: number): RoundRect {
  const cx = (line.x0 + line.x1) / 2;
  const cy = (line.y0 + line.y1) / 2;
  const hw = Math.max(0, (line.x1 - line.x0) / 2 - m);
  const hh = Math.max(0, (line.y1 - line.y0) / 2 - m);
  return roundRect(cx - hw, cy - hh, cx + hw, cy + hh, Math.max(0, line.r - m));
}

/** Overtime scale of the line after `ticks` of overtime: 1 shrinking steadily to OVERTIME_MIN_SCALE. */
export function overtimeScale(ticks: number): number {
  return Math.max(OVERTIME_MIN_SCALE, 1 - (OVERTIME_SHRINK_PER_S * ticks) / TICK_HZ);
}

/** The start line scaled about its centre (corner radius kept, clamped to fit). */
export function scaledLine(start: RoundRect, scale: number): RoundRect {
  const cx = (start.x0 + start.x1) / 2;
  const cy = (start.y0 + start.y1) / 2;
  const hw = ((start.x1 - start.x0) / 2) * scale;
  const hh = ((start.y1 - start.y0) / 2) * scale;
  return roundRect(cx - hw, cy - hh, cx + hw, cy + hh, start.r);
}
