// Ghost Chase world art: scale constants, the ghost animation set, obstacles, environment and seam markers.
// One scale for the whole set: 1x = 390 px per 70 mm phone = 5.571 px/mm (CSS px at 390 px width).
// Obstacles and environment are drawn in millimetres with the origin at their anchor.
import { C, RAMP } from './tokens.mjs';
import { uid, ellipseD, circleD, rrectD, starD, r2, place } from './lib.mjs';
import { ghost, G, GHOST_SIL } from './ghost.mjs';
import { puff } from './gameart.mjs';
import { displayText } from './text.mjs';

export const PXMM = 390 / 70;
export const GHOST_H_MM = 11;
/** px per rig unit at 1x */
export const GK = (GHOST_H_MM * PXMM) / GHOST_SIL;
export const UNIT_MM = GHOST_H_MM / GHOST_SIL;
export const O = r2(G.ow * UNIT_MM); // ink outline, mm (same physical width as the ghost's)
export const FLOOR_MM = 18;
export const PH = { w: 390, h: 844, floorH: 100 };
export const FLOOR_Y = PH.h - PH.floorH;
/** Height of the slide pose and the bottom edge of every overhead obstacle (mm above the ground line). */
export const SLIDE_H_MM = 6.05, OVERHEAD_BOTTOM_MM = 8;

/** Ghost with its anchor (ground point under the body) at (x, y) px; s = size multiple of the 1x in-game size. */
export const ghostAt = (o, x, y, s = 1) => place(ghost(o), 120, 120, x - G.ax * GK * s, y - G.ground * GK * s, 120 * GK * s);

// ======================= ANIMATIONS =======================
export const CELL = 128, ANCHOR = { x: 64, y: 120 }, COLS = 8;
const TAU = Math.PI * 2;
const run = Array.from({ length: 8 }, (_, i) => {
  const ph = (i / 8) * TAU, s = Math.sin(ph);
  return { expr: 'grin', arms: i % 4 < 2 ? 'run' : 'run2', lift: 4 + 3 * s, sx: 1 - 0.035 * s, sy: 1 + 0.035 * s, lean: 0.1 + 0.025 * Math.cos(ph), phase: -ph * 1.0, wave: 2.6, tail: 1.6 * Math.cos(ph) };
});
export const ANIMS = {
  run: { fps: 12, loop: true, frames: run },
  jump: { fps: 12, loop: false, frames: [
    { expr: 'grin', arms: 'down', sx: 1.16, sy: 0.84, lean: 0.06, tail: -1 },
    { expr: 'whee', arms: 'up', sx: 0.86, sy: 1.16, lean: 0.04, lift: 2, tail: -4, phase: 1 },
    { expr: 'whee', arms: 'up', sx: 0.9, sy: 1.1, lift: 4, tail: -3, phase: 2 },
    { expr: 'whee', arms: 'cheer', sx: 1, sy: 1.02, lift: 5, tail: -1, phase: 3 },
  ] },
  fall: { fps: 10, loop: true, frames: [
    { expr: 'oops', arms: 'up', sx: 0.97, sy: 1.04, tail: 2, phase: 0 },
    { expr: 'oops', arms: 'up', sx: 0.94, sy: 1.07, tail: 4, phase: 1.6 },
    { expr: 'oops', arms: 'cheer', sx: 0.92, sy: 1.1, tail: 5, phase: 3.2 },
  ] },
  land: { fps: 15, loop: false, frames: [
    { expr: 'squint', arms: 'down', sx: 1.24, sy: 0.78, tail: -1, fx: 'dust' },
    { expr: 'happy', arms: 'none', sx: 0.94, sy: 1.06, lift: 1, phase: 1 },
    { expr: 'grin', arms: 'none', sx: 1.02, sy: 0.99, phase: 2 },
  ] },
  slide: { fps: 12, loop: true, frames: [
    { expr: 'cheeky', arms: 'none', sx: 1.4, sy: 0.62, lean: 0.06, phase: 0, wave: 1.4, fx: 'lines0' },
    { expr: 'cheeky', arms: 'none', sx: 1.55, sy: 0.55, lean: 0.06, phase: 1.6, wave: 1.6, fx: 'lines1' },
    { expr: 'cheeky', arms: 'none', sx: 1.55, sy: 0.56, lean: 0.07, phase: 3.2, wave: 1.6, fx: 'lines2' },
    { expr: 'cheeky', arms: 'none', sx: 1.55, sy: 0.55, lean: 0.06, phase: 4.8, wave: 1.6, fx: 'lines1' },
  ] },
  hit: { fps: 12, loop: false, frames: [
    { expr: 'shock', arms: 'flail', sx: 0.8, sy: 1.1, lean: -0.12, fx: 'impact' },
    { expr: 'dazed', arms: 'flail', rot: -14, lean: -0.08, lift: 6, fx: 'stars0' },
    { expr: 'dazed', arms: 'down', rot: 8, lift: 3, fx: 'stars1' },
    { expr: 'dazed', arms: 'down', rot: -4, sx: 1.06, sy: 0.95, fx: 'stars2' },
  ] },
  death: { fps: 10, loop: false, frames: [
    { expr: 'ko', arms: 'flail', sx: 1.2, sy: 0.82 },
    { expr: 'ko', arms: 'up', sx: 0.9, sy: 1.1, lift: 24, rot: -40 },
    { expr: 'ko', arms: 'up', lift: 38, rot: -150 },
    { expr: 'ko', arms: 'up', lift: 42, rot: -250, sx: 0.8, sy: 0.8, fade: 0.8 },
    { expr: 'ko', arms: 'none', lift: 42, rot: -320, sx: 0.55, sy: 0.55, fade: 0.4, fx: 'puff0' },
    { hidden: true, fx: 'puff1' },
  ] },
  celebrate: { fps: 10, loop: true, frames: [
    { expr: 'happy', arms: 'down', sx: 1.15, sy: 0.86 },
    { expr: 'joy', arms: 'cheer', sx: 0.9, sy: 1.12, lift: 6, phase: 1 },
    { expr: 'joy', arms: 'cheer', sx: 0.96, sy: 1.05, lift: 14, rot: 6, phase: 2 },
    { expr: 'joy', arms: 'up', lift: 16, rot: -4, phase: 3, fx: 'sparkle' },
    { expr: 'joy', arms: 'cheer', sx: 0.94, sy: 1.07, lift: 8, phase: 4 },
    { expr: 'happy', arms: 'down', sx: 1.12, sy: 0.88, phase: 5 },
  ] },
};
export const ANIM_ORDER = Object.keys(ANIMS);
/** Frame indices into the atlas (row-major, one animation per row, COLS columns). */
export const ATLAS_FRAMES = Object.fromEntries(ANIM_ORDER.map((k, row) => [k, ANIMS[k].frames.map((_, i) => row * COLS + i)]));

