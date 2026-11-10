// Design tokens for React. Mirrors .kiro/steering/visual-design.md and tools/asset-forge/src/tokens.mjs.
// Change all three together. Components must use these values instead of hard-coded hex.

export const COLOR = {
  ink: '#2A1745',
  lime100: '#EEFCC8',
  lime300: '#D2F77E',
  lime500: '#A5E040',
  lime700: '#6CB52F',
  lime900: '#3D8526',
  grape300: '#A98BFF',
  grape500: '#7A4DF0',
  grape700: '#5230B8',
  grape900: '#321C78',
  coral300: '#FFA392',
  coral500: '#FF6B57',
  coral700: '#D6433A',
  cyan300: '#8BE7FF',
  cyan500: '#27C0EE',
  cyan700: '#1687B8',
  sunny300: '#FFE38A',
  sunny500: '#FFC531',
  sunny700: '#E09A12',
  cream50: '#FFF9EE',
  cream100: '#FFF1DA',
  cream300: '#F2DDBA',
  sand500: '#E3BF86',
  sand700: '#B98E55',
  lilac100: '#E9E1FF',
  lilac300: '#CDBDFF',
} as const;

export type ColorToken = keyof typeof COLOR;

/** Team colour ramps (light / base / shadow). Team colours are for team UI only. */
export const TEAM_COLOR = {
  coral: { light: COLOR.coral300, base: COLOR.coral500, shadow: COLOR.coral700 },
  cyan: { light: COLOR.cyan300, base: COLOR.cyan500, shadow: COLOR.cyan700 },
} as const;

/**
 * Bumper Bash car colours (approved 2026-11-07, decision 0009 / design-preview/bumper-bash/README.md): RED is
 * coral-500 / coral-700 / coral deep, BLUE the cyan ramp, GREEN the lime ramp, ORANGE the tangerine palette
 * exception. Used inside Bumper Bash only (there are no teams there).
 */
export const CAR_COLOR = {
  red: { light: COLOR.coral500, base: COLOR.coral700, shadow: '#A8302E' },
  blue: { light: COLOR.cyan300, base: COLOR.cyan500, shadow: COLOR.cyan700 },
  green: { light: COLOR.lime300, base: COLOR.lime500, shadow: COLOR.lime700 },
  orange: { light: '#FFBE73', base: '#FF9131', shadow: '#DB661B' },
} as const;

/** Floor shadows: ink at 18% opacity. */
export const FLOOR_SHADOW = 'rgba(42, 23, 69, 0.18)';

/**
 * Corner radii in px at 1x. Never below 12. Values match the approved component art:
 * badge 12, code tile 16, QR card 20, button and player row 22, panel 28.
 */
export const RADIUS = { badge: 12, tile: 16, card: 20, button: 22, row: 22, panel: 28, pill: 999 } as const;

/** UI outline width in px at 1x (ink). */
export const OUTLINE_WIDTH = 3;

/** Hard offset "lip" under buttons, in the button's shadow tone, px at 1x. */
export const BUTTON_LIP = 6;

/** Button heights and minimum touch target, px at 1x. */
export const BUTTON_HEIGHT = 64;
export const MIN_TOUCH_TARGET = 56;

/** Type scale in px at 1x (phone). Display sizes use Lilita One, the smallest UI size is 15. */
export const TYPE_SCALE = { xxl: 56, xl: 40, lg: 28, md: 22, sm: 17, xs: 15 } as const;

export const FONT_FAMILY = {
  display: "'Lilita One', 'Nunito', system-ui, sans-serif",
  ui: "'Nunito', system-ui, sans-serif",
} as const;

export const FONT_WEIGHT = { ui: 800, uiHeavy: 900 } as const;

/** Single-phone design frame and safe areas, px at 1x. */
export const SCREEN = { width: 390, height: 844, minWidth: 360, minHeight: 800 } as const;
export const SAFE_AREA = { top: 47, bottom: 34 } as const;

/** Gameplay HUD band at the top of each phone, px at 1x. */
export const HUD_HEIGHT = 130;
