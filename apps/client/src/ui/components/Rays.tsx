import { SCREEN } from '../tokens.js';
import { paint } from './Surfaces.js';

const W = SCREEN.width;
const H = SCREEN.height;

/** Flat sunburst rays (same geometry as asset-forge `rays()`), as one SVG path. */
export function raysPath(cx: number, cy: number, r: number, n: number): string {
  let d = '';
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = a0 + Math.PI / n;
    d += `M${cx} ${cy}L${(cx + Math.cos(a0) * r).toFixed(1)} ${(cy + Math.sin(a0) * r).toFixed(1)}L${(cx + Math.cos(a1) * r).toFixed(1)} ${(cy + Math.sin(a1) * r).toFixed(1)}Z`;
  }
  return d;
}

export interface RaysBackdropProps {
  /** Base colour var, ray colour var. */
  base: string;
  ray: string;
  cy: number;
  n: number;
  rayOpacity: number;
  /** Soft disc behind the centre of the rays. */
  disc: { r: number; color: string; opacity: number };
}

/** Full-bleed rays backdrop for a 390 x 844 design (the arcade home and Ghost Chase game over mocks). */
export function RaysBackdrop({ base, ray, cy, n, rayOpacity, disc }: RaysBackdropProps) {
  return (
    <svg className="results-backdrop" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden>
      <rect width={W} height={H} style={paint(base)} />
      <path d={raysPath(W / 2, cy, 1000, n)} style={paint(ray, undefined, { opacity: rayOpacity })} />
      <circle cx={W / 2} cy={cy} r={disc.r} style={paint(disc.color, undefined, { opacity: disc.opacity })} />
    </svg>
  );
}
