import type { CSSProperties, ReactNode } from 'react';
import type { UiIconId } from '../../assets/manifest.js';
import { BUTTON_HEIGHT } from '../tokens.js';
import { DisplayText, Icon } from './Text.js';

export type ButtonKind = 'primary' | 'secondary' | 'brand';

export interface ButtonProps {
  children: string;
  kind?: ButtonKind;
  icon?: UiIconId;
  /** Face height in px (the 6 px lip is added below). */
  height?: number;
  /** Label size in px (default min(28, height * 0.42), as in the approved art). */
  fontSize?: number;
  disabled?: boolean;
  onClick?: () => void;
  className?: string;
  style?: CSSProperties;
  testId?: string;
}

/** Chunky tactile button: ink outline, hard lip in the shadow tone, top-half highlight and gloss pill. */
export function Button({ children, kind = 'primary', icon, height = BUTTON_HEIGHT, fontSize, disabled, onClick, className, style, testId }: ButtonProps) {
  const fs = fontSize ?? Math.min(28, height * 0.42);
  const secondary = kind === 'secondary';
  const vars = { '--h': `${height}px`, ...style } as CSSProperties;
  return (
    <button
      type="button"
      className={`btn btn--${kind}${className ? ` ${className}` : ''}`}
      style={vars}
      disabled={disabled}
      onClick={onClick}
      data-testid={testId}
    >
      <span className="btn__shadow" />
      <span className="btn__lip" />
      <span className="btn__face">
        <span className="btn__light" />
        <span className="btn__gloss" />
        <span className="btn__label">
          {icon ? <Icon name={icon} size={fs * 0.95} color={secondary ? 'grape-500' : 'ink'} /> : null}
          {secondary ? (
            <DisplayText size={fs} fill="grape-500" outline={0} drop={0}>
              {children}
            </DisplayText>
          ) : (
            <DisplayText size={fs} outline={fs * 0.12} drop={disabled ? 0 : fs * 0.07} {...(disabled ? { stroke: 'var(--btn-disabled-stroke)' } : {})}>
              {children}
            </DisplayText>
          )}
        </span>
      </span>
    </button>
  );
}

export interface IconButtonProps {
  icon: UiIconId;
  /** Diameter in px (56 = minimum touch target). */
  size?: number;
  kind?: 'secondary' | 'brand';
  label?: string;
  ariaLabel: string;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
  testId?: string;
}

/** Minimum touch target (visual-design.md): smaller visuals get an invisible padded hit area. */
export const MIN_HIT = 56;

/**
 * Round icon button with a 5 px lip. A visual smaller than 56 px (the approved 52 px header buttons)
 * keeps its size and position; the <button> grows by an invisible ring and is pulled back by a
 * negative margin of the same size.
 */
export function IconButton({ icon, size = 56, kind = 'secondary', label, ariaLabel, onClick, disabled, className, style, testId }: IconButtonProps) {
  const pad = Math.max(0, (MIN_HIT - size) / 2);
  const vars = { '--d': `${size}px`, '--pad': `${pad}px`, ...style } as CSSProperties;
  return (
    <button type="button" className={`ibtn ibtn--${kind}${className ? ` ${className}` : ''}`} style={vars} aria-label={ariaLabel} onClick={onClick} disabled={disabled} data-testid={testId}>
      <span className="ibtn__lip" />
      <span className="ibtn__face">
        <span className="ibtn__light" />
        <span className="ibtn__gloss" />
        <Icon name={icon} size={size * 0.46} color={kind === 'secondary' ? 'grape-500' : 'cream-50'} />
      </span>
      {label ? <span className="ibtn__label">{label}</span> : null}
    </button>
  );
}
