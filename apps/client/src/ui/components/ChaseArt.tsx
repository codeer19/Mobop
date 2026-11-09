import type { CSSProperties } from 'react';
import { GHOST_CHASE_META, ghostChaseAssets } from '../../assets/ghost-chase/manifest.js';

/** One cell of the approved ghost atlas as a CSS sprite (cell px at 1x = 128; anchor at the feet). */
export function GhostFrame({ frame = 0, size, style, className }: { frame?: number; size: number; style?: CSSProperties; className?: string }) {
  const cols = GHOST_CHASE_META.ghost.atlas.columns;
  const rows = GHOST_CHASE_META.ghost.atlas.rows;
  const col = frame % cols;
  const row = Math.floor(frame / cols);
  return (
    <span
      className={`ghost-frame${className ? ` ${className}` : ''}`}
      aria-hidden
      style={{
        width: size,
        height: size,
        backgroundImage: `url("${ghostChaseAssets.ghostAtlas.url}")`,
        backgroundSize: `${cols * 100}% ${rows * 100}%`,
        backgroundPosition: `${(col / (cols - 1)) * 100}% ${(row / (rows - 1)) * 100}%`,
        ...style,
      }}
    />
  );
}