const pstar = (x, y, r, fill = C.sunny300) => `<path d="${starD(x, y, r, r * 0.42, 4)}" fill="${fill}" stroke="${C.ink}" stroke-width="${r2(Math.max(1.4, r * 0.3))}" stroke-linejoin="round"/>`;
/** Cell-space FX (1x px, cell 128, anchor 64,120). k scales with the cell. */
function cellFx(name, k = 1) {
  const X = (v) => r2(v * k);
  const top = 59;
  switch (name) {
    case 'dust': return puff(X(64), X(119), 0.35, 0.32 * k);
    case 'lines0': case 'lines1': case 'lines2': {
      const off = { lines0: 6, lines1: 3, lines2: 1 }[name]; // stays >= 3 px inside the cell (no bleed into the next frame)
      const L = [[84, 10, 22], [93, 2, 24], [102, 0, 14]].map(([y, x0, len]) => `M${X(x0 + off + 4)} ${X(y)}L${X(x0 + off + 4 + len)} ${X(y)}`).join('');
      return `<path d="${L}" stroke="${C.ink}" stroke-width="${X(5.6)}" stroke-linecap="round"/><path d="${L}" stroke="${C.cream50}" stroke-width="${X(2.4)}" stroke-linecap="round"/>`;
    }
    case 'impact': return `<path d="${starD(X(104), X(92), X(10), X(4.4), 5, -90)}" fill="${C.sunny500}" stroke="${C.ink}" stroke-width="${X(2)}" stroke-linejoin="round"/><path d="${starD(X(104), X(92), X(4.2), X(2), 5, -90)}" fill="${C.cream50}"/>`;
    case 'stars0': case 'stars1': case 'stars2': {
      const a0 = { stars0: 0, stars1: 2.1, stars2: 4.2 }[name];
      return [0, 1, 2].map((i) => { const a = a0 + (i * TAU) / 3; return pstar(X(66 + Math.cos(a) * 22), X(top - 2 + Math.sin(a) * 6), X(i === 0 ? 5.5 : 4.2), i === 1 ? C.cream50 : C.sunny300); }).join('');
    }
    case 'puff0': return puff(X(64), X(52), 0.25, 0.42 * k);
    case 'puff1': return puff(X(64), X(48), 0.85, 0.5 * k) + pstar(X(84), X(30), X(5)) + pstar(X(44), X(38), X(3.6), C.cream50);
    case 'sparkle': return pstar(X(26), X(44), X(6)) + pstar(X(104), X(34), X(4.5), C.cream50);
    default: return '';
  }
}
/** One animation frame inside a cell of size CELL*k. */
export function ghostCell(f, k = 1) {
  const g = f.hidden ? '' : ghostAt(f, ANCHOR.x * k, ANCHOR.y * k, k);
  const fx = f.fx ? cellFx(f.fx, k) : '';
  const behind = f.fx && f.fx.startsWith('lines');
  return behind ? fx + g : g + fx;
}

// ======================= SHARED DRAWING HELPERS (mm) =======================
const outline = (ds, w = O) => `<g fill="${C.ink}" stroke="${C.ink}" stroke-width="${r2(w * 2)}" stroke-linejoin="round" stroke-linecap="round">${ds.map((d) => `<path d="${d}"/>`).join('')}</g>`;
function cel(d, base, layers = []) {
  const id = uid('ob');
  return `<clipPath id="${id}"><path d="${d}"/></clipPath><path d="${d}" fill="${base}"/><g clip-path="url(#${id})">` +
    layers.map(([ld, f, op]) => `<path d="${ld}" fill="${f}"${op ? ` opacity="${op}"` : ''}/>`).join('') + `</g>`;
}
const line = (d, w, col = C.ink, op) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${r2(w)}" stroke-linecap="round" stroke-linejoin="round"${op ? ` opacity="${op}"` : ''}/>`;
/** Chunky stroked limb: ink edge, base, light ridge on the upper-left. */
const limb = (d, w, base, light) => line(d, w + O * 2, C.ink) + line(d, w, base) + (light ? `<g transform="translate(${r2(-w * 0.18)} ${r2(-w * 0.22)})">${line(d, w * 0.32, light)}</g>` : '');
const contact = (rx) => `<path d="${ellipseD(0, 0.12, rx, 0.62)}" fill="${C.ink}" opacity="0.18"/>`;
const gloss = (x, y, rx, ry, rot = -40) => `<path d="${ellipseD(x, y, rx, ry, rot)}" fill="${C.cream50}"/>`;
const eyes = (pts, rx, ry) => pts.map(([x, y]) => `<path d="${ellipseD(x, y, rx, ry)}" fill="${C.ink}"/><path d="${circleD(x - rx * 0.3, y - ry * 0.35, rx * 0.42)}" fill="${C.cream50}"/>`).join('');

/** Rope hanging line from y0 (above) to y1, at x. */
// Hang lines repeat every HANG_TILE_MM, so the tile sprites continue them seamlessly above any sprite top.
export const HANG_TILE_MM = 7;
const ROPE_STEP = HANG_TILE_MM / 6, VINE_STEP = HANG_TILE_MM / 2;
/** Rope / thread hanging line from y0 (above) to y1 at x. Start y0 on a whole tile above the sprite top. */
export function rope(x, y0, y1, w = 0.8) {
  const d = `M${x} ${y0}L${x} ${y1}`;
  let ticks = '';
  for (let y = y0 + ROPE_STEP / 2; y < y1 - 0.2; y += ROPE_STEP) ticks += `M${r2(x - w * 0.4)} ${r2(y - w * 0.3)}L${r2(x + w * 0.4)} ${r2(y + w * 0.3)}`;
  return line(d, w + O * 2) + line(d, w, C.cream300) + line(ticks, Math.min(0.22, w * 0.4), C.sand700);
}
/** Vine hanging line (branch). */
export function vine(x, y0, y1, w = 0.9) {
  let d = `M${x} ${y0}`;
  for (let y = y0; y < y1 - 0.01; y += VINE_STEP) { const e = Math.min(y1, y + VINE_STEP); d += `Q${r2(x + 0.7)} ${r2((y + e) / 2)} ${x} ${r2(e)}`; }
  return limb(d, w, C.grape700, C.grape500);
}
export const THREAD_W = 0.5;
const leaf = (x, y, rx, ry, rot) => [ellipseD(x, y, rx, ry, rot), rot];

