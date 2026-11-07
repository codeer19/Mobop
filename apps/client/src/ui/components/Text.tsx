import type { CSSProperties } from 'react';
import { ASSETS, type UiIconId } from '../../assets/manifest.js';

/** A colour token name as published by theme.ts, e.g. 'cream-50', 'grape-500', 'ink'. */
export type ColorVar = string;

const cssVar = (c: ColorVar): string => (c.startsWith('var(') || c.startsWith('color-mix(') ? c : `var(--${c})`);

export interface DisplayTextProps {
  children: string;
  /** px at 1x. */
  size: number;
  fill?: ColorVar;
  stroke?: ColorVar;
  /** Visible outline width in px (default size * 0.16, as in the approved art). 0 = none. */
  outline?: number;
  /** Hard ink drop below the text in px (default size * 0.08). 0 = none. */
  drop?: number;
  className?: string;
  style?: CSSProperties;
}

/** Lilita One display text with ink outline and hard ink drop (visual-design.md: display text always outlined). */
export function DisplayText({ children, size, fill = 'cream-50', stroke = 'ink', outline, drop, className, style }: DisplayTextProps) {
  const o = outline ?? size * 0.16;
  const d = drop ?? size * 0.08;
  const vars = {
    '--dt-size': `${size}px`,
    '--dt-outline': `${o * 2}px`,
    '--dt-drop': `${d}px`,
    '--dt-fill': cssVar(fill),
    '--dt-stroke': cssVar(stroke),
    ...style,
  } as CSSProperties;
  return (
    <span className={`dt${className ? ` ${className}` : ''}`} data-text={children} data-drop={d > 0 ? '' : undefined} style={vars}>
      {children}
    </span>
  );
}

export interface IconProps {
  name: UiIconId;
  size?: number;
  color?: ColorVar;
  className?: string;
}

/** Approved line icon (ASSETS.ui.icons) tinted with a token colour via CSS mask. */
export function Icon({ name, size = 24, color = 'ink', className }: IconProps) {
  const url = ASSETS.ui.icons[name];
  const style = {
    width: size,
    height: size,
    backgroundColor: cssVar(color),
    WebkitMaskImage: `url("${url}")`,
    maskImage: `url("${url}")`,
  } as CSSProperties;
  return <span aria-hidden className={`icon${className ? ` ${className}` : ''}`} style={style} />;
}
