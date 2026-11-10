// Bumper Bash world: scale, car animations, arena pieces and FX. All px values are 1x CSS px on a
// 390 px (70 mm) phone; @2x exports are exactly twice that. One scale for the whole set.
import { C } from './tokens.mjs';
import { uid, place, ellipseD, circleD, rrectD, starD, r2 } from './lib.mjs';
import { car, CARS, CAR_ORDER, K } from './car.mjs';

export const PXMM = 390 / 70;
export const CAR_MM = 14;                               // collision diameter = outer edge of the bumper ring
export const UNIT_PX = (CAR_MM * PXMM) / (2 * K.R);     // 0.78 px per rig unit at 1x
export const CELL = 156, ANCHOR = { x: 78, y: 78 }, COLS = 8; // 156 px = 28 mm = 200 rig units
const TAU = Math.PI * 2;

/** Car with its centre at (cx, cy) px; s = multiple of the 1x in-game size. */
export const carAt = (o, cx, cy, s = 1) => place(car(o), 200, 200, cx - 100 * UNIT_PX * s, cy - 100 * UNIT_PX * s, 200 * UNIT_PX * s);
/** Hard floor shadow (ink 18%, offset down-right: light from the top-left). Not baked into the car frames. */
export const carShadow = (cx, cy, s = 1) => `<path d="${circleD(cx + 3 * s, cy + 5 * s, 39 * s)}" fill="${C.ink}" opacity="0.18"/>`;

// ======================= cell FX (rig units, 200 x 200 box) =======================
const pstar = (x, y, r, fill = C.sunny300, n = 4, rot = -90) => `<path d="${starD(x, y, r, r * 0.45, n, rot)}" fill="${fill}" stroke="${C.ink}" stroke-width="${r2(Math.max(1.8, r * 0.26))}" stroke-linejoin="round"/>`;
const dust = (x, y, r, op = 1) => `<path d="${circleD(x, y, r)}" fill="${C.cream50}" stroke="${C.grape300}" stroke-width="2.4" opacity="${r2(op)}"/>`;
function puffs(t) { // dust behind the car (-x)
  return [[-1, 0.9], [1, 1], [0, 1.2]].map(([s, k], i) => dust(44 - t * 26 * k, 100 + s * (18 + t * 10), (6 + t * 10) * (1 - i * 0.12), 1 - t * 0.55)).join('');
}
function speedLines(ph) {
  return [[76, 0], [100, 0.35], [124, 0.7]].map(([y, o]) => {
    const u = (ph + o) % 1, x1 = 40 - u * 12, x0 = x1 - 22 - 8 * Math.sin((ph + o) * TAU);
    const d = `M${r2(x0)} ${y}L${r2(x1)} ${y}`;
    return `<path d="${d}" stroke="${C.ink}" stroke-width="6.4" stroke-linecap="round"/><path d="${d}" stroke="${C.cream50}" stroke-width="2.6" stroke-linecap="round"/>`;
  }).join('');
}
function impactStars(t, x = 152) {
  const k = 0.85 + t * 0.9, fade = t > 0.7 ? 1 - (t - 0.7) * 3 : 1;
  const rays = Array.from({ length: 7 }, (_, i) => { const a = -1.2 + (i / 6) * 2.4, r0 = 14 + t * 14, r1 = 30 + t * 22; return `M${r2(x + Math.cos(a) * r0)} ${r2(100 + Math.sin(a) * r0)}L${r2(x + Math.cos(a) * r1)} ${r2(100 + Math.sin(a) * r1)}`; }).join('');
  return `<g opacity="${r2(fade)}"><path d="${rays}" stroke="${C.ink}" stroke-width="6" stroke-linecap="round"/><path d="${rays}" stroke="${C.sunny300}" stroke-width="2.6" stroke-linecap="round"/>` +
    pstar(x, 100, 13 * k, C.sunny500, 5) + `<path d="${circleD(x - 1, 99, 4 * k)}" fill="${C.cream50}"/>` +
    pstar(x - 10 - t * 14, 68 - t * 16, 8, C.cream50) + pstar(x - 6 - t * 10, 134 + t * 14, 7.4) + `</g>`;
}
const orbit = (ph, cx = 86, cy = 100, r = 26) => [0, 1, 2].map((i) => { const a = ph + (i * TAU) / 3; return pstar(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.8, 5.6, i === 1 ? C.cream50 : C.sunny300); }).join('');
function swoosh(a0) {
  return [0, 180].map((o) => { const p = []; for (let i = 0; i <= 10; i++) { const a = ((a0 + o + i * 7) * Math.PI) / 180; p.push(`${r2(100 + Math.cos(a) * 58)} ${r2(100 + Math.sin(a) * 58)}`); } const d = 'M' + p.join('L'); return `<path d="${d}" fill="none" stroke="${C.ink}" stroke-width="7" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${C.cream50}" stroke-width="3" stroke-linecap="round"/>`; }).join('');
}
function poof(t) {
  const n = 7;
  return Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU + 0.3, d = 6 + t * 30, r = (10 + (i % 3) * 3) * (1 - t * 0.45); return dust(100 + Math.cos(a) * d, 100 + Math.sin(a) * d, r, 1 - t * 0.5); }).join('') +
    (t < 0.6 ? dust(100, 100, 14 * (1 - t), 1) : '');
}
function sparkles(t, R = 62) {
  return [0, 1, 2, 3, 4].map((i) => { const a = (i / 5) * TAU + t * 1.4, s = Math.sin((t + i * 0.2) * Math.PI) ** 2; return s > 0.08 ? pstar(100 + Math.cos(a) * R, 100 + Math.sin(a) * R, 3 + 6 * s, i % 2 ? C.cream50 : C.sunny300) : ''; }).join('');
}
/** Spawn-protection bubble (rig units). t: 0..1 grow, sh: shimmer phase. */
export function bubble(t = 1, sh = 0) {
  const r = 50 + 9 * t;
  const hl = (() => { const p = []; for (let i = 0; i <= 8; i++) { const a = ((200 + sh * 360 * 0.25 + i * 7) * Math.PI) / 180; p.push(`${r2(100 + Math.cos(a) * (r - 5))} ${r2(100 + Math.sin(a) * (r - 5))}`); } return 'M' + p.join('L'); })();
  return `<g opacity="${r2(Math.min(1, t * 1.4))}"><path d="${circleD(100, 100, r)}" fill="${C.cream50}" opacity="0.22"/>` +
    `<path d="${circleD(100, 100, r)}" fill="none" stroke="${C.ink}" stroke-width="2.6"/><path d="${circleD(100, 100, r - 2.6)}" fill="none" stroke="${C.lilac100}" stroke-width="2.6"/>` +
    `<path d="${hl}" fill="none" stroke="${C.cream50}" stroke-width="4.4" stroke-linecap="round"/>` +
    `<path d="${circleD(100 - r * 0.42, 100 - r * 0.62, 3)}" fill="${C.cream50}"/></g>`;
}
function confettiBits(ph, cols) {
  return Array.from({ length: 9 }, (_, i) => {
    const x = 20 + ((i * 61) % 160), y = ((i * 37 + ph * 160) % 190) + 5, c = cols[i % cols.length], rot = (i * 47 + ph * 360) % 180;
    if (Math.hypot(x - 100, y - 100) < 54) return '';
    return i % 3 === 0 ? `<path d="${circleD(x, y, 3.6)}" fill="${c}" stroke="${C.ink}" stroke-width="1.8"/>`
      : `<path d="${rrectD(x - 5, y - 2.8, 10, 5.6, 2.4)}" transform="rotate(${r2(rot)} ${r2(x)} ${r2(y)})" fill="${c}" stroke="${C.ink}" stroke-width="1.8"/>`;
  }).join('');
}
function cellFx(fx, colour, layer) {
  if (!fx) return '';
  let s = '';
  for (const [k, v] of Object.entries(fx)) {
    if (layer === 'under') {
      if (k === 'puff') s += puffs(v);
      if (k === 'lines') s += speedLines(v);
      if (k === 'swoosh') s += swoosh(v);
    } else {
      if (k === 'stars') s += impactStars(v);
      if (k === 'orbit') s += orbit(v);
      if (k === 'poof') s += poof(v);
      if (k === 'sparkle') s += sparkles(v);
      if (k === 'bubble') s += bubble(v[0], v[1]);
      if (k === 'confetti') s += confettiBits(v, [C.sunny500, C.sunny300, C.cream50, CARS[colour].base, CARS[colour].light]);
    }
  }
  return s;
}

