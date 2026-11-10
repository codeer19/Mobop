/**
 * Bumper Bash frame -> what this phone draws. Pure (no Phaser), so it is unit tested.
 * World mm, +y down. Every phone is a camera onto its rect of one arena; numbers come from the approved art
 * (design-preview/bumper-bash/README.md, BUMPER_BASH_META): 1x = 5.57143 px per mm, @2x files.
 */
import { COUNTDOWN_TICKS, MAX_SPEED, RESTITUTION, TICK_HZ, insetLine, lineNormal, type CarColour, type RoundRect } from '@mobop/bash-sim';
import { BUMPER_BASH_PX_PER_MM_1X } from '../assets/bumper-bash/manifest.js';
import type { BashFrame, RenderCar } from '../net/contract.js';

/** World mm per 1x design px and per file px of the @2x art. */
export const BASH_MM_PER_PX1X = 1 / BUMPER_BASH_PX_PER_MM_1X;
export const BASH_MM_PER_PX2X = BASH_MM_PER_PX1X / 2;
const PX1 = BASH_MM_PER_PX1X;
const S = BASH_MM_PER_PX2X;

// ---- rim cross-section (README "Rim"): 22 px kerb inside the line, 30 px lip + side outside ----
export const RIM_IN_MM = 22 * PX1;
export const RIM_OUT_MM = 30 * PX1;
/** Corner pieces are 147 px = 30 px outside + the 117 px (21 mm) corner radius of the art. */
export const RIM_CORNER_MM = 147 * PX1;
export const RIM_ART_RADIUS_MM = 117 * PX1;
/** Straight tile length (39 px = 7 mm), tiled by world position. */
export const RIM_TILE_MM = 39 * PX1;
/** Lights: centre 9 px outside the line, every ~14 mm (78 px) along straights. */
export const LIGHT_OUT_MM = 9 * PX1;
export const LIGHT_PITCH_MM = 78 * PX1;
/** Floor and void tiles: 156 px at 1x = 28 mm, tiled by world position. */
export const FLOOR_TILE_MM = 156 * PX1;
/** Overtime "next line" preview: this far inside the current line. */
export const NEXT_LINE_INSET_MM = 6;
/** Shrink-line dash pitch (39 px = 7 mm). */
export const DASH_PITCH_MM = 39 * PX1;

/** A car's art reaches about this far from its centre (ring radius 7 mm, scarf, wobble). */
export const CAR_DRAW_MARGIN_MM = 8;

export interface ViewRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Whether a car centred at (x, y) shows on a view (overlaps it, including the edge strip of a neighbour). */
export function carOverlapsView(view: ViewRect, x: number, y: number, margin = CAR_DRAW_MARGIN_MM): boolean {
  return x + margin > view.x && x - margin < view.x + view.w && y + margin > view.y && y - margin < view.y + view.h;
}

/** Indices of the phone views a car at (x, y) is drawn on (one, or two when it crosses an edge or a gap). */
export function phonesShowing(views: readonly ViewRect[], x: number, y: number, margin = CAR_DRAW_MARGIN_MM): number[] {
  const out: number[] = [];
  views.forEach((v, i) => {
    if (carOverlapsView(v, x, y, margin)) out.push(i);
  });
  return out;
}

/** A car is on the floor (drawn) only while driving or falling; respawning and out cars are hidden. */
export function carOnFloor(car: Pick<RenderCar, 'state'>): boolean {
  return car.state === 'drive' || car.state === 'falling';
}

// ---------------------------------------------------------------- rim

export type RimKey = 'cornerTl' | 'cornerTr' | 'cornerBr' | 'cornerBl' | 'rimTop' | 'rimRight' | 'rimBottom' | 'rimLeft';

/** One rim image: top-left at (x, y) world mm, optionally cropped (file px of the @2x art). */
export interface RimPiece {
  key: RimKey;
  x: number;
  y: number;
  crop: { x: number; y: number; w: number; h: number } | null;
}

