import { useMemo, type CSSProperties } from 'react';
import QRCode from 'qrcode';
import { ASSETS } from '../../assets/manifest.js';
import { paint } from './Surfaces.js';

export interface CodeTilesProps {
  /** Up to 4 letters; missing letters render as empty tiles. */
  code: string;
  length?: number;
  /** Tile size in px. */
  width?: number;
  height?: number;
  gap?: number;
  /** Index of the focused (caret) tile, or -1. */
  focusIndex?: number;
  onTileClick?: () => void;
}

/** Room-code tiles: filled / empty / focus states (16 px radius, 5 px lip). */
export function CodeTiles({ code, length = 4, width = 56, height = 66, gap = 10, focusIndex = -1, onTileClick }: CodeTilesProps) {
  const letters = Array.from({ length }, (_, i) => code[i] ?? '');
  const style = { '--tw': `${width}px`, '--th': `${height}px`, gap } as CSSProperties;
  return (
    <div className="code-tiles" style={style} onClick={onTileClick} data-testid="code-tiles">
      {letters.map((ch, i) => {
        const state = ch ? 'filled' : i === focusIndex ? 'focus' : 'empty';
        return (
          <span key={i} className={`code-tile code-tile--${state}`}>
            {ch ? <span className="code-tile__ch">{ch}</span> : state === 'focus' ? <span className="code-tile__caret" /> : <span className="code-tile__dash" />}
          </span>
        );
      })}
    </div>
  );
}

/** QR module matrix for `text` (error correction H, so the Bloop badge in the middle stays readable). */
export function qrModules(text: string): boolean[][] {
  const q = QRCode.create(text, { errorCorrectionLevel: 'H' });
  const n = q.modules.size;
  const d = q.modules.data;
  return Array.from({ length: n }, (_, j) => Array.from({ length: n }, (_, i) => Boolean(d[j * n + i])));
}

export interface QrCardProps {
  text: string;
  size?: number;
}

/** QR card: cream card with lip, real QR in ink, Bloop avatar badge in the centre. Approved `qrCard()` geometry. */
export function QrCard({ text, size = 126 }: QrCardProps) {
  const path = useMemo(() => {
    const m = qrModules(text);
    const n = m.length;
    const q = (size - 24) / n;
    let d = '';
    m.forEach((row, j) =>
      row.forEach((on, i) => {
        if (on) d += `M${(12 + i * q).toFixed(2)} ${(12 + j * q).toFixed(2)}h${(q + 0.3).toFixed(2)}v${(q + 0.3).toFixed(2)}h${(-q - 0.3).toFixed(2)}Z`;
      }),
    );
    return d;
  }, [text, size]);
  const c = size / 2;
  return (
    <svg className="qr-card" width={size} height={size + 8} viewBox={`-2 -2 ${size + 4} ${size + 10}`} role="img" aria-label={`QR code for ${text}`} data-testid="qr-card">
      <rect x={0} y={5} width={size} height={size} rx={20} style={paint('var(--cream-300)', 'var(--ink)', { strokeWidth: 3 })} />
      <rect x={0} y={0} width={size} height={size} rx={20} style={paint('var(--cream-50)', 'var(--ink)', { strokeWidth: 3 })} />
      <path d={path} style={paint('var(--ink)')} />
      <rect x={c - 20} y={c - 20} width={40} height={40} rx={12} style={paint('var(--cream-50)', 'var(--ink)', { strokeWidth: 2.5 })} />
      <image href={ASSETS.characters.avatars.bloop.url} x={c - 18} y={c - 18} width={36} height={36} />
    </svg>
  );
}
