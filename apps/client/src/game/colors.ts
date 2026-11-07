import { COLOR, TEAM_COLOR } from '../ui/tokens.js';
import type { Team } from '@mobop/sim';

/** '#RRGGBB' -> 0xRRGGBB for Phaser. */
export function hexToInt(hex: string): number {
  const v = Number.parseInt(hex.replace('#', ''), 16);
  return Number.isFinite(v) ? v : 0;
}

/** Linear sRGB mix of two token colours, t = 0 -> a, 1 -> b. */
export function mixHex(a: string, b: string, t: number): number {
  const x = hexToInt(a);
  const y = hexToInt(b);
  const ch = (v: number, s: number) => (v >> s) & 0xff;
  const m = (s: number) => Math.round(ch(x, s) + (ch(y, s) - ch(x, s)) * t) << s;
  return m(16) | m(8) | m(0);
}

/** Phaser colour ints derived from the design tokens. */
export const PCOLOR = {
  ink: hexToInt(COLOR.ink),
  cream50: hexToInt(COLOR.cream50),
  sunny300: hexToInt(COLOR.sunny300),
  sunny500: hexToInt(COLOR.sunny500),
  lime300: hexToInt(COLOR.lime300),
  lime500: hexToInt(COLOR.lime500),
  /** Top of the approved court art: lilac-100 under the lilac-300 sky band at 50%. */
  skyTop: mixHex(COLOR.lilac100, COLOR.lilac300, 0.5),
} as const;

export function teamColors(team: Team): { light: number; base: number; shadow: number } {
  const t = team === 0 ? TEAM_COLOR.coral : TEAM_COLOR.cyan;
  return { light: hexToInt(t.light), base: hexToInt(t.base), shadow: hexToInt(t.shadow) };
}
