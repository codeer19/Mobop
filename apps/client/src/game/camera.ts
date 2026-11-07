/**
 * Per-phone camera: maps world millimetres to this phone's canvas pixels.
 * Uniform scale = canvas width / rect width. The floor edge of the court rect sits at the bottom
 * of the canvas; any extra canvas height (taller phone than the court) is sky at the TOP.
 */
export interface RectLike {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Camera {
  /** Canvas pixels per world mm. */
  scale: number;
  /** World mm at the canvas top-left corner. */
  viewX: number;
  viewY: number;
  /** Visible world size in mm. */
  viewW: number;
  viewH: number;
}

export function makeCamera(rect: RectLike, screenW: number, screenH: number): Camera {
  const w = Math.max(1, screenW);
  const h = Math.max(1, screenH);
  const scale = w / rect.w;
  const viewH = h / scale;
  return { scale, viewX: rect.x, viewY: rect.y + rect.h - viewH, viewW: rect.w, viewH };
}

export function worldToScreen(cam: Camera, x: number, y: number): { x: number; y: number } {
  return { x: (x - cam.viewX) * cam.scale, y: (y - cam.viewY) * cam.scale };
}

export function screenToWorld(cam: Camera, x: number, y: number): { x: number; y: number } {
  return { x: cam.viewX + x / cam.scale, y: cam.viewY + y / cam.scale };
}