// ======================= OBSTACLES =======================
// Each returns { body (mm, origin = anchor), bbox [x0, y0, x1, y1] mm, kind, heightMm, hit, hang }.
// Ground obstacles: anchor = ground contact centre. Overhead: anchor = bottom-centre of the hazard,
// to be placed OVERHEAD_BOTTOM_MM above the ground line; the hang line continues above the sprite.
function tombstone() {
  const H = 8, t = -H + O;
  const S = `M-3.1 0L-3.1 -5.1C-3.1 ${t + 1.1} -1.8 ${t} 0 ${t}C1.8 ${t} 3.1 ${t + 1.1} 3.1 -5.1L3.1 0Z`;
  const mound = ellipseD(0, -0.05, 4.1, 0.75);
  return {
    body: contact(4.6) + outline([S, mound]) +
      cel(S, C.sand500, [[rrectD(-3.3, -9, 1.25, 9.2, 0.5), C.cream300], [rrectD(1.85, -9, 2, 9.2, 0.5), C.sand700], [ellipseD(-1.3, t + 0.9, 1.9, 0.9, -20), C.cream300]]) +
      line('M-1.5 -5L1.5 -5M-1.05 -3.75L1.05 -3.75', 0.5, C.sand700) + line(`M1.4 ${t + 0.5}L0.7 ${t + 1.4}L1.25 ${t + 2.1}`, 0.3, C.sand700) +
      gloss(-1.95, t + 1.35, 0.55, 0.3, -55) +
      cel(mound, C.sand700, [[ellipseD(-1.2, -0.5, 2.4, 0.4), C.sand500]]),
    bbox: [-4.6, -H, 4.6, 0.8], kind: 'ground', heightMm: H, hit: { x0: -3.4, x1: 3.4, y0: 0, y1: H },
  };
}
function crate() {
  const H = 7, s = 3.5 - O;
  const S = rrectD(-s, -H + O, s * 2, H - O * 2 + O, 0.7);
  return {
    body: contact(4.2) + outline([S]) +
      cel(S, C.sunny700, [[rrectD(-4, -8, 8, 1.65, 0), C.sunny500], [rrectD(-4, -8, 1.45, 9, 0), C.sunny500], [rrectD(s - 1.2, -8, 2, 9, 0), RAMP.sunny.deep], [rrectD(-4, -1.25, 8, 2, 0), RAMP.sunny.deep]]) +
      `<path d="${rrectD(-2.1, -5.55, 4.2, 4.2, 0.4)}" fill="${C.sunny700}" stroke="${C.ink}" stroke-width="0.28"/>` +
      `<path d="M-2.1 -1.95L1.75 -5.55L2.1 -5.55L2.1 -5.15L-1.75 -1.35L-2.1 -1.35Z" fill="${C.sunny500}" stroke="${C.ink}" stroke-width="0.28" stroke-linejoin="round"/>` +
      [[-2.7, -6.2], [2.7, -6.2], [-2.7, -0.75], [2.7, -0.75]].map(([x, y]) => `<path d="${circleD(x, y, 0.24)}" fill="${C.ink}"/>`).join('') +
      gloss(-2.55, -6.25, 0.6, 0.28, -20),
    bbox: [-4.2, -H, 4.2, 0.8], kind: 'ground', heightMm: H, hit: { x0: -3.5, x1: 3.5, y0: 0, y1: H },
  };
}
function pumpkin() {
  const L = ellipseD(-2.15, -2.72, 2.05, 2.62), R = ellipseD(2.15, -2.72, 2.05, 2.62), M = ellipseD(0, -2.88, 2.3, 2.88 - O);
  const stem = 'M-0.45 -5.2L-0.5 -6.3Q-0.4 -6.75 0.2 -6.6L0.55 -5.2Z';
  const leafD = 'M0.4 -5.9C1.3 -7 2.6 -6.9 3 -6.2C2.2 -5.5 1.2 -5.4 0.4 -5.9Z';
  const lobe = (d, cx) => cel(d, C.sunny500, [[ellipseD(cx - 0.8, -3.9, 1.1, 1.3, -30), C.sunny300], [ellipseD(cx + 1.4, -1.2, 1.9, 1.6), C.sunny700]]);
  const H = 6.6 + O;
  return {
    body: contact(4.6) + outline([L, R, M, stem, leafD]) + cel(leafD, C.lime500, [[ellipseD(1.6, -5.4, 1.6, 0.5), C.lime700]]) +
      cel(stem, C.lime700, [[rrectD(-0.6, -6.8, 0.45, 2, 0.2), C.lime500]]) +
      lobe(L, -2.15) + lobe(R, 2.15) + lobe(M, 0) + `<path d="${M}" fill="none" stroke="${C.ink}" stroke-width="0.26"/>` +
      eyes([[-0.95, -3.35], [0.95, -3.35]], 0.48, 0.66) +
      `<path d="M-1.55 -2.05Q0 -1.3 1.55 -2.05Q1.2 -0.65 0 -0.65Q-1.2 -0.65 -1.55 -2.05Z" fill="${C.ink}"/><path d="M0.2 -1.72L0.85 -1.84L0.6 -1.25Z" fill="${C.sunny500}"/>` +
      gloss(-3.1, -3.6, 0.5, 0.28, -60),
    bbox: [-4.7, -H, 4.7, 0.8], kind: 'ground', heightMm: r2(H), hit: { x0: -4.2, x1: 4.2, y0: 0, y1: 5.8 },
  };
}
function hauntedTree() {
  const H = 12;
  const trunk = 'M-2.1 0C-1.6 -0.4 -1.2 -2.6 -1.05 -4.8C-1 -6.2 -1.05 -7 -0.85 -7.6L0.95 -7.6C1.05 -6.6 1.05 -5.2 1.2 -3.8C1.35 -2.2 1.7 -0.5 2.3 0Z';
  const br = [
    ['M-0.4 -6.9C-1.7 -7.9 -3 -8.5 -3.3 -10.5', 1.15], ['M0.4 -7.2C1.5 -8.1 2.8 -9.2 2.95 -10.8', 1.05],
    ['M0 -7.4C0 -9 0.6 -10.2 -0.15 -11.1', 0.95], ['M-2.2 -8.2C-3 -8.15 -3.7 -7.7 -3.85 -7.1', 0.7],
  ];
  const wood = C.sand700;
  return {
    body: contact(3.6) + outline([trunk]) + br.map(([d, w]) => line(d, w + O * 2)).join('') +
      br.map(([d, w]) => line(d, w, wood) + `<g transform="translate(-0.15 -0.15)">${line(d, w * 0.35, C.sand500)}</g>`).join('') +
      cel(trunk, wood, [[rrectD(-2.4, -9, 1.2, 9.2, 0.5), C.sand500], [rrectD(0.55, -9, 2.2, 9.2, 0.5), C.ink, 0.22]]) +
      `<path d="${ellipseD(-0.45, -4.85, 0.38, 0.58)}" fill="${C.ink}"/><path d="${ellipseD(0.6, -4.95, 0.36, 0.55)}" fill="${C.ink}"/>` +
      `<path d="${circleD(-0.4, -4.75, 0.16)}" fill="${C.sunny300}"/><path d="${circleD(0.64, -4.85, 0.15)}" fill="${C.sunny300}"/>` +
      `<path d="${ellipseD(0.1, -3.45, 0.42, 0.52)}" fill="${C.ink}"/>` + line('M-0.7 -1.6Q-0.2 -2 0.2 -1.5', 0.24, C.ink, 0.5),
    bbox: [-4.8, -H, 4.4, 0.8], kind: 'ground', heightMm: H, hit: { x0: -1.6, x1: 1.8, y0: 0, y1: H, note: 'trunk; branches are 8.6 mm wide from 7 mm up' },
  };
}
function mushroom() {
  const H = 9, t = -H + O;
  const stem = 'M-1.15 0C-0.95 -2 -1.05 -4 -0.75 -6L0.95 -6C1.2 -4 1.15 -2 1.4 0Z';
  const cap = `M-3.6 -5.5C-3.8 -7.5 -2 ${t} 0 ${t}C2 ${t} 3.8 -7.5 3.6 -5.5C2.4 -4.9 -2.4 -4.9 -3.6 -5.5Z`;
  const bStem = 'M2.25 0C2.3 -0.8 2.25 -1.4 2.35 -1.9L3.05 -1.9C3.1 -1.3 3.1 -0.7 3.2 0Z', bCap = 'M1.5 -1.75C1.5 -2.9 2.1 -3.3 2.7 -3.3C3.3 -3.3 3.9 -2.9 3.9 -1.75C3.1 -1.5 2.3 -1.5 1.5 -1.75Z';
  const capFill = (d) => cel(d, RAMP.sunny.deep, [[ellipseD(-1.4, -8.2, 2.4, 1.2, -15), C.sunny700], [ellipseD(1.6, -4.9, 3.6, 0.9), C.ink, 0.22]]);
  return {
    body: contact(4.4) + outline([stem, cap, bStem, bCap]) +
      cel(stem, C.cream100, [[rrectD(0.35, -7, 1.4, 7.2, 0.5), C.cream300]]) + cel(bStem, C.cream100, [[rrectD(2.8, -3, 0.6, 3, 0.2), C.cream300]]) +
      capFill(cap) + cel(bCap, RAMP.sunny.deep, [[ellipseD(2.3, -3, 0.9, 0.4), C.sunny700]]) +
      [[-1.9, -6.7, 0.55], [0.4, -7.75, 0.62], [2.1, -6.3, 0.48], [-0.5, -6.1, 0.35]].map(([x, y, r]) => `<path d="${circleD(x, y, r)}" fill="${C.cream50}"/>`).join('') +
      `<path d="${circleD(2.7, -2.75, 0.24)}" fill="${C.cream50}"/>` +
      eyes([[-0.4, -3.6], [0.55, -3.65]], 0.26, 0.36) + line('M-0.2 -2.75Q0.1 -2.5 0.4 -2.78', 0.2) +
      gloss(-2.3, -7.4, 0.55, 0.3, -45),
    bbox: [-4.4, -H, 4.4, 0.8], kind: 'ground', heightMm: H, hit: { x0: -3.6, x1: 3.6, y0: 0, y1: H },
  };
}