// ======================= ANIMATIONS =======================
const idle = Array.from({ length: 8 }, (_, i) => { const b = Math.sin((i / 8) * TAU); return { expr: i === 5 ? 'blink' : 'smile', ring: 'fixed', sx: 1 + 0.018 * b, sy: 1 - 0.022 * b, head: { dx: -0.6 * b, s: 1 + 0.015 * b } }; });
const drive = Array.from({ length: 6 }, (_, i) => { const ph = (i / 6) * TAU; return { expr: 'happy', wheel: i % 2 ? 1.2 : -1.2, rot: 1.2 * Math.sin(ph), head: { dx: -0.5 + 0.4 * Math.cos(ph), rot: 2 * Math.sin(ph) }, scarf: { len: 16, phase: -ph, amp: 2.2 } }; });
const fast = Array.from({ length: 6 }, (_, i) => { const ph = (i / 6) * TAU; return { expr: 'whee', sx: 1.1, sy: 0.92, wheel: i % 2 ? 1.6 : -1.6, head: { dx: -2, rot: 1.5 * Math.sin(ph) }, scarf: { len: 34, phase: -ph * 1, amp: 4.4 }, fx: { lines: i / 6 } }; });
export const ANIMS = {
  idle: { fps: 8, loop: true, frames: idle },
  accelerate: { fps: 12, loop: false, frames: [
    { expr: 'determined', sx: 0.95, sy: 1.03, pivotX: 150, head: { dx: -1.5 }, fx: { puff: 0.1 } },
    { expr: 'determined', sx: 0.9, sy: 1.06, pivotX: 150, head: { dx: -3 }, fx: { puff: 0.3 } },
    { expr: 'determined', sx: 0.92, sy: 1.05, pivotX: 150, head: { dx: -2.6 }, scarf: { len: 14, phase: 0, amp: 1.6 }, fx: { puff: 0.5 } },
    { expr: 'happy', sx: 0.98, sy: 1.01, pivotX: 150, head: { dx: -1 }, scarf: { len: 18, phase: -1, amp: 2.4 }, fx: { puff: 0.7 } },
    { expr: 'happy', sx: 1.04, sy: 0.97, head: { dx: 0.4 }, scarf: { len: 20, phase: -2, amp: 2.6 }, fx: { puff: 0.9 } },
    { expr: 'happy', head: { dx: -0.4 }, scarf: { len: 16, phase: -3, amp: 2.2 } },
  ] },
  drive: { fps: 12, loop: true, frames: drive },
  fast: { fps: 14, loop: true, frames: fast },
  impact: { fps: 15, loop: false, frames: [
    { expr: 'shock', front: 0.72, widen: 0.12, head: { dx: 2 }, fx: { stars: 0.1 } },
    { expr: 'shock', front: 0.8, widen: 0.08, head: { dx: 3 }, fx: { stars: 0.35 } },
    { expr: 'shock', sx: 1.07, sy: 0.95, head: { dx: 1 }, fx: { stars: 0.6 } },
    { expr: 'oof', sx: 0.96, sy: 1.03, head: { dx: -1 }, fx: { stars: 0.85 } },
    { expr: 'oof', sx: 1.02, sy: 0.99 },
    { expr: 'smile' },
  ] },
  knockback: { fps: 12, loop: false, frames: [
    { expr: 'dazed', sx: 1.12, sy: 0.9, rot: -4, head: { rot: -8 }, fx: { orbit: 0 } },
    { expr: 'dazed', sx: 0.9, sy: 1.1, rot: 3, head: { rot: 8 }, fx: { orbit: 1 } },
    { expr: 'dazed', sx: 1.07, sy: 0.94, rot: -2, head: { rot: -6 }, fx: { orbit: 2 } },
    { expr: 'dazed', sx: 0.95, sy: 1.05, rot: 1.5, head: { rot: 5 }, fx: { orbit: 3 } },
    { expr: 'dazed', sx: 1.02, sy: 0.98, head: { rot: -3 }, fx: { orbit: 4 } },
    { expr: 'oof', head: { rot: 0 }, fx: { orbit: 5 } },
  ] },
  spin: { fps: 16, loop: true, frames: Array.from({ length: 8 }, (_, i) => ({ expr: 'dazed', blur: [-24, -46], head: { rot: 10 * Math.sin((i / 8) * TAU) }, wheel: i % 2 ? 1.4 : -1.4, fx: { swoosh: i * 45 } })) },
  fall: { fps: 12, loop: false, frames: [
    { expr: 'panic', arms: 'panic', sx: 0.94, dx: 2 },
    { expr: 'panic', arms: 'panic2', sx: 0.8, scale: 0.9, dx: 5, rot: 6, dark: 0.08 },
    { expr: 'panic', arms: 'panic', sx: 0.66, scale: 0.8, dx: 9, rot: 12, dark: 0.18 },
    { expr: 'panic', arms: 'panic2', sx: 0.52, scale: 0.68, dx: 13, rot: 18, dark: 0.3 },
    { expr: 'panic', arms: 'panic', sx: 0.42, scale: 0.55, dx: 16, rot: 24, dark: 0.45 },
    { expr: 'panic', arms: 'panic2', sx: 0.36, scale: 0.42, dx: 18, rot: 30, dark: 0.6, fx: { poof: 0.05 } },
    { hidden: true, fx: { poof: 0.45 } },
    { hidden: true, fx: { poof: 0.85 } },
  ] },
  respawn: { fps: 12, loop: false, frames: [
    { expr: 'whee', arms: 'cheer', scale: 1.45, fade: 0.35, fx: { sparkle: 0 } },
    { expr: 'whee', arms: 'cheer', scale: 1.3, fade: 0.6, fx: { sparkle: 0.2 } },
    { expr: 'whee', arms: 'cheer2', scale: 1.14, fade: 0.85, fx: { sparkle: 0.4 } },
    { expr: 'oof', sx: 1.1, sy: 1.1, scale: 0.94, fx: { sparkle: 0.6 } },
    { expr: 'happy', scale: 1.03, fx: { bubble: [0.35, 0] } },
    { expr: 'happy', fx: { bubble: [0.7, 0.25], sparkle: 0.8 } },
    { expr: 'smile', fx: { bubble: [1, 0.5], sparkle: 1 } },
    { expr: 'smile', fx: { bubble: [1, 0.75] } },
  ] },
  victory: { fps: 10, loop: true, frames: Array.from({ length: 8 }, (_, i) => { const b = Math.sin((i / 8) * TAU); return { expr: i % 4 === 3 ? 'happy' : 'cheer', arms: i % 2 ? 'cheer2' : 'cheer', ring: 'fixed', sx: 1 + 0.03 * b, sy: 1 - 0.03 * b, head: { s: 1.06 + 0.04 * b, rot: 6 * b }, fx: { confetti: i / 8 } }; }) },
};
export const ANIM_ORDER = Object.keys(ANIMS);
export const ATLAS_FRAMES = Object.fromEntries(ANIM_ORDER.map((k, row) => [k, ANIMS[k].frames.map((_, i) => row * COLS + i)]));
export const ANIM_NOTES = {
  idle: 'parked; gentle body breathing, one blink. The ring stays a perfect circle.',
  accelerate: 'after a swipe: the body squashes back, dust puffs behind, determined face',
  drive: 'cruising loop: wheel jiggle, wobble, short scarf',
  fast: 'above ~70% of the speed cap: stretch, speed lines, long flapping scarf (scarf tail may pass the ring)',
  impact: 'collision: front bumper squash and stars; rotate so the front points at the hit normal (or use the FX burst)',
  knockback: 'after a strong hit: wobbly stretch, dazed spiral eyes, stars orbiting the head',
  spin: 'glancing hit: frames are NOT pre-rotated (the sim rotates the car); smear trails assume clockwise spin, mirror vertically (scaleY -1) for counter-clockwise',
  fall: 'knocked out: rotate so +x points away from the arena; the car tips over the rim, shrinks, darkens, panics, then poofs (last 2 frames have no car)',
  respawn: 'drops in from above (big + translucent), lands, then the protection bubble grows; continue with fx/spawn-bubble for the rest of the 1.5 s',
  victory: 'results / winner: cheering driver, bounce, confetti bits',
};