/** File px size of each piece (@2x). */
const PIECE_PX: Record<RimKey, { w: number; h: number }> = {
  cornerTl: { w: 294, h: 294 },
  cornerTr: { w: 294, h: 294 },
  cornerBr: { w: 294, h: 294 },
  cornerBl: { w: 294, h: 294 },
  rimTop: { w: 78, h: 104 },
  rimBottom: { w: 78, h: 104 },
  rimLeft: { w: 104, h: 78 },
  rimRight: { w: 104, h: 78 },
};

function intersectsX(view: ViewRect | null, x0: number, x1: number, pad: number): boolean {
  return !view || (x1 > view.x - pad && x0 < view.x + view.w + pad);
}

/**
 * The rim assembled around `line` (README "Pieces"): four corners placed 30 px outside the line corners, and
 * 7 mm straights tiled by WORLD position (k * 7 mm), the first and last tile cropped at the corners, so the rim
 * is seamless across phones. Only pieces that reach into `view` (plus `pad`) are returned (null view = all).
 */
export function rimLayout(line: RoundRect, view: ViewRect | null = null, pad = 2): RimPiece[] {
  const out: RimPiece[] = [];
  const C = RIM_CORNER_MM;
  const R = RIM_ART_RADIUS_MM;
  const O = RIM_OUT_MM;
  const corners: [RimKey, number, number][] = [
    ['cornerTl', line.x0 - O, line.y0 - O],
    ['cornerTr', line.x1 + O - C, line.y0 - O],
    ['cornerBr', line.x1 + O - C, line.y1 + O - C],
    ['cornerBl', line.x0 - O, line.y1 + O - C],
  ];
  for (const [key, x, y] of corners) if (intersectsX(view, x, x + C, pad)) out.push({ key, x, y, crop: null });
  const L = RIM_TILE_MM;
  // horizontal straights (top: line 30 px below the piece top; bottom: line 22 px below it)
  const a = line.x0 + R;
  const b = line.x1 - R;
  if (b > a) {
    for (let k = Math.floor(a / L); k * L < b; k++) {
      const t = k * L;
      const s = Math.max(t, a);
      const e = Math.min(t + L, b);
      if (e - s < 1e-6 || !intersectsX(view, s, e, pad)) continue;
      const crop = s > t + 1e-9 || e < t + L - 1e-9 ? { x: (s - t) / S, y: 0, w: (e - s) / S, h: PIECE_PX.rimTop.h } : null;
      out.push({ key: 'rimTop', x: t, y: line.y0 - O, crop });
      out.push({ key: 'rimBottom', x: t, y: line.y1 - RIM_IN_MM, crop: crop ? { ...crop } : null });
    }
  }
  // vertical straights (left: line 30 px right of the piece left; right: line 22 px right of it)
  const c = line.y0 + R;
  const d = line.y1 - R;
  if (d > c) {
    const showL = intersectsX(view, line.x0 - O, line.x0 + RIM_IN_MM, pad);
    const showR = intersectsX(view, line.x1 - RIM_IN_MM, line.x1 + O, pad);
    for (let k = Math.floor(c / L); k * L < d; k++) {
      const t = k * L;
      const s = Math.max(t, c);
      const e = Math.min(t + L, d);
      if (e - s < 1e-6) continue;
      const crop = s > t + 1e-9 || e < t + L - 1e-9 ? { x: 0, y: (s - t) / S, w: PIECE_PX.rimLeft.w, h: (e - s) / S } : null;
      if (showL) out.push({ key: 'rimLeft', x: line.x0 - O, y: t, crop });
      if (showR) out.push({ key: 'rimRight', x: line.x1 - RIM_IN_MM, y: t, crop: crop ? { ...crop } : null });
    }
  }
  return out;
}

export interface LightSpot {
  x: number;
  y: number;
  /** 0 / 1: lights of parity p are on in phase p (the chase alternates them at 4 fps). */
  parity: 0 | 1;
}