function hangingBranch() {
  const top = -24;
  const limbD = 'M-7.4 -9.4C-4.6 -11 -1.6 -11.4 0 -10.9C2.6 -10.3 5 -10.8 7.4 -9.2';
  const twigs = [['M-4.4 -10.5C-4.8 -9 -4.6 -7.6 -4.1 -6.4', 0.7], ['M1.2 -10.7C1.1 -8 0.7 -5.6 0.3 -3.3', 0.8], ['M5.2 -10C5.5 -8.6 5.4 -7.7 5.1 -6.8', 0.65]];
  const L = [[-4, -5.2, 0.8, 1.35, 12], [0.2, -1.7 - O, 0.9, 1.7, 6], [-0.9, -3.7, 0.7, 1.15, 40], [1.35, -3.9, 0.7, 1.15, -38], [5.05, -5.7, 0.75, 1.25, -8], [-7.1, -8.6, 0.7, 1.1, 30], [7.2, -8.3, 0.7, 1.1, -30]];
  // almond leaves with soft tips, rotated about their centre
  const leafD = (x, y, rx, ry, rot) => { const a = (rot * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), P = (u, v) => `${r2(x + u * c - v * s)} ${r2(y + u * s + v * c)}`;
    return `M${P(0, -ry)}C${P(rx * 1.25, -ry * 0.45)} ${P(rx * 1.1, ry * 0.6)} ${P(0, ry)}C${P(-rx * 1.1, ry * 0.6)} ${P(-rx * 1.25, -ry * 0.45)} ${P(0, -ry)}Z`; };
  const leaves = L.map(([x, y, rx, ry, rot]) => leafD(x, y, rx, ry, rot));
  return {
    body: vine(0, top - HANG_TILE_MM, -10.8) + twigs.map(([d, w]) => line(d, w + O * 2)).join('') + limb(limbD, 1.7, C.grape700, C.grape500) +
      twigs.map(([d, w]) => line(d, w, C.grape700)).join('') + outline(leaves) +
      leaves.map((d, i) => { const [x, y, rx, ry, rot] = L[i]; return cel(d, C.grape500, [[ellipseD(x - rx * 0.35, y - ry * 0.3, rx * 0.5, ry * 0.62, rot), C.grape300], [ellipseD(x + rx * 0.7, y + ry * 0.6, rx * 0.6, ry * 0.7, rot), C.grape700]]); }).join('') +
      `<path d="${circleD(-2.2, -10.95, 0.3)}" fill="${C.grape300}"/>`,
    bbox: [-8.4, top, 8.4, 0.5], kind: 'overhead', heightMm: 11.4, hang: [0], hit: { x0: -7.8, x1: 7.8, y0: 0, y1: 11.4, note: 'plus the vine above x=0' },
    hangLine: 'vine',
  };
}
function batWing(side, tx, ty) {
  const A = [side * 1.3, -4.5], B = [side * 1.6, -2.1], T = [side * tx, ty];
  const up = [(A[0] + T[0]) / 2, Math.min(A[1], T[1]) - 2.0];
  const P = (t) => [T[0] + (B[0] - T[0]) * t, T[1] + (B[1] - T[1]) * t];
  const dx = B[0] - T[0], dy = B[1] - T[1], len = Math.hypot(dx, dy);
  let n = [-dy / len, dx / len]; if (n[1] < 0) n = [-n[0], -n[1]]; // bulge downwards
  const pts = [T, P(1 / 3), P(2 / 3), B];
  let d = `M${r2(A[0])} ${r2(A[1])}Q${r2(up[0])} ${r2(up[1])} ${r2(T[0])} ${r2(T[1])}`;
  for (let i = 0; i < 3; i++) { const a = pts[i], b = pts[i + 1]; d += `Q${r2((a[0] + b[0]) / 2 + n[0] * 0.95)} ${r2((a[1] + b[1]) / 2 + n[1] * 0.95)} ${r2(b[0])} ${r2(b[1])}`; }
  return d + 'Z';
}
export const BAT_FRAMES = [[7.4, -9.2], [7.9, -5], [6.9, -2.1]];
function bat(frame = 0) {
  const [tx, ty] = BAT_FRAMES[frame];
  const body = ellipseD(0, -2.95, 2.3, 2.6 - O * 0.1);
  const earL = 'M-1.7 -4.6L-1.95 -6.9Q-1.85 -7.35 -1.45 -7.1L-0.45 -5.4Z', earR = 'M1.7 -4.6L1.95 -6.9Q1.85 -7.35 1.45 -7.1L0.45 -5.4Z';
  const wl = batWing(-1, tx, ty), wr = batWing(1, tx, ty);
  return {
    body: outline([wl, wr, earL, earR, body]) +
      cel(wl, C.grape700, [[ellipseD(-tx * 0.55, ty - 0.6, 3.2, 1.2, 0), C.grape500]]) + cel(wr, C.grape700, [[ellipseD(tx * 0.55, ty - 0.6, 3.2, 1.2, 0), C.grape500]]) +
      line(`M-1.5 -3.4L${r2(-tx * 0.62)} ${r2(ty * 0.75 - 0.6)}M1.5 -3.4L${r2(tx * 0.62)} ${r2(ty * 0.75 - 0.6)}`, 0.24, C.grape900) +
      cel(earL, C.grape500, []) + cel(earR, C.grape500, []) +
      cel(body, C.grape500, [[ellipseD(-0.9, -4.3, 1.4, 1), C.grape300], [ellipseD(1.3, -1, 2, 1.3), C.grape700]]) +
      `<path d="${ellipseD(-1.25, -2.55, 0.45, 0.25)}" fill="${C.grape300}"/><path d="${ellipseD(1.25, -2.55, 0.45, 0.25)}" fill="${C.grape300}"/>` + eyes([[-0.62, -3.4], [0.62, -3.4]], 0.5, 0.66) +
      `<path d="M-0.55 -2.25L-0.2 -2.25L-0.37 -1.75Z" fill="${C.cream50}" stroke="${C.cream50}" stroke-width="0.12" stroke-linejoin="round"/><path d="M0.2 -2.25L0.55 -2.25L0.37 -1.75Z" fill="${C.cream50}" stroke="${C.cream50}" stroke-width="0.12" stroke-linejoin="round"/>` +
      gloss(-1.35, -4.6, 0.42, 0.24, -40),
    bbox: [-9, -11.6, 9, 0.5], kind: 'overhead', heightMm: 5.9, hang: [], hit: { x0: -2.4, x1: 2.4, y0: 0, y1: 5.9, note: 'body; wings add ±7.9 mm wide, never below the bottom edge' },
    hangLine: 'none (flies)',
  };
}
function spiderWeb() {
  const top = -22, cy = -7.6, R = 5;
  const spokes = Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * TAU + Math.PI / 8; return [Math.cos(a), Math.sin(a)]; });
  const ring = (r) => spokes.map(([c, s], i) => { const [c2, s2] = spokes[(i + 1) % 8]; const m = r * 0.86; const mc = (c + c2) / 2, ms = (s + s2) / 2; return `${i ? '' : `M${r2(c * r)} ${r2(cy + s * r)}`}Q${r2(mc * m)} ${r2(cy + ms * m)} ${r2(c2 * r)} ${r2(cy + s2 * r)}`; }).join('');
  const web = spokes.map(([c, s]) => `M0 ${cy}L${r2(c * R)} ${r2(cy + s * R)}`).join('') + ring(R) + ring(3.4) + ring(1.8);
  const sb = circleD(0, -1.6 - O * 0.4, 1.45), legs = [-1, 1].flatMap((sd) => [`M${sd * 1.1} -2.3C${sd * 2.1} -2.9 ${sd * 2.6} -2.4 ${sd * 2.8} -1.7`, `M${sd * 1.2} -1.5C${sd * 2.2} -1.4 ${sd * 2.6} -0.9 ${sd * 2.7} -0.4`, `M${sd * 1.0} -0.9C${sd * 1.6} -0.4 ${sd * 1.8} -0.1 ${sd * 1.85} 0.05`]).join('');
  return {
    body: rope(0, top - HANG_TILE_MM, cy - 0.2, THREAD_W) + `<path d="${ellipseD(0, cy, R * 0.98, R * 0.98)}" fill="${C.lilac100}" opacity="0.28"/>` +
      line(web, 0.42 + 0.5, C.ink) + line(web, 0.42, C.lilac100) +
      line(`M0 ${cy + R}L0 -2.6`, 0.3 + 0.5, C.ink) + line(`M0 ${cy + R}L0 -2.6`, 0.3, C.lilac100) +
      line(legs, 0.55 + O * 2) + line(legs, 0.55, C.grape700) + outline([sb]) +
      cel(sb, C.grape700, [[ellipseD(-0.55, -2.3, 0.85, 0.6, -30), C.grape500]]) +
      [-0.48, 0.48].map((x) => `<path d="${circleD(x, -1.75, 0.36)}" fill="${C.cream50}"/><path d="${circleD(x + 0.06, -1.68, 0.19)}" fill="${C.ink}"/>`).join('') +
      gloss(-0.75, -2.55, 0.28, 0.16),
    bbox: [-6, top, 6, 0.5], kind: 'overhead', heightMm: 12.9, hang: [0], hit: { x0: -5.3, x1: 5.3, y0: 0, y1: 12.9, note: 'plus the thread above x=0' },
    hangLine: 'rope (thin thread)',
  };
}
function beam() {
  const top = -16, h = 3.6, w = 24;
  const S = rrectD(-w / 2 + O, -h + O, w - O * 2, h - O * 2 + O * 0, 0.8);
  const band = (x) => rrectD(x - 0.85, -h - 0.25, 1.7, h + 0.5 - O, 0.5);
  return {
    body: rope(-9, top - HANG_TILE_MM, -h) + rope(9, top - HANG_TILE_MM, -h) + outline([S, band(-9), band(9)]) +
      cel(S, C.grape700, [[rrectD(-13, -5, 26, 1.95, 0), C.grape500], [rrectD(-13, -1.05, 26, 2, 0), C.grape900]]) +
      line('M-10.5 -1.95C-7 -2.25 -4 -1.75 -1 -2.1M2 -2.05C5 -1.8 7.5 -2.3 10.3 -1.95', 0.26, C.grape900) +
      [-9, 9].map((x) => cel(band(x), C.cream300, [[rrectD(x - 1, -5, 0.75, 6, 0.2), C.cream100]]) + line(`M${x - 0.85} ${-h + 0.9}L${x + 0.85} ${-h + 0.5}M${x - 0.85} ${-h + 2}L${x + 0.85} ${-h + 1.6}`, 0.22, C.sand700)).join('') +
      [-4.5, 4.5].map((x) => `<path d="${circleD(x, -1.75, 0.3)}" fill="${C.cream300}" stroke="${C.ink}" stroke-width="0.16"/>`).join('') +
      gloss(-10.6, -2.85, 0.75, 0.25, -6),
    bbox: [-12.8, top, 12.8, 0.5], kind: 'overhead', heightMm: 3.6, hang: [-9, 9], hit: { x0: -12, x1: 12, y0: 0, y1: 3.6, note: 'plus both ropes above' },
    hangLine: 'rope',
  };
}
function lanternGarland() {
  const top = -18;
  const str = 'M-12.2 -16.4C-9.6 -12.2 -4.3 -10.6 0 -10.6C4.3 -10.6 9.6 -12.2 12.2 -16.4';
  const lantern = (x, b) => {
    const cy = b - O - 0.65 - 2.25, capT = rrectD(x - 1.05, cy - 2.25 - 0.55, 2.1, 0.9, 0.35), capB = rrectD(x - 1.05, b - O - 0.9, 2.1, 0.9, 0.35);
    const shell = ellipseD(x, cy, 1.95, 2.3);
    const sY = { [-7.2]: -12.2, 0: -10.6, 7.2: -12.2 }[x];
    return line(`M${x} ${sY}L${x} ${r2(cy - 2.6)}`, 0.28 + O * 2) + line(`M${x} ${sY}L${x} ${r2(cy - 2.6)}`, 0.28, C.cream300) +
      `<path d="${circleD(x, cy, 3.4)}" fill="${C.sunny300}" opacity="0.18"/><path d="${circleD(x, cy, 2.75)}" fill="${C.sunny300}" opacity="0.22"/>` +
      outline([shell, capT, capB]) +
      cel(shell, C.grape500, [[ellipseD(x - 0.75, cy - 1.2, 0.85, 1, -20), C.grape300], [ellipseD(x + 1.4, cy + 1, 1.3, 1.9), C.grape700]]) +
      `<path d="${ellipseD(x, cy + 0.1, 0.95, 1.45)}" fill="${C.sunny300}"/><path d="${ellipseD(x, cy + 0.3, 0.5, 0.85)}" fill="${C.sunny500}"/>` +
      line(`M${x - 1.25} ${cy - 1.6}Q${x - 1.6} ${cy} ${x - 1.25} ${cy + 1.6}M${x + 1.25} ${cy - 1.6}Q${x + 1.6} ${cy} ${x + 1.25} ${cy + 1.6}`, 0.22, C.grape900) +
      cel(capT, C.grape900, [[rrectD(x - 1.1, cy - 2.9, 2.2, 0.3, 0), C.grape700]]) + cel(capB, C.grape900, []) + gloss(x - 0.95, cy - 1.1, 0.32, 0.18, -60);
  };
  const flags = [-9.6, -3.6, 3.6, 9.6].map((x) => { const y = { [-9.6]: -13.6, [-3.6]: -10.95, 3.6: -10.95, 9.6: -13.6 }[x]; return `M${x - 0.95} ${y - 0.1}L${x + 0.95} ${y + 0.1}L${x + 0.1} ${y + 1.7}Q${x} ${y + 1.95} ${x - 0.15} ${y + 1.7}Z`; });
  return {
    body: rope(-12.2, top - HANG_TILE_MM, -16.2, THREAD_W) + rope(12.2, top - HANG_TILE_MM, -16.2, THREAD_W) + line(str, THREAD_W + O * 2) + line(str, THREAD_W, C.cream300) +
      outline(flags, O * 0.8) + flags.map((d, i) => `<path d="${d}" fill="${i % 2 ? C.lilac300 : C.grape300}"/>`).join('') +
      lantern(-7.2, -2.2) + lantern(7.2, -2.2) + lantern(0, 0),
    bbox: [-12.8, top, 12.8, 0.5], kind: 'overhead', heightMm: 10.3, hang: [-12.2, 12.2], hit: { x0: -9.2, x1: 9.2, y0: 0, y1: 10.3, note: 'middle lantern reaches the bottom edge; side lanterns 2.2 mm higher' },
    hangLine: 'garland string (ends leave the top of the sprite)',
  };
}
export const OBSTACLES = {
  tombstone: { fn: tombstone, label: 'Tombstone' },
  crate: { fn: crate, label: 'Crate' },
  pumpkin: { fn: pumpkin, label: 'Pumpkin' },
  'haunted-tree': { fn: hauntedTree, label: 'Haunted tree' },
  mushroom: { fn: mushroom, label: 'Spooky mushroom' },
  'hanging-branch': { fn: hangingBranch, label: 'Hanging branch' },
  bat: { fn: () => bat(0), label: 'Bat', frames: 3 },
  'spider-web': { fn: spiderWeb, label: 'Spider web' },
  beam: { fn: beam, label: 'Hanging beam' },
  'lantern-garland': { fn: lanternGarland, label: 'Lantern garland' },
};
export { bat };

