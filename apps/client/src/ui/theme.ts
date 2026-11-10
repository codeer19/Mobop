import {
  BUTTON_HEIGHT,
  BUTTON_LIP,
  CAR_COLOR,
  COLOR,
  FONT_FAMILY,
  FONT_WEIGHT,
  HUD_HEIGHT,
  OUTLINE_WIDTH,
  RADIUS,
  SAFE_AREA,
  SCREEN,
} from './tokens.js';

/** 'lime100' -> 'lime-100', 'ink' -> 'ink'. */
export function tokenVarName(key: string): string {
  return `--${key.replace(/([a-z])(\d)/, '$1-$2')}`;
}

/**
 * Publishes the design tokens as CSS custom properties on `el`, so stylesheets use
 * `var(--ink)` etc. and never hard-code hex values.
 */
export function applyThemeVars(el: HTMLElement): void {
  const s = el.style;
  for (const [k, v] of Object.entries(COLOR)) s.setProperty(tokenVarName(k), v);
  for (const [car, ramp] of Object.entries(CAR_COLOR)) for (const [tone, v] of Object.entries(ramp)) s.setProperty(`--car-${car}-${tone}`, v);
  for (const [k, v] of Object.entries(RADIUS)) s.setProperty(`--r-${k}`, `${v}px`);
  s.setProperty('--line', `${OUTLINE_WIDTH}px`);
  s.setProperty('--lip', `${BUTTON_LIP}px`);
  s.setProperty('--btn-h', `${BUTTON_HEIGHT}px`);
  s.setProperty('--hud-h', `${HUD_HEIGHT}px`);
  s.setProperty('--font-display', FONT_FAMILY.display);
  s.setProperty('--font-ui', FONT_FAMILY.ui);
  s.setProperty('--fw-ui', String(FONT_WEIGHT.ui));
  s.setProperty('--fw-heavy', String(FONT_WEIGHT.uiHeavy));
  s.setProperty('--screen-w', `${SCREEN.width}px`);
  s.setProperty('--screen-h', `${SCREEN.height}px`);
  s.setProperty('--safe-top', `${SAFE_AREA.top}px`);
  s.setProperty('--safe-bottom', `${SAFE_AREA.bottom}px`);
}