/** Rim lights on the lip, 1.6 mm outside the line: every ~14 mm by world position along the straights, one per corner at 45°. */
export function lightLayout(line: RoundRect, view: ViewRect | null = null, pad = 2): LightSpot[] {
  const out: LightSpot[] = [];
  const R = RIM_ART_RADIUS_MM;
  const P = LIGHT_PITCH_MM;
  const o = LIGHT_OUT_MM;
  const push = (x: number, y: number, k: number) => {
    if (!view || (x > view.x - pad && x < view.x + view.w + pad)) out.push({ x, y, parity: (((k % 2) + 2) % 2) as 0 | 1 });
  };
  for (let k = Math.ceil((line.x0 + R) / P); k * P <= line.x1 - R; k++) {
    push(k * P, line.y0 - o, k);
    push(k * P, line.y1 + o, k + 1);
  }
  for (let k = Math.ceil((line.y0 + R) / P); k * P <= line.y1 - R; k++) {
    push(line.x0 - o, k * P, k);
    push(line.x1 + o, k * P, k + 1);
  }
  const d = (R + o) * Math.SQRT1_2;
  push(line.x0 + R - d, line.y0 + R - d, 0);
  push(line.x1 - R + d, line.y0 + R - d, 1);
  push(line.x1 - R + d, line.y1 - R + d, 0);
  push(line.x0 + R - d, line.y1 - R + d, 1);
  return out;
}

/** Light parity that is on at `nowMs` (4 fps chase); 'all' during the countdown. */
export function lightPhase(nowMs: number, countdown: boolean): 0 | 1 | 'all' {
  if (countdown) return 'all';
  return (Math.floor(nowMs / 250) % 2) as 0 | 1;
}

/** Decorative pads: middle of the left and right sides, on the lip (long axis along the rim = vertical). */
export function padLayout(line: RoundRect): { x: number; y: number; rotation: number }[] {
  const y = (line.y0 + line.y1) / 2;
  return [
    { x: line.x0 - LIGHT_OUT_MM, y, rotation: Math.PI / 2 },
    { x: line.x1 + LIGHT_OUT_MM, y, rotation: Math.PI / 2 },
  ];
}

/** World-aligned tile origins (k * tile) covering [x0, x1] x [y0, y1]. Same grid on every phone: seamless. */
export function tileGrid(x0: number, y0: number, x1: number, y1: number, tile = FLOOR_TILE_MM): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  if (!(x1 > x0) || !(y1 > y0)) return out;
  for (let j = Math.floor(y0 / tile); j * tile < y1; j++) for (let i = Math.floor(x0 / tile); i * tile < x1; i++) out.push({ x: i * tile, y: j * tile });
  return out;
}

/** Floor tiles: the world grid over the view, cut to the line's bounding box (the rounded mask does the rest). */
export function floorTiles(line: RoundRect, view: ViewRect): { x: number; y: number }[] {
  return tileGrid(Math.max(view.x, line.x0), Math.max(view.y, line.y0), Math.min(view.x + view.w, line.x1), Math.min(view.y + view.h, line.y1));
}

// ---------------------------------------------------------------- overtime

/** The dashed "next line" preview in overtime (null when the line can't shrink further). */
export function nextLine(line: RoundRect): RoundRect | null {
  const n = insetLine(line, NEXT_LINE_INSET_MM);
  return n.x1 - n.x0 < 1 || n.y1 - n.y0 < 1 ? null : n;
}