/** One animation frame inside a cell of CELL*k px. */
export function carCell(f, colour, k = 1) {
  return place(cellFx(f.fx, colour, 'under') + car({ ...f, colour }) + cellFx(f.fx, colour, 'over'), 200, 200, 0, 0, CELL * k);
}

// ======================= ARENA (1x px) =======================
// Cross-section of the rim, measured from the knockout line (d < 0 inside the arena, d > 0 outside):
//   -22..0  danger kerb (sunny-500 / grape-700 blocks), ink lines at -22 and 0 (the knockout line, 4 px)
//     0..18 rim lip (grape-500, grape-300 stripe), lights and pads sit on it
//    18..30 rim side (grape-700) then the void
export const ARENA = { R: 117, IN: 22, OUT: 30, KERB: 39, inset: { left: 50, right: 50, top: 139, bottom: 50 }, lightStep: 78 };
export const RIM_T = ARENA.IN + ARENA.OUT; // 52 px thick
const S = ARENA.R + ARENA.OUT;            // corner sprite side (147 px)

/** Rim bands along a path generator P(d) (d = signed distance from the knockout line, + = outward). */
function rimBands(P, dash) {
  return `<path d="${P(-11)}" fill="none" stroke="${C.grape700}" stroke-width="22"/>` +
    `<path d="${P(-11)}" fill="none" stroke="${C.sunny500}" stroke-width="22" stroke-dasharray="${r2(dash)} ${r2(dash)}"/>` +
    `<path d="${P(-17.5)}" fill="none" stroke="${C.cream50}" stroke-width="2" opacity="0.35"/>` +
    `<path d="${P(9)}" fill="none" stroke="${C.grape500}" stroke-width="18"/>` +
    `<path d="${P(5.5)}" fill="none" stroke="${C.grape300}" stroke-width="3.5"/>` +
    `<path d="${P(24)}" fill="none" stroke="${C.grape700}" stroke-width="12"/>` +
    `<path d="${P(-20.5)}" fill="none" stroke="${C.ink}" stroke-width="3"/>` +
    `<path d="${P(0)}" fill="none" stroke="${C.ink}" stroke-width="4"/>` +
    `<path d="${P(18)}" fill="none" stroke="${C.ink}" stroke-width="2.5"/>` +
    `<path d="${P(28.5)}" fill="none" stroke="${C.ink}" stroke-width="3"/>`;
}
/** Straight rim tile for the TOP edge: 39 x 52 px, knockout line at y = 30, tiles horizontally by world x. */
export const rimTop = (w = ARENA.KERB) => rimBands((d) => `M0 ${r2(ARENA.OUT - d)}L${w} ${r2(ARENA.OUT - d)}`, ARENA.KERB / 2);
/** Corner rim for the TOP-LEFT corner: 147 x 147 px; the arena line's corner box starts at (30, 30). */
export function rimCornerTL() {
  const q = 0.5523;
  const P = (d) => { const r = ARENA.R + d; return `M${r2(S - r)} ${S}C${r2(S - r)} ${r2(S - r * q)} ${r2(S - r * q)} ${r2(S - r)} ${S} ${r2(S - r)}`; };
  const arc = (Math.PI / 2) * (ARENA.R - 11);
  return rimBands(P, arc / 8);
}
/** Rotate a piece drawn for the top / top-left into another side. side: top|right|bottom|left (corners: tl|tr|br|bl). */
export function rimPiece(kind) {
  const W = ARENA.KERB, T = RIM_T;
  switch (kind) {
    case 'top': return { w: W, h: T, body: rimTop() };
    case 'bottom': return { w: W, h: T, body: `<g transform="rotate(180 ${W / 2} ${T / 2})">${rimTop()}</g>` };
    case 'right': return { w: T, h: W, body: `<g transform="translate(${T} 0) rotate(90)">${rimTop()}</g>` };
    case 'left': return { w: T, h: W, body: `<g transform="translate(0 ${W}) rotate(-90)">${rimTop()}</g>` };
    case 'tl': return { w: S, h: S, body: rimCornerTL() };
    case 'tr': return { w: S, h: S, body: `<g transform="rotate(90 ${S / 2} ${S / 2})">${rimCornerTL()}</g>` };
    case 'br': return { w: S, h: S, body: `<g transform="rotate(180 ${S / 2} ${S / 2})">${rimCornerTL()}</g>` };
    case 'bl': return { w: S, h: S, body: `<g transform="rotate(270 ${S / 2} ${S / 2})">${rimCornerTL()}</g>` };
    default: throw new Error(kind);
  }
}
export const CORNER = S;