/** Sprite geometry: integer px canvas with the anchor at an integer px. */
export function spriteBox(bbox, k = 1) {
  const [x0, y0, x1, y1] = bbox, P = PXMM * k;
  const hw = Math.ceil(Math.max(-x0, x1) * P), up = Math.ceil(-y0 * P), dn = Math.ceil(y1 * P);
  return { w: hw * 2, h: up + dn, ax: hw, ay: up };
}
/** Obstacle body placed with its anchor at (x, y) px, s = multiple of the 1x scale. */
export const obstacleAt = (o, x, y, s = 1) => `<g transform="translate(${r2(x)} ${r2(y)}) scale(${r2(PXMM * s * 1000) / 1000})">${o.body}</g>`;

// ======================= ENVIRONMENT (1x px) =======================
const per = (x, n, w, ph = 0) => Math.sin((x / w) * n * TAU + ph);
/** Dusk sky for one phone. Seamless horizontally (all waves have whole periods per 390 px). */
export function sky(w = PH.w, h = PH.h) {
  const band = (y0, amp, n, ph, fill) => { let d = `M-2 ${h}L-2 ${y0}`; for (let x = -2; x <= w + 2; x += 6) d += `L${x} ${r2(y0 + amp * per(x, n, w, ph))}`; return `<path d="${d}L${w + 2} ${h}Z" fill="${fill}"/>`; };
  const stars = [[48, 96, 5], [150, 168, 3.5], [262, 82, 4], [338, 210, 5.5], [92, 300, 3], [214, 262, 3], [300, 360, 3.5], [30, 420, 3]]
    .map(([x, y, r], i) => `<path d="${starD(x, y, r, r * 0.38, 4)}" fill="${i % 3 ? C.cream50 : C.sunny300}" stroke="${i % 3 ? C.lilac300 : C.sunny500}" stroke-width="1.6" stroke-linejoin="round"/>`).join('');
  const dots = [[120, 120], [210, 40], [360, 120], [70, 220], [190, 360], [350, 300], [250, 440]].map(([x, y]) => `<path d="${circleD(x, y, 1.6)}" fill="${C.cream50}" opacity="0.7"/>`).join('');
  return `<rect width="${w}" height="${h}" fill="${C.grape700}"/>` + band(250, 10, 2, 0.3, C.grape500) + band(440, 9, 3, 1.1, C.grape300) +
    band(560, 8, 2, 2.2, C.lilac300) + band(640, 6, 3, 0.5, C.lilac100) + stars + dots;
}
/** Cream moon (background: outlined in its own darker tone). */
export function moon(cx = 60, cy = 60, r = 34) {
  return `<path d="${circleD(cx, cy, r + 22)}" fill="${C.cream50}" opacity="0.08"/><path d="${circleD(cx, cy, r + 11)}" fill="${C.cream50}" opacity="0.12"/>` +
    `<path d="${circleD(cx, cy, r)}" fill="${C.cream100}" stroke="${C.cream300}" stroke-width="5"/>` +
    `<path d="${ellipseD(cx + r * 0.28, cy + r * 0.2, r * 0.62, r * 0.62)}" fill="${C.cream300}" opacity="0.55"/>` +
    [[0.3, -0.35, 0.16], [-0.35, 0.3, 0.12], [0.42, 0.45, 0.09]].map(([dx, dy, k]) => `<path d="${circleD(cx + dx * r, cy + dy * r, k * r)}" fill="${C.cream300}"/>`).join('') +
    `<path d="${ellipseD(cx - r * 0.45, cy - r * 0.42, r * 0.2, r * 0.11, -40)}" fill="${C.cream50}"/>`;
}
/** Hill outline sampled from whole-period waves -> seamless at the tile width. */
function hillPath(w, h, base, amp, n1, n2, ph) {
  let d = `M-4 ${h + 4}L-4 ${r2(base)}`;
  for (let x = -4; x <= w + 4; x += 5) d += `L${x} ${r2(base - amp * (0.6 + 0.4 * per(x, n1, w, ph) + 0.22 * per(x, n2, w, ph + 1.7)))}`;
  return d + `L${w + 4} ${h + 4}Z`;
}
/** Far layer (tile 780 x 300, bottom = ground line): grape hills with cute haunted silhouettes. */
export const FAR = { w: 780, h: 300 };
export function farLayer() {
  const { w, h } = FAR, fill = C.grape500, edge = C.grape700;
  const hillY = (x) => 150 - 46 * (0.6 + 0.4 * per(x, 3, w, 0.4) + 0.22 * per(x, 7, w, 2.1));
  const house = (x) => {
    const y = hillY(x) + 6;
    const d = `M${x - 34} ${y}L${x - 34} ${y - 46}L${x - 40} ${y - 46}Q${x - 18} ${y - 82} ${x + 4} ${y - 50}L${x - 2} ${y - 48}L${x - 2} ${y - 34}L${x + 16} ${y - 34}L${x + 16} ${y - 70}L${x + 12} ${y - 70}Q${x + 24} ${y - 104} ${x + 38} ${y - 72}L${x + 33} ${y - 70}L${x + 33} ${y}Z`;
    const win = [[x - 22, y - 30, 7, 9], [x + 20, y - 58, 6, 8], [x + 20, y - 26, 6, 8]].map(([wx, wy, ww, hh]) => `<path d="${rrectD(wx, wy, ww, hh, 3)}" fill="${C.sunny300}"/>`).join('');
    return `<path d="${d}" fill="${fill}" stroke="${edge}" stroke-width="4" stroke-linejoin="round"/>` + win + `<path d="${circleD(x + 25, y - 103, 4)}" fill="${fill}" stroke="${edge}" stroke-width="3"/>`;
  };
  const tree = (x, s = 1) => {
    const y = hillY(x) + 4, d = `M${x} ${y}C${x - 1} ${y - 20 * s} ${x - 2} ${y - 30 * s} ${x - 14 * s} ${y - 44 * s}M${x - 1} ${y - 26 * s}C${x + 8 * s} ${y - 34 * s} ${x + 14 * s} ${y - 40 * s} ${x + 13 * s} ${y - 52 * s}M${x - 7 * s} ${y - 36 * s}C${x - 2 * s} ${y - 42 * s} ${x - 3 * s} ${y - 50 * s} ${x - 1 * s} ${y - 56 * s}`;
    return `<path d="${d}" fill="none" stroke="${edge}" stroke-width="${r2(11 * s)}" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${fill}" stroke-width="${r2(6 * s)}" stroke-linecap="round"/>`;
  };
  const grave = (x) => { const y = hillY(x) + 4; return `<path d="M${x - 7} ${y}L${x - 7} ${y - 12}Q${x} ${y - 22} ${x + 7} ${y - 12}L${x + 7} ${y}Z" fill="${fill}" stroke="${edge}" stroke-width="3.5" stroke-linejoin="round"/>`; };
  return `<path d="${hillPath(w, h, 150, 46, 3, 7, 0.4)}" fill="${fill}" stroke="${edge}" stroke-width="5" stroke-linejoin="round"/>` +
    house(250) + tree(90) + tree(470, 0.8) + tree(640, 1.1) + grave(140) + grave(158) + grave(560) +
    `<path d="M-4 ${h + 4}L-4 225L${w + 4} 225L${w + 4} ${h + 4}Z" fill="${fill}"/>`;
}
/** Near layer (tile 390 x 150): soft lilac hills just behind the track. */
export const NEAR = { w: 390, h: 150 };
export function nearLayer() {
  const { w, h } = NEAR;
  return `<path d="${hillPath(w, h, 96, 40, 2, 5, 1.2)}" fill="${C.lilac300}" stroke="${C.grape300}" stroke-width="5" stroke-linejoin="round"/>` +
    `<path d="${hillPath(w, h, 132, 22, 3, 7, 2.6)}" fill="${C.lilac100}" stroke="${C.lilac300}" stroke-width="4" stroke-linejoin="round"/>`;
}
/** Ground strip tile (390 x 100 px = 70 x 18 mm). Every feature wraps, so tiles join at any phone edge. */
export const GROUND = { w: 390, h: 100 };
export function groundTile() {
  const { w, h } = GROUND;
  const wrap = (fn) => [-w, 0, w].map((o) => fn(o)).join('');
  let lip = `M-4 -2L${w + 4} -2L${w + 4} 14`;
  for (let x = w + 4; x >= -4; x -= 5) lip += `L${x} ${r2(15 + 2.5 * per(x, 6, w, 0.5))}`;
  lip += 'Z';
  const pebbles = [[30, 40, 9, 4], [96, 60, 6, 3], [150, 34, 7, 3.2], [212, 70, 10, 4], [270, 46, 6, 3], [338, 62, 8, 3.6], [372, 32, 5, 2.6], [10, 78, 6, 3]];
  const peb = wrap((o) => pebbles.map(([x, y, rx, ry]) => `<path d="${ellipseD(x + o, y, rx, ry)}" fill="${C.grape900}"/><path d="${ellipseD(x + o - rx * 0.25, y - ry * 0.4, rx * 0.5, ry * 0.35)}" fill="${C.grape500}"/>`).join(''));
  const deep = (() => { let d = `M-4 ${h + 4}L-4 84`; for (let x = -4; x <= w + 4; x += 6) d += `L${x} ${r2(84 + 3 * per(x, 4, w, 1.5))}`; return d + `L${w + 4} ${h + 4}Z`; })();
  return `<rect width="${w}" height="${h}" fill="${C.grape700}"/>` + peb +
    `<path d="${deep}" fill="${C.grape900}"/>` +
    `<path d="${lip}" fill="${C.grape500}"/><rect y="0" width="${w}" height="4" fill="${C.grape300}"/>` +
    `<path d="M-4 1.5L${w + 4} 1.5" stroke="${C.ink}" stroke-width="4"/>`;
}

