import { SAFE_AREA, SCREEN } from './tokens.js';

export interface StageLayout {
  scale: number;
  /** Extra offset when the real safe areas exceed the 47 / 34 px already designed into the frame. */
  extraTop: number;
  extraBottom: number;
}

/** Uniform scale that fits the 390 x 844 design frame into the viewport (holds down to 360 x 800). */
export function stageLayout(vw: number, vh: number, safeTop: number, safeBottom: number): StageLayout {
  const extraTop = Math.max(0, safeTop - SAFE_AREA.top);
  const extraBottom = Math.max(0, safeBottom - SAFE_AREA.bottom);
  const scale = Math.min(vw / SCREEN.width, (vh - extraTop - extraBottom) / SCREEN.height);
  return { scale: Math.max(0.5, scale), extraTop, extraBottom };
}