/** Dash positions (centre, rotation = tangent) every 7 mm along a rounded rect, straights by world position. */
export function dashLayout(line: RoundRect, view: ViewRect | null = null, pad = 4): { x: number; y: number; rotation: number }[] {
  const out: { x: number; y: number; rotation: number }[] = [];
  const P = DASH_PITCH_MM;
  const r = line.r;
  const vis = (x: number) => !view || (x > view.x - pad && x < view.x + view.w + pad);
  for (let k = Math.ceil((line.x0 + r) / P); (k + 0.5) * P <= line.x1 - r; k++) {
    const x = (k + 0.5) * P;
    if (!vis(x)) continue;
    out.push({ x, y: line.y0, rotation: 0 }, { x, y: line.y1, rotation: 0 });
  }
  for (let k = Math.ceil((line.y0 + r) / P); (k + 0.5) * P <= line.y1 - r; k++) {
    const y = (k + 0.5) * P;
    if (vis(line.x0)) out.push({ x: line.x0, y, rotation: Math.PI / 2 });
    if (vis(line.x1)) out.push({ x: line.x1, y, rotation: Math.PI / 2 });
  }
  if (r > 0) {
    const n = Math.max(1, Math.round((Math.PI / 2) * r / P));
    const centres: [number, number, number][] = [
      [line.x0 + r, line.y0 + r, Math.PI],
      [line.x1 - r, line.y0 + r, -Math.PI / 2],
      [line.x1 - r, line.y1 - r, 0],
      [line.x0 + r, line.y1 - r, Math.PI / 2],
    ];
    for (const [cx, cy, a0] of centres) {
      for (let i = 0; i < n; i++) {
        const a = a0 + ((i + 0.5) / n) * (Math.PI / 2);
        const x = cx + Math.cos(a) * r;
        if (vis(x)) out.push({ x, y: cy + Math.sin(a) * r, rotation: a + Math.PI / 2 });
      }
    }
  }
  return out;
}

/**
 * Overtime chevrons just inside the line, pointing inward (the art points down = inward for the top edge):
 * top and bottom at the centre of every phone rect, left and right in the middle of the outer sides.
 */
export function chevronLayout(line: RoundRect, rects: readonly ViewRect[]): { x: number; y: number; rotation: number }[] {
  const inset = 7;
  const out: { x: number; y: number; rotation: number }[] = [];
  for (const r of rects) {
    const x = r.x + r.w / 2;
    if (x < line.x0 + line.r || x > line.x1 - line.r) continue;
    out.push({ x, y: line.y0 + inset, rotation: 0 }, { x, y: line.y1 - inset, rotation: Math.PI });
  }
  const y = (line.y0 + line.y1) / 2;
  out.push({ x: line.x0 + inset, y, rotation: -Math.PI / 2 }, { x: line.x1 - inset, y, rotation: Math.PI / 2 });
  return out;
}

// ---------------------------------------------------------------- cars

export type CarAnim = 'idle' | 'accelerate' | 'drive' | 'fast' | 'impact' | 'knockback' | 'spin' | 'fall' | 'respawn' | 'victory';
export const CAR_ANIMS: readonly CarAnim[] = ['idle', 'accelerate', 'drive', 'fast', 'impact', 'knockback', 'spin', 'fall', 'respawn', 'victory'];

/** Above this share of MAX_SPEED the car plays `fast`. */
export const FAST_SHARE = 0.7;
/** Below this speed (mm/s) a car is parked (`idle`). */
export const IDLE_SPEED = 12;
/** |spin| (rad/s) above which a car plays `spin`. */
export const SPIN_ANIM_RATE = 4;

/** One-shot animations still running for a car (performance.now() ms deadlines). */
export interface CarTimers {
  accelerateUntil: number;
  impactUntil: number;
  knockbackUntil: number;
  respawnUntil: number;
}

export const NO_TIMERS: CarTimers = { accelerateUntil: 0, impactUntil: 0, knockbackUntil: 0, respawnUntil: 0 };

/**
 * The animation for a car (README "Animations"): hidden when not on the floor, fall while falling, victory for
 * the winner on results, then the one-shots (respawn, knockback, impact), spin for a high |spin|, accelerate
 * once after a drive, fast above 70% of the cap, idle when slow, drive otherwise.
 */