// ---------------- props (background layer: outlined in a darker tone of their own colour) ----------------
export function fence(w = 120) {
  const posts = [];
  for (let x = 10; x < w; x += 22) posts.push(`M${x - 5} 58L${x - 5} 18Q${x} 9 ${x + 5} 18L${x + 5} 58Z`);
  const rails = `M2 28L${w - 2} 25M2 46L${w - 2} 44`;
  return `<path d="${rails}" stroke="${C.grape500}" stroke-width="9" stroke-linecap="round"/><path d="${rails}" stroke="${C.grape300}" stroke-width="4.5" stroke-linecap="round"/>` +
    `<path d="${posts.join('')}" fill="${C.grape300}" stroke="${C.grape500}" stroke-width="3.5" stroke-linejoin="round"/>`;
}
export function grassTuft() {
  const d = 'M6 24C6 16 4 10 2 6C7 9 10 14 12 20C12 12 14 6 19 2C19 10 18 16 18 22C21 16 26 12 32 11C28 16 26 20 26 24Z';
  return `<path d="${d}" fill="${C.grape300}" stroke="${C.grape500}" stroke-width="3" stroke-linejoin="round"/><path d="M17 8C16 12 16 16 16.5 20" stroke="${C.lilac300}" stroke-width="2" stroke-linecap="round" fill="none"/>`;
}
export function candles() {
  const one = (x, hgt, s = 1) => {
    const y = 46, top = y - hgt;
    return `<path d="${circleD(x, top - 7 * s, 10 * s)}" fill="${C.sunny300}" opacity="0.22"/>` +
      `<path d="${rrectD(x - 4 * s, top, 8 * s, hgt, 3 * s)}" fill="${C.cream100}" stroke="${C.cream300}" stroke-width="2.5"/>` +
      `<path d="${rrectD(x + 1 * s, top + 2, 2.2 * s, hgt - 4, 1.1)}" fill="${C.cream300}"/>` +
      `<path d="M${x} ${top - 1}C${x - 4 * s} ${top - 5 * s} ${x - 2 * s} ${top - 10 * s} ${x} ${top - 13 * s}C${x + 2 * s} ${top - 10 * s} ${x + 4 * s} ${top - 5 * s} ${x} ${top - 1}Z" fill="${C.sunny300}" stroke="${C.sunny500}" stroke-width="2" stroke-linejoin="round"/>`;
  };
  return one(11, 18) + one(26, 26, 1.1) + one(38, 12, 0.85);
}