/** Floor tile 156 x 156 px (28 mm): four 14 mm (= one car) panels. Tile by world position: seamless at any phone edge. */
export const FLOOR_TILE = 156;
export function floorTile() {
  const t = FLOOR_TILE, h = t / 2;
  const panel = (x, y, op) => `<path d="${rrectD(x + 3, y + 3, h - 6, h - 6, 14)}" fill="${C.lilac100}" opacity="${op}"/>`;
  const rivet = (x, y) => `<path d="${circleD(x, y, 3)}" fill="${C.grape300}" opacity="0.45"/>`;
  return `<rect width="${t}" height="${t}" fill="${C.lilac300}"/>` + panel(0, 0, 0.42) + panel(h, 0, 0.26) + panel(0, h, 0.26) + panel(h, h, 0.42) +
    [[0, 0], [t, 0], [0, t], [t, t], [h, h]].map(([x, y]) => rivet(x, y)).join('') +
    `<path d="${ellipseD(18, 14, 7, 2.6, -20)}" fill="${C.cream50}" opacity="0.35"/><path d="${ellipseD(h + 18, h + 14, 7, 2.6, -20)}" fill="${C.cream50}" opacity="0.35"/>`;
}
/** Void tile 156 x 156 px: the drop beyond the rim. Background layer (no ink). */
export function voidTile() {
  const t = FLOOR_TILE;
  const dots = [[22, 30, 3], [96, 18, 2], [130, 70, 3.5], [60, 92, 2.2], [20, 128, 2], [112, 132, 2.6], [78, 56, 1.6]];
  return `<rect width="${t}" height="${t}" fill="${C.grape900}"/>` +
    dots.map(([x, y, r]) => `<path d="${circleD(x, y, r)}" fill="${C.grape700}"/>`).join('') +
    `<path d="${starD(46, 60, 5, 1.8, 4)}" fill="${C.lilac300}" opacity="0.5"/><path d="${starD(124, 104, 4, 1.4, 4)}" fill="${C.lilac300}" opacity="0.4"/>`;
}
/** Rim light, 24 x 24 px, centre on the lip (9 px outside the knockout line). on = lit frame. */
export function rimLight(on = true, cx = 12, cy = 12) {
  return (on ? `<path d="${circleD(cx, cy, 11)}" fill="${C.sunny300}" opacity="0.35"/>` : '') +
    `<path d="${circleD(cx, cy, 6.5)}" fill="${on ? C.sunny300 : C.grape300}" stroke="${C.ink}" stroke-width="2.5"/>` +
    `<path d="${circleD(cx - 1.8, cy - 1.8, 2)}" fill="${C.cream50}" opacity="${on ? 1 : 0.6}"/>`;
}
/** Rubber pad on the lip, 44 x 26 px, long axis along the rim (decorative: outside the knockout line). */
export function rimPad(cx = 22, cy = 13) {
  return `<path d="${rrectD(cx - 19, cy - 9 + 2, 38, 18, 9)}" fill="${C.ink}" opacity="0.3"/>` +
    `<path d="${rrectD(cx - 19, cy - 9, 38, 18, 9)}" fill="${C.cream100}" stroke="${C.ink}" stroke-width="3"/>` +
    `<path d="${rrectD(cx - 7, cy - 9, 14, 18, 0)}" fill="${C.sunny500}"/><path d="${rrectD(cx - 19, cy - 9, 38, 18, 9)}" fill="none" stroke="${C.ink}" stroke-width="3"/>` +
    `<path d="${rrectD(cx - 14, cy - 6, 9, 3.6, 1.8)}" fill="${C.cream50}"/>`;
}
/** Centre marking, 312 x 312 px (56 mm). Calm, lilac on lilac, no text. */
export function centreLogo(c = 156) {
  return `<path d="${circleD(c, c, 140)}" fill="none" stroke="${C.lilac100}" stroke-width="10" opacity="0.7"/>` +
    `<path d="${circleD(c, c, 116)}" fill="none" stroke="${C.lilac100}" stroke-width="5" stroke-dasharray="16 14" opacity="0.6"/>` +
    `<path d="${circleD(c, c, 86)}" fill="${C.lilac100}" opacity="0.38"/>` +
    `<path d="${starD(c, c, 62, 20, 4)}" fill="${C.lilac100}" opacity="0.7"/>` +
    `<path d="${circleD(c, c, 14)}" fill="${C.lilac300}"/>`;
}
/** Spawn spot, 96 x 96 px: dashed car-sized ring. */
export const spawnSpot = (c = 48) => `<path d="${circleD(c, c, 39)}" fill="${C.lilac100}" opacity="0.3"/><path d="${circleD(c, c, 39)}" fill="none" stroke="${C.lilac100}" stroke-width="4" stroke-dasharray="10 9" stroke-linecap="round"/>`;
/** Overtime shrink chevron, 48 x 44 px, points DOWN (= inward for the top edge; rotate for other edges). */
export function shrinkChevron(bright = true) {
  const d = 'M10 10L24 22L38 10M10 24L24 36L38 24';
  return `<path d="${d}" fill="none" stroke="${C.ink}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path d="${d}" fill="none" stroke="${bright ? C.sunny300 : C.sunny700}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>`;
}
/** Dashed "next edge" line tile, 39 x 12 px, line centre at y = 6. Tiles along the future knockout line. */
export const shrinkLineTile = () => `<path d="${rrectD(4, 1.5, 22, 9, 4.5)}" fill="${C.sunny300}" stroke="${C.ink}" stroke-width="2.5"/>`;