export function chooseCarAnim(
  car: Pick<RenderCar, 'state' | 'vx' | 'vy' | 'spin'>,
  nowMs: number,
  t: CarTimers = NO_TIMERS,
  victory = false,
): CarAnim | null {
  if (car.state === 'respawning' || car.state === 'out') return null;
  if (car.state === 'falling') return 'fall';
  if (victory) return 'victory';
  if (nowMs < t.respawnUntil) return 'respawn';
  if (nowMs < t.knockbackUntil) return 'knockback';
  if (nowMs < t.impactUntil) return 'impact';
  if (Math.abs(car.spin) > SPIN_ANIM_RATE) return 'spin';
  if (nowMs < t.accelerateUntil) return 'accelerate';
  const speed = Math.hypot(car.vx, car.vy);
  if (speed > FAST_SHARE * MAX_SPEED) return 'fast';
  if (speed < IDLE_SPEED) return 'idle';
  return 'drive';
}

/** Spin smear trails assume clockwise spin (positive on screen): mirror vertically for counter-clockwise. */
export function spinMirrored(anim: CarAnim | null, spin: number): boolean {
  return anim === 'spin' && spin < 0;
}

/** Fall rotation: +x (the car's front) points away from the arena, along the line's outward normal at the car. */
export function fallAngle(line: RoundRect, x: number, y: number): number {
  const n = lineNormal(line, x, y);
  return Math.atan2(n.ny, n.nx);
}

/** The drawn rotation: the sim angle, or the outward normal while falling. */
export function carRotation(car: Pick<RenderCar, 'state' | 'angle' | 'x' | 'y'>, line: RoundRect): number {
  return car.state === 'falling' ? fallAngle(line, car.x, car.y) : car.angle;
}

/** Spawn protection: blink the car (alpha 1 / 0.45 at 8 Hz) in the last 0.5 s of the 1.5 s bubble. */
export function protectedAlpha(car: Pick<RenderCar, 'protected' | 'stateTicks'>, nowMs: number, protectTicks: number): number {
  if (!car.protected) return 1;
  if (protectTicks - car.stateTicks > 30) return 1;
  return Math.floor(nowMs / 62.5) % 2 === 0 ? 1 : 0.45;
}

// ---------------------------------------------------------------- FX

/** Largest normal impulse two equal cars can exchange (head-on, both at the speed cap). */
export const BUMP_IMPULSE_MAX = (1 + RESTITUTION) * MAX_SPEED;

export type ImpactSize = 'small' | 'medium' | 'big';

/** README: small below 35% of the max impulse, medium 35–75%, big above 75%. */
export function impactSize(impulse: number, max = BUMP_IMPULSE_MAX): ImpactSize {
  const k = Number.isFinite(impulse) ? impulse / max : 0;
  return k > 0.75 ? 'big' : k >= 0.35 ? 'medium' : 'small';
}

/** Impact strength 0..1 (sound volume, haptics). */
export function impactPower(impulse: number, max = BUMP_IMPULSE_MAX): number {
  return Number.isFinite(impulse) ? Math.min(1, Math.max(0, impulse / max)) : 0;
}

// ---------------------------------------------------------------- countdown

export type CountdownShown = 3 | 2 | 1 | 'go' | null;
export const GO_SHOWN_TICKS = 40;

export function countdownShown(frame: Pick<BashFrame, 'phase' | 'phaseTicks' | 'paused'> | null): CountdownShown {
  if (!frame || frame.paused) return null;
  if (frame.phase === 'countdown') {
    const left = Math.ceil((COUNTDOWN_TICKS - frame.phaseTicks) / TICK_HZ);
    return left >= 3 ? 3 : left === 2 ? 2 : 1;
  }
  if (frame.phase === 'battle' && frame.phaseTicks < GO_SHOWN_TICKS) return 'go';
  return null;
}

// ---------------------------------------------------------------- colours

/** Car colour -> atlas / chip / heart / banner asset suffix. */
export const COLOUR_KEY: Record<CarColour, 'Red' | 'Blue' | 'Green' | 'Orange'> = { red: 'Red', blue: 'Blue', green: 'Green', orange: 'Orange' };

/** RED, BLUE, ... */
export function colourName(c: CarColour): string {
  return c.toUpperCase();
}

/** Shortest-arc interpolation of an angle (radians). */
export function lerpAngle(a: number, b: number, k: number): number {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  else if (d < -Math.PI) d += 2 * Math.PI;
  return a + d * k;
}