// ---------------- seam & loop markers (UI overlay: ink outline, 3 px) ----------------
const chev = (x, y, s, fill, op = 1) => { const d = `M${x - 5 * s} ${y - 10 * s}L${x + 5 * s} ${y}L${x - 5 * s} ${y + 10 * s}`; return `<g opacity="${op}"><path d="${d}" fill="none" stroke="${C.ink}" stroke-width="${r2(10 * s)}" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${fill}" stroke-width="${r2(4.5 * s)}" stroke-linecap="round" stroke-linejoin="round"/></g>`; };
/** Glowing strip on a phone edge, ground to ~26 mm up. side: 'right' | 'left'. Box 64 x 160, ground at y = 150. */
export function edgeMarker(side = 'right') {
  const w = 64, gy = 150, ex = side === 'right' ? w : 0, dir = side === 'right' ? -1 : 1;
  const glow = [[22, 0.16], [13, 0.26], [6, 0.55]].map(([gw, op]) => `<path d="${rrectD(side === 'right' ? w - gw : 0, 8, gw, gy - 8, Math.min(gw / 2, 6))}" fill="${C.sunny300}" opacity="${op}"/>`).join('');
  const arrows = side === 'right' ? chev(20, gy - 24, 0.9, C.sunny300, 0.45) + chev(36, gy - 24, 0.9, C.sunny300, 0.75) + chev(52, gy - 24, 0.9, C.sunny500)
    : chev(12, gy - 24, 0.9, C.sunny500) + chev(28, gy - 24, 0.9, C.sunny300, 0.75) + chev(44, gy - 24, 0.9, C.sunny300, 0.45);
  return glow + `<path d="M${ex + dir * 3} 10L${ex + dir * 3} ${gy}" stroke="${C.sunny300}" stroke-width="4" stroke-linecap="round"/>` + arrows;
}
/** Loop portal on the right edge of the last phone (box 120 x 210, ground at y = 200); the arrow points back to phone 1. */
export function loopMarker(label = '1') {
  const gy = 200, cx = 96, cy = gy - 62;
  const ring = (rx, ry, fill, stroke, sw) => `<path d="${ellipseD(cx, cy, rx, ry)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
  const sp = [];
  for (let i = 0; i <= 26; i++) { const t = i / 26, a = t * Math.PI * 3.2, r = 4 + t * 26; sp.push(`${r2(cx + Math.cos(a) * r * 0.62)} ${r2(cy + Math.sin(a) * r)}`); }
  const arrow = `M${cx - 6} ${cy - 74}C${cx - 30} ${cy - 104} ${cx - 76} ${cy - 96} ${cx - 86} ${cy - 62}`;
  const head = `M${cx - 100} ${cy - 76}L${cx - 87} ${cy - 54}L${cx - 66} ${cy - 70}`;
  return `<path d="${ellipseD(cx, gy + 2, 30, 5)}" fill="${C.ink}" opacity="0.18"/>` +
    ring(30, 56, C.grape700, C.ink, 3.5) + ring(22, 44, C.grape500, C.grape300, 3) + ring(13, 28, C.sunny300, C.sunny500, 3) +
    `<path d="M${sp.join('L')}" fill="none" stroke="${C.grape700}" stroke-width="4" stroke-linecap="round" opacity="0.8"/>` +
    `<path d="${ellipseD(cx - 16, cy - 36, 6, 3.5, -50)}" fill="${C.cream50}"/>` +
    `<path d="${arrow}" fill="none" stroke="${C.ink}" stroke-width="13" stroke-linecap="round"/><path d="${head}" fill="none" stroke="${C.ink}" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path d="${arrow}" fill="none" stroke="${C.sunny300}" stroke-width="6" stroke-linecap="round"/><path d="${head}" fill="none" stroke="${C.sunny300}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path d="${circleD(cx - 40, cy - 116, 17)}" fill="${C.sunny700}" stroke="${C.ink}" stroke-width="3" transform="translate(0 3)"/><path d="${circleD(cx - 40, cy - 116, 17)}" fill="${C.sunny500}" stroke="${C.ink}" stroke-width="3"/>` +
    `<path d="${ellipseD(cx - 47, cy - 124, 4.5, 2.5, -35)}" fill="${C.cream50}"/>` +
    displayText(label, { x: cx - 40, y: cy - 108, size: 24, outline: 3, drop: 2 });
}
/** Matching portal on the left edge of phone 1 (where the ghost reappears). Box 120 x 210. */
export function loopEntry() {
  const gy = 200, cx = 24, cy = gy - 62;
  return `<path d="${ellipseD(cx, gy + 2, 30, 5)}" fill="${C.ink}" opacity="0.18"/>` +
    `<path d="${ellipseD(cx, cy, 30, 56)}" fill="${C.grape700}" stroke="${C.ink}" stroke-width="3.5"/><path d="${ellipseD(cx, cy, 22, 44)}" fill="${C.grape500}" stroke="${C.grape300}" stroke-width="3"/>` +
    `<path d="${ellipseD(cx, cy, 13, 28)}" fill="${C.sunny300}" stroke="${C.sunny500}" stroke-width="3"/>` + chev(cx + 44, cy + 34, 0.9, C.sunny500) + chev(cx + 62, cy + 34, 0.9, C.sunny300, 0.6);
}