// ---------------- arena composition (previews and mocks) ----------------
export const GAP = 45; // 8 mm between screens
export function worldLayout(n) { const w = n * 390 + (n - 1) * GAP; return { w, h: 844, phones: Array.from({ length: n }, (_, i) => i * (390 + GAP)) }; }
export function arenaRect(w, h = 844, shrink = 0) { const i = ARENA.inset; return { x0: i.left + shrink, y0: i.top + shrink, x1: w - i.right - shrink, y1: h - i.bottom - shrink, R: ARENA.R }; }

/** Every light / pad position along the lip for a rect (used by mocks; the engine computes the same). */
export function lipPositions(rc, step = ARENA.lightStep) {
  const { x0, y0, x1, y1, R } = rc, d = 9, out = [];
  const run = (len, f) => { const n = Math.max(1, Math.round(len / step)); for (let k = 0; k <= n; k++) out.push(f((len * k) / n)); };
  run(x1 - x0 - 2 * R, (u) => [x0 + R + u, y0 - d]); run(x1 - x0 - 2 * R, (u) => [x0 + R + u, y1 + d]);
  run(y1 - y0 - 2 * R, (u) => [x0 - d, y0 + R + u]); run(y1 - y0 - 2 * R, (u) => [x1 + d, y0 + R + u]);
  for (const [cx, cy, a] of [[x0 + R, y0 + R, 225], [x1 - R, y0 + R, 315], [x1 - R, y1 - R, 45], [x0 + R, y1 - R, 135]]) { const rr = (a * Math.PI) / 180; out.push([cx + Math.cos(rr) * (R + d), cy + Math.sin(rr) * (R + d)]); }
  return out;
}

