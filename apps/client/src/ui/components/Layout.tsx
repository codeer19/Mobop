import type { CSSProperties, ReactNode } from 'react';
import { SCREEN } from '../tokens.js';
import { DisplayText } from './Text.js';

/** Baseline position inside a line box of line-height 1 (Nunito and Lilita One both sit near 0.82 em). */
export const BASELINE_EM = 0.82;

type Anchor = 'start' | 'middle' | 'end';

function anchorStyle(x: number, anchor: Anchor): CSSProperties {
  if (anchor === 'middle') return { left: x, transform: 'translateX(-50%)' };
  if (anchor === 'end') return { right: SCREEN.width - x };
  return { left: x };
}

export interface UiTextProps {
  children: ReactNode;
  /** Design-frame coordinates (px at 1x); y is the text baseline, as in the approved SVG screens. */
  x: number;
  y: number;
  size?: number;
  weight?: 800 | 900;
  color?: string;
  anchor?: Anchor;
  ls?: number;
  opacity?: number;
  className?: string;
  testId?: string;
}

/** Nunito text placed by baseline in the 390 x 844 frame. */
export function UiText({ children, x, y, size = 17, weight = 800, color = 'ink', anchor = 'start', ls = 0, opacity, className, testId }: UiTextProps) {
  const style: CSSProperties = {
    position: 'absolute',
    top: y - BASELINE_EM * size,
    ...anchorStyle(x, anchor),
    fontFamily: 'var(--font-ui)',
    fontWeight: weight,
    fontSize: size,
    lineHeight: 1,
    letterSpacing: ls,
    color: `var(--${color})`,
    whiteSpace: 'nowrap',
    ...(opacity !== undefined ? { opacity } : {}),
  };
  return (
    <span className={className} style={style} data-testid={testId}>
      {children}
    </span>
  );
}

export interface TitleProps {
  children: string;
  x: number;
  y: number;
  size: number;
  anchor?: Anchor;
  fill?: string;
  outline?: number;
  drop?: number;
}

/** Display text placed by baseline in the frame. */
export function Title({ children, x, y, size, anchor = 'middle', fill, outline, drop }: TitleProps) {
  const style: CSSProperties = { position: 'absolute', top: y - BASELINE_EM * size, ...anchorStyle(x, anchor), lineHeight: 1 };
  return (
    <span style={style}>
      <DisplayText size={size} {...(fill ? { fill } : {})} {...(outline !== undefined ? { outline } : {})} {...(drop !== undefined ? { drop } : {})}>
        {children}
      </DisplayText>
    </span>
  );
}

/** Absolutely positioned box in the frame. */
export function Box({ x, y, w, h, children, style, className, testId }: { x: number; y: number; w?: number; h?: number; children?: ReactNode; style?: CSSProperties; className?: string; testId?: string }) {
  return (
    <div className={className} data-testid={testId} style={{ position: 'absolute', left: x, top: y, ...(w !== undefined ? { width: w } : {}), ...(h !== undefined ? { height: h } : {}), ...style }}>
      {children}
    </div>
  );
}
