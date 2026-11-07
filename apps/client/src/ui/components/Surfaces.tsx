import type { CSSProperties, ReactNode } from 'react';
import type { Team } from '@mobop/sim';

export interface PanelProps {
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
  /** 'cream' (default) or 'you' (lime, used for your own player row). */
  tone?: 'cream' | 'you';
  radius?: number;
}

/** Cream panel: 28 px radius, ink outline, 6 px cream-300 lip. */
export function Panel({ children, className, style, tone = 'cream', radius }: PanelProps) {
  const vars = { ...(radius !== undefined ? { '--pr': `${radius}px` } : {}), ...style } as CSSProperties;
  return (
    <div className={`panel panel--${tone}${className ? ` ${className}` : ''}`} style={vars}>
      {children}
    </div>
  );
}

export type BannerTone = 'sunny' | 'coral' | 'cyan' | 'grape';

const BANNER_VARS: Record<BannerTone, { base: string; light: string; shadow: string }> = {
  sunny: { base: 'var(--sunny-500)', light: 'var(--sunny-300)', shadow: 'var(--sunny-700)' },
  coral: { base: 'var(--coral-500)', light: 'var(--coral-300)', shadow: 'var(--coral-700)' },
  cyan: { base: 'var(--cyan-500)', light: 'var(--cyan-300)', shadow: 'var(--cyan-700)' },
  grape: { base: 'var(--grape-500)', light: 'var(--grape-300)', shadow: 'var(--grape-700)' },
};

export function teamBannerTone(t: Team): BannerTone {
  return t === 0 ? 'coral' : 'cyan';
}

/** SVG paint via CSS (presentation attributes cannot read custom properties). */
export function paint(fill: string, stroke?: string, extra?: CSSProperties): CSSProperties {
  return { fill, ...(stroke ? { stroke } : {}), ...extra };
}

/** Two <text> layers like the approved displayText(): an ink drop copy, then the face with paint-order stroke. */
export function SvgDisplayText({ x, y, size, label, outline, drop, fill = 'var(--cream-50)' }: { x: number; y: number; size: number; label: string; outline: number; drop: number; fill?: string }) {
  const font: CSSProperties = { fontFamily: 'var(--font-display)', fontSize: size, letterSpacing: 0.5, strokeWidth: outline * 2, strokeLinejoin: 'round', stroke: 'var(--ink)' };
  return (
    <>
      {drop > 0 ? (
        <text x={x} y={y + drop} textAnchor="middle" style={{ ...font, fill: 'var(--ink)' }}>
          {label}
        </text>
      ) : null}
      <text x={x} y={y} textAnchor="middle" style={{ ...font, fill, paintOrder: 'stroke' }}>
        {label}
      </text>
    </>
  );
}

export interface BannerProps {
  label: string;
  /** Ribbon body width in px. */
  width: number;
  /** Label size in px. */
  size?: number;
  tone?: BannerTone;
  className?: string;
  style?: CSSProperties;
}

/** Banner SVG margins around the ribbon body (tails reach 32 px out, the top curve 5 px up). */
export const BANNER_PAD = { x: 34, top: 16 } as const;

/**
 * Title ribbon (VICTORY!, SO CLOSE!, POINT CORAL!). Geometry is the approved `banner()` from
 * tools/asset-forge/src/ui.mjs. Position the element by the ribbon body: the SVG is offset by BANNER_PAD.
 */
export function Banner({ label, width: w, size = 40, tone = 'sunny', className, style }: BannerProps) {
  const ramp = BANNER_VARS[tone];
  const h = size * 1.6;
  const x = BANNER_PAD.x;
  const y = BANNER_PAD.top;
  const cx = x + w / 2;
  const vbW = w + BANNER_PAD.x * 2;
  const vbH = h + y + 16;
  const tail = (s: -1 | 1) => {
    const bx = s === -1 ? x + 14 : x + w - 14;
    return `M${bx} ${y + 16}L${bx + s * 46} ${y + 14}L${bx + s * 30} ${y + h / 2 + 12}L${bx + s * 46} ${y + h + 10}L${bx} ${y + h + 12}Z`;
  };
  const line: CSSProperties = { strokeWidth: 4, strokeLinejoin: 'round' };
  return (
    <svg
      className={`banner${className ? ` ${className}` : ''}`}
      style={{ width: vbW, height: vbH, ...style }}
      viewBox={`0 0 ${vbW} ${vbH}`}
      role="img"
      aria-label={label}
    >
      <path d={tail(-1)} style={paint(ramp.shadow, 'var(--ink)', line)} />
      <path d={tail(1)} style={paint(ramp.shadow, 'var(--ink)', line)} />
      <path d={`M${x} ${y + 4}Q${cx} ${y - 14} ${x + w} ${y + 4}L${x + w} ${y + h}Q${cx} ${y + h - 18} ${x} ${y + h}Z`} style={paint(ramp.base, 'var(--ink)', line)} />
      <path d={`M${x + 10} ${y + 12}Q${cx} ${y - 4} ${x + w - 10} ${y + 12}`} style={paint('none', ramp.light, { strokeWidth: 7, strokeLinecap: 'round' })} />
      <SvgDisplayText x={cx} y={y + h / 2 + size * 0.3} size={size} label={label} outline={size * 0.12} drop={size * 0.08} />
    </svg>
  );
}

export interface PositionBadgeProps {
  n: number;
  total: number;
  team: Team;
}

/** Phone position badge ("2 of 4") used while arranging phones. Approved `positionBadge()` geometry. */
export function PositionBadge({ n, total, team }: PositionBadgeProps) {
  const t = team === 0 ? 'coral' : 'cyan';
  const c = 82;
  return (
    <div className="pos-badge" data-testid="position-badge">
      <svg width={164} height={170} viewBox="0 0 164 170" role="img" aria-label={`Phone ${n} of ${total}`}>
        <circle cx={c} cy={c + 8} r={74} style={paint(`var(--${t}-700)`, 'var(--ink)', { strokeWidth: 5 })} />
        <circle cx={c} cy={c} r={74} style={paint(`var(--${t}-500)`, 'var(--ink)', { strokeWidth: 5 })} />
        <ellipse cx={c - 34} cy={c - 40} rx={18} ry={9} transform={`rotate(-35 ${c - 34} ${c - 40})`} style={paint('var(--cream-50)', undefined, { opacity: 0.9 })} />
        <SvgDisplayText x={c} y={c + 36} size={110} label={String(n)} outline={8} drop={6} />
      </svg>
      <span className="pos-badge__of">of {total}</span>
    </div>
  );
}