/** Whole arena (void, floor, markings, rim, lights) for a world w x h. opts.shrink: px the rim moved in (overtime). */
export function arenaWorld(w, h = 844, { shrink = 0, next = 0, lightsOn = true } = {}) {
  const rc = arenaRect(w, h, shrink), { x0, y0, x1, y1, R } = rc, T = FLOOR_TILE;
  const ids = { f: uid('af'), v: uid('av'), t: uid('at'), c: uid('ac'), cl: uid('acl') };
  const tiles = (id, x, y, W, H) => { let s = ''; for (let ty = Math.floor(y / T) * T; ty < y + H; ty += T) for (let tx = Math.floor(x / T) * T; tx < x + W; tx += T) s += `<use href="#${id}" x="${tx}" y="${ty}"/>`; return s; };
  const defs = `<defs><g id="${ids.f}">${floorTile()}</g><g id="${ids.v}">${voidTile()}</g><g id="${ids.t}">${rimTop()}</g><g id="${ids.c}">${rimCornerTL()}</g></defs>`;
  const floorClip = `<clipPath id="${ids.cl}"><path d="${rrectD(x0, y0, x1 - x0, y1 - y0, R)}"/></clipPath>`;
  const W = ARENA.KERB, O = ARENA.OUT;
  const run = (len, place1) => { let s = ''; for (let u = 0; u < len; u += W) s += place1(u); return s; };
  const lenX = x1 - x0 - 2 * R, lenY = y1 - y0 - 2 * R, cid = uid('rc');
  const clipRect = (x, y, ww, hh) => { const id = uid('rr'); return [`<clipPath id="${id}"><rect x="${r2(x)}" y="${r2(y)}" width="${r2(ww)}" height="${r2(hh)}"/></clipPath>`, id]; };
  const [ct, it] = clipRect(x0 + R, y0 - O, lenX, RIM_T), [cb, ib] = clipRect(x0 + R, y1 - ARENA.IN, lenX, RIM_T);
  const [cL, iL] = clipRect(x0 - O, y0 + R, RIM_T, lenY), [cR, iR] = clipRect(x1 - ARENA.IN, y0 + R, RIM_T, lenY);
  const rim = ct + cb + cL + cR +
    `<g clip-path="url(#${it})">${run(lenX, (u) => `<use href="#${ids.t}" x="${r2(x0 + R + u)}" y="${r2(y0 - O)}"/>`)}</g>` +
    `<g clip-path="url(#${ib})">${run(lenX, (u) => `<g transform="translate(${r2(x0 + R + u + W)} ${r2(y1 + O)}) rotate(180)"><use href="#${ids.t}"/></g>`)}</g>` +
    `<g clip-path="url(#${iL})">${run(lenY, (u) => `<g transform="translate(${r2(x0 - O)} ${r2(y0 + R + u + W)}) rotate(-90)"><use href="#${ids.t}"/></g>`)}</g>` +
    `<g clip-path="url(#${iR})">${run(lenY, (u) => `<g transform="translate(${r2(x1 + O)} ${r2(y0 + R + u)}) rotate(90)"><use href="#${ids.t}"/></g>`)}</g>` +
    `<use href="#${ids.c}" x="${x0 - O}" y="${y0 - O}"/>` +
    `<g transform="translate(${x1 + O} ${y0 - O}) rotate(90)"><use href="#${ids.c}"/></g>` +
    `<g transform="translate(${x1 + O} ${y1 + O}) rotate(180)"><use href="#${ids.c}"/></g>` +
    `<g transform="translate(${x0 - O} ${y1 + O}) rotate(270)"><use href="#${ids.c}"/></g>`;
  const lights = lipPositions(rc).map(([x, y], i) => `<g transform="translate(${r2(x - 12)} ${r2(y - 12)})">${rimLight(lightsOn ? i % 2 === 0 : i % 2 === 1)}</g>`).join('');
  const pads = [[x0 + R + lenX / 2, y0 - 9, 0], [x0 + R + lenX / 2, y1 + 9, 0], [x0 - 9, (y0 + y1) / 2, 90], [x1 + 9, (y0 + y1) / 2, 90]]
    .map(([x, y, a]) => `<g transform="translate(${r2(x)} ${r2(y)}) rotate(${a}) translate(-22 -13)">${rimPad()}</g>`).join('');
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const nextLine = next ? (() => { const n = arenaRect(w, h, shrink + next); return `<path d="${rrectD(n.x0, n.y0, n.x1 - n.x0, n.y1 - n.y0, n.R)}" fill="none" stroke="${C.ink}" stroke-width="10" stroke-dasharray="22 17" stroke-linecap="round"/><path d="${rrectD(n.x0, n.y0, n.x1 - n.x0, n.y1 - n.y0, n.R)}" fill="none" stroke="${C.sunny300}" stroke-width="5" stroke-dasharray="22 17" stroke-linecap="round"/>` +
    `<path d="${rrectD(x0, y0, x1 - x0, y1 - y0, R)}${rrectD(n.x0, n.y0, n.x1 - n.x0, n.y1 - n.y0, n.R)}" fill="${C.grape900}" fill-rule="evenodd" opacity="0.35"/>` +
    [[cx - 200, n.y0 + 6, 0], [cx + 200, n.y0 + 6, 0], [cx, n.y1 - 50, 180], [n.x0 + 6, cy, -90], [n.x1 - 6, cy, 90]].map(([x, y, a]) => `<g transform="translate(${r2(x)} ${r2(y)}) rotate(${a}) translate(-24 0)">${shrinkChevron(true)}</g>`).join(''); })() : '';
  return defs + floorClip + tiles(ids.v, 0, 0, w, h) +
    `<g clip-path="url(#${ids.cl})">${tiles(ids.f, x0, y0, x1 - x0, y1 - y0)}` +
    `<g transform="translate(${r2(cx - 156)} ${r2(cy - 156)})">${centreLogo()}</g>` + `</g>` + nextLine + rim + pads + lights;
}

// ======================= FX sprites (1x px, centred in their cell) =======================
/** Impact burst, 3 strengths: small 72, medium 104, big 144 px cells. t: 0..1 */
export const IMPACT = { small: { cell: 72, s: 0.5, rays: 6 }, medium: { cell: 104, s: 0.75, rays: 8 }, big: { cell: 144, s: 1.05, rays: 10 } };
export function impactBurst(cx, cy, t, strength = 'medium') {
  const { s, rays: n } = IMPACT[strength], k = 0.55 + t * 0.75, fade = t > 0.7 ? 1 - (t - 0.7) * 3.2 : 1;
  const rays = Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU + 0.3, r0 = (16 + t * 22) * s, r1 = (30 + t * 36) * s * (i % 2 ? 0.72 : 1); return `M${r2(cx + Math.cos(a) * r0)} ${r2(cy + Math.sin(a) * r0)}L${r2(cx + Math.cos(a) * r1)} ${r2(cy + Math.sin(a) * r1)}`; }).join('');
  const bits = strength === 'small' ? '' : [0, 1, 2, ...(strength === 'big' ? [3, 4] : [])].map((i) => { const a = (i / (strength === 'big' ? 5 : 3)) * TAU + 0.9, d = (22 + t * 34) * s; return pstarPx(cx + Math.cos(a) * d, cy + Math.sin(a) * d, (5 + (i % 2) * 2) * s * (1.1 - t * 0.4), i % 2 ? C.cream50 : C.sunny300); }).join('');
  return `<g opacity="${r2(Math.max(0, fade))}"><path d="${rays}" stroke="${C.ink}" stroke-width="${r2(9 * s)}" stroke-linecap="round"/><path d="${rays}" stroke="${C.sunny300}" stroke-width="${r2(4 * s)}" stroke-linecap="round"/>` +
    (t < 0.65 ? `<path d="${starD(cx, cy, 26 * k * s, 12 * k * s, strength === 'big' ? 6 : 5, -90)}" fill="${C.sunny500}" stroke="${C.ink}" stroke-width="${r2(Math.max(2.5, 4 * s))}" stroke-linejoin="round"/><path d="${starD(cx, cy, 12 * k * s, 6 * k * s, strength === 'big' ? 6 : 5, -90)}" fill="${C.cream50}"/>` : '') + bits + `</g>`;
}
const pstarPx = (x, y, r, fill) => `<path d="${starD(x, y, r, r * 0.45, 4)}" fill="${fill}" stroke="${C.ink}" stroke-width="${r2(Math.max(1.8, r * 0.3))}" stroke-linejoin="round"/>`;
/** Dust puff (floor), 96 px cell. */
export function dustPuff(cx, cy, t) {
  return [[-1, 0.2], [1, -0.1], [0.1, -0.9], [-0.4, 0.9]].map(([dx, dy], i) => { const r = (9 - i) * (0.6 + t * 0.7); return `<path d="${circleD(cx + dx * (8 + t * 24), cy + dy * (6 + t * 16), r)}" fill="${C.cream50}" stroke="${C.grape300}" stroke-width="3" opacity="${r2(1 - t * 0.75)}"/>`; }).join('');
}
/** Skid mark decals (ink 18%): straight 78 x 60 px, curve 78 x 78 px. Two streaks 48 px apart (the wheel track). */
export const skidStraight = () => [6, 54].map((y) => `<path d="${rrectD(2, y - 3.5, 74, 7, 3.5)}" fill="${C.ink}" opacity="0.18"/>`).join('');
export const skidCurve = () => [15, 63].map((r) => `<path d="M${78 - r} 78Q${78 - r} ${78 - r} 78 ${78 - r}" fill="none" stroke="${C.ink}" stroke-width="7" stroke-linecap="round" opacity="0.18"/>`).join('');
/** Knockout burst (no text), 192 px cell. t: 0..1 */
export function koBurst(cx, cy, t) {
  const k = 0.5 + Math.min(1, t * 2) * 0.6, fade = t > 0.75 ? 1 - (t - 0.75) * 4 : 1, rot = t * 20;
  return `<g opacity="${r2(fade)}">` +
    `<path d="${starD(cx, cy, 88 * k, 58 * k, 12, -90 + rot)}" fill="${C.sunny700}" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round"/>` +
    `<path d="${starD(cx, cy - 3, 80 * k, 52 * k, 12, -90 + rot)}" fill="${C.sunny500}" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round"/>` +
    `<path d="${circleD(cx, cy - 3, 44 * k)}" fill="${C.sunny300}"/>` +
    `<path d="${ellipseD(cx - 30 * k, cy - 34 * k, 10 * k, 5 * k, -35)}" fill="${C.cream50}"/>` +
    [0, 1, 2, 3, 4, 5].map((i) => { const a = (i / 6) * TAU + 0.5, d = (70 + t * 22) * k; return pstarPx(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 7, i % 2 ? C.cream50 : C.sunny300); }).join('') + `</g>`;
}
/** Fall poof (cream clouds), 128 px cell. */
export function fallPoof(cx, cy, t) {
  return Array.from({ length: 7 }, (_, i) => { const a = (i / 7) * TAU + 0.3, d = 6 + t * 30, r = (11 + (i % 3) * 3) * (1 - t * 0.45); return `<path d="${circleD(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r)}" fill="${C.cream50}" stroke="${C.grape300}" stroke-width="3" opacity="${r2(1 - t * 0.6)}"/>`; }).join('') +
    (t < 0.5 ? `<path d="${circleD(cx, cy, 18 * (1 - t))}" fill="${C.cream50}" stroke="${C.grape300}" stroke-width="3"/>` : '');
}
/** Spawn sparkle ring, 156 px cell (same as the car cell). */
export function spawnSparkle(cx, cy, t) {
  const ring = `<path d="${circleD(cx, cy, 20 + t * 46)}" fill="none" stroke="${C.cream50}" stroke-width="${r2(6 * (1 - t) + 1)}" opacity="${r2(1 - t)}"/>`;
  return ring + [0, 1, 2, 3, 4, 5].map((i) => { const a = (i / 6) * TAU + t * 1.2, d = 26 + t * 34, s = Math.sin(Math.min(1, t * 1.2 + (i % 2) * 0.15) * Math.PI); return s > 0.05 ? pstarPx(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 4 + 6 * s, i % 2 ? C.cream50 : C.sunny300) : ''; }).join('');
}
/** Confetti burst for victory, 192 px cell, all four car colours plus sunny. */
export function confettiBurst(cx, cy, t) {
  const cols = [C.sunny500, CARS.red.base, CARS.blue.base, C.cream50, CARS.green.base, CARS.orange.base, C.sunny300];
  return Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * TAU + (i % 3) * 0.2, sp = 50 + (i % 4) * 14, x = cx + Math.cos(a) * sp * t, y = cy + Math.sin(a) * sp * t + 40 * t * t, c = cols[i % cols.length], rot = i * 40 + t * 300;
    const op = t > 0.8 ? 1 - (t - 0.8) * 5 : 1;
    return i % 3 === 0 ? `<path d="${circleD(x, y, 4.5)}" fill="${c}" stroke="${C.ink}" stroke-width="2.2" opacity="${r2(op)}"/>`
      : `<path d="${rrectD(x - 6, y - 3.5, 12, 7, 3)}" transform="rotate(${r2(rot)} ${r2(x)} ${r2(y)})" fill="${c}" stroke="${C.ink}" stroke-width="2.2" opacity="${r2(op)}"/>`;
  }).join('');
}
/** Static confetti tile (512 x 512) with all car colours. */
export function confettiTile(w = 512, h = 512, n = 44, seed = 5) {
  let r = seed; const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
  const cols = [C.sunny500, C.sunny300, C.cream50, CARS.red.base, CARS.blue.base, CARS.green.base, CARS.orange.base];
  return Array.from({ length: n }, (_, i) => { const x = rnd() * w, y = rnd() * h, c = cols[i % cols.length], rot = rnd() * 180; return i % 3 === 0 ? `<path d="${circleD(x, y, 6 + rnd() * 3)}" fill="${c}" stroke="${C.ink}" stroke-width="3"/>` : `<path d="${rrectD(x - 9, y - 5, 18, 10, 4)}" transform="rotate(${r2(rot)} ${r2(x)} ${r2(y)})" fill="${c}" stroke="${C.ink}" stroke-width="3"/>`; }).join('');
}
export { CARS, CAR_ORDER };
