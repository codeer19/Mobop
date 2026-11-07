// v2 gameplay art (docs/decisions/0006): the volleyball, slime player sheets, team markers,
// a mock gameplay screen and the review board. Requested by the user on 2026-11-07.
// Everything lands in design-preview/v2/ and is PENDING VISUAL REVIEW, not approved.
import { C, RAMP } from './tokens.mjs';
import { svgDoc, place, emit, emitPngOnly, renderPng, ellipseD, circleD, rrectD, starD, r2, uid } from './lib.mjs';
import { volleyball, ballFloorShadow, BALL, BALL_OW } from './volleyball.mjs';
import { slime, FRIENDS } from './bloop.mjs';
import { PHONE, FLOOR_Y, courtSky, courtFloor, edgeNet, sparkle } from './gameart.mjs';
import { scorePill } from './ui.mjs';
import { displayText, uiText } from './text.mjs';

const doc = (w, h, body, bg) => svgDoc(w, h, body, bg ? { bg } : {});
const x2 = (w) => [{ suffix: '', width: w }, { suffix: '@2x', width: w * 2 }];
const img = (png, x, y, w, h) => `<image x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" href="data:image/png;base64,${png.toString('base64')}"/>`;

// ======================= BALL =======================
/** Silhouette diameter (outer edge of the ink outline) in rig units. */
const SIL = 2 * BALL.r + BALL_OW;
/** Ball centred at (cx, cy) whose outlined silhouette is `d` px across. */
export const ballAt = (o, cx, cy, d) => { const W = (d * 200) / SIL; return place(volleyball(o), 200, 200, cx - W / 2, cy - W / 2, W); };

export const SPIN_FRAMES = 8, SPIN_STEP = 120 / SPIN_FRAMES; // the seam pattern repeats every 120 deg
// Sizes of the ball silhouette inside each sprite (px at 1x), recorded in the manifest.
export const BALL_D = { main: 250, spin: 124, hit: 84, fast: 100, squash: 100 };

/** Burst ring + impact rays around (cx, cy). t: 0..1 */
function burst(cx, cy, t, s = 1) {
  const R = (44 + 20 * t) * s, wCream = (8 - 5 * t) * s, fade = r2(1 - 0.65 * t);
  const rays = t < 0.75 ? Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2 + 0.39, k = i % 2 ? 0.7 : 1;
    const r0 = R + 5 * s, r1 = R + (9 + 9 * (1 - t)) * k * s;
    return `M${r2(cx + Math.cos(a) * r0)} ${r2(cy + Math.sin(a) * r0)}L${r2(cx + Math.cos(a) * r1)} ${r2(cy + Math.sin(a) * r1)}`;
  }).join('') : '';
  return `<g opacity="${fade}">` +
    `<path d="${circleD(cx, cy, R)}" fill="none" stroke="${C.ink}" stroke-width="${r2(wCream + 5 * s)}"/>` +
    `<path d="${circleD(cx, cy, R)}" fill="none" stroke="${C.cream50}" stroke-width="${r2(wCream)}"/>` +
    (rays ? `<path d="${rays}" stroke="${C.ink}" stroke-width="${r2(8 * s)}" stroke-linecap="round"/><path d="${rays}" stroke="${C.sunny300}" stroke-width="${r2(3.5 * s)}" stroke-linecap="round"/>` : '') +
    `</g>`;
}
/** Small impact star at the contact point. */
const impactStar = (cx, cy, s = 1) => `<path d="${starD(cx, cy, 15 * s, 6.5 * s, 5, -90)}" fill="${C.sunny500}" stroke="${C.ink}" stroke-width="${r2(3.5 * s)}" stroke-linejoin="round"/>` +
  `<path d="${starD(cx, cy, 6.5 * s, 3 * s, 5, -90)}" fill="${C.cream50}"/>`;

// Hit from the left (the ball is being sent towards +x): squash along x, then rebound.
const HIT = [
  { sAlong: 0.8, sAcross: 1.13, t: 0.05, star: true },
  { sAlong: 0.9, sAcross: 1.06, t: 0.38 },
  { sAlong: 1.09, sAcross: 0.93, t: 0.7 },
  { sAlong: 1, sAcross: 1, t: 1 },
];
const hitCell = (f, i) => `<g transform="translate(${i * 128} 0)">` + burst(64, 64, f.t, 0.98) +
  ballAt({ spin: i * 4, sAlong: f.sAlong, sAcross: f.sAcross, axis: 0 }, 64 + (1 - f.sAlong) * 30, 64, BALL_D.hit) +
  (f.star ? impactStar(64 - BALL_D.hit * 0.4 * f.sAlong - 6, 64, 1) : '') + `</g>`;

/** Fast ball (moving +x): stretched ball, stepped cream ghosts and ink speed lines behind it. */
function fastBall() {
  const cx = 130, cy = 64, d = BALL_D.fast;
  const ghost = (dx, k, op) => `<path d="${ellipseD(cx - dx, cy, (d / 2) * 1.1 * k, (d / 2) * 0.88 * k)}" fill="${C.cream50}" opacity="${op}"/>` +
    `<path d="${ellipseD(cx - dx, cy, (d / 2) * 1.1 * k, (d / 2) * 0.88 * k)}" fill="none" stroke="${C.ink}" stroke-width="3" opacity="${r2(op * 0.45)}"/>`;
  const lines = [[40, 16, 58], [64, 4, 44], [88, 18, 56]].map(([y, x0, x1]) => `M${x0} ${y}L${x1} ${y}`).join('');
  return ghost(52, 0.78, 0.3) + ghost(30, 0.9, 0.55) +
    `<path d="${lines}" stroke="${C.ink}" stroke-width="6" stroke-linecap="round"/>` +
    ballAt({ spin: 6, sAlong: 1.14, sAcross: 0.88, axis: 0 }, cx, cy, d);
}

/** Trail ribbon: head on the right (where the ball is), fading in hard steps to the left. */
export function trail(w = 256, h = 64) {
  const x0 = 6, x1 = w - 6 - (h / 2 - 6), hh = h / 2 - 6, cy = h / 2;
  const half = (x) => hh * Math.pow(Math.max(0, (x - x0) / (x1 - x0)), 1.35);
  const steps = [0, 0.3, 0.55, 0.78, 1];
  const ops = [0.14, 0.3, 0.5, 0.78];
  const slice = (a, b) => {
    const xa = x0 + (x1 - x0) * a, xb = x0 + (x1 - x0) * b, top = [], bot = [];
    for (let k = 0; k <= 10; k++) { const x = xa + ((xb - xa) * k) / 10; top.push(`${r2(x)} ${r2(cy - half(x))}`); bot.unshift(`${r2(x)} ${r2(cy + half(x))}`); }
    let d = `M${top.join('L')}`;
    if (b === 1) d += `C${r2(xb + hh * 1.33)} ${r2(cy - hh)} ${r2(xb + hh * 1.33)} ${r2(cy + hh)} ${r2(xb)} ${r2(cy + hh)}`; // round head
    return `${d}L${bot.join('L')}Z`;
  };
  const parts = steps.slice(0, -1).map((a, i) => `<path d="${slice(a, steps[i + 1])}" fill="${C.cream50}" opacity="${ops[i]}"/>`).join('');
  // the edge of the ribbon: ink at low opacity, so it reads on sky and on sand without glowing
  const all = slice(0, 1);
  return parts + `<path d="${all}" fill="none" stroke="${C.ink}" stroke-width="3" stroke-linejoin="round" opacity="0.22"/>`;
}

// ======================= SLIMES =======================
export const SLIME_CELL = 192;
const RIG_SCALE = 0.72, GROUND_Y = 178; // feet line inside every cell (1x)
export const SLIME_ANCHOR = { x: SLIME_CELL / 2, y: GROUND_Y };
/** Body box (rest pose, 1x px): 154 x 152 rig units. */
export const SLIME_BODY = { width: r2(154 * RIG_SCALE), height: r2(152 * RIG_SCALE), centerY: r2(GROUND_Y - 76 * RIG_SCALE) };
const dashLift = (sAcross) => -(76 * (1 - sAcross)); // keeps the feet on the ground for axis-0 stretches
export const SLIME_FRAMES = [
  ['idle', { view: 'threequarter', expr: 'happy' }],
  ['idle', { view: 'threequarter', expr: 'happy', sx: 1.04, sy: 0.96 }],
  ['idle', { view: 'threequarter', expr: 'happy', sx: 0.98, sy: 1.03 }],
  ['dash', { view: 'threequarter', expr: 'excited', sx: 1.22, sy: 0.86, axis: 0, lean: 0.2, lift: dashLift(0.86) }],
  ['dash', { view: 'threequarter', expr: 'happy', sx: 1.1, sy: 0.93, axis: 0, lean: 0.1, lift: dashLift(0.93) }],
  ['jump', { view: 'threequarter', expr: 'excited', arms: 'up', sx: 0.84, sy: 1.18 }],
  ['fall', { view: 'threequarter', expr: 'neutral', arms: 'side', sx: 0.94, sy: 1.07 }],
  ['land', { view: 'threequarter', expr: 'closed', sx: 1.3, sy: 0.72 }],
  ['hit', { view: 'threequarter', expr: 'excited', arms: 'reach', sx: 1.06, sy: 0.95, lean: 0.08 }],
  ['sad', { view: 'front', expr: 'sad', arms: 'down', sx: 1.22, sy: 0.74, puddle: true }],
  ['victory', { view: 'front', expr: 'excited', arms: 'cheer', sx: 0.95, sy: 1.07 }],
];
export const FRAME_INDEX = SLIME_FRAMES.reduce((m, [k], i) => ((m[k] ??= []).push(i), m), {});
export const GRID_COLS = 6;
const slimeCell = (friend, o) => place(slime({ ...FRIENDS[friend], ...o, shadow: false }), 200, 200, SLIME_ANCHOR.x - 100 * RIG_SCALE, GROUND_Y - 192 * RIG_SCALE, 200 * RIG_SCALE);
/** Slime with its feet at (x, y), drawn k times the 1x cell size. */
export const slimeAt = (friend, o, x, y, k = 1) => place(slime({ ...FRIENDS[friend], ...o, shadow: false }), 200, 200, x - 100 * RIG_SCALE * k, y - 192 * RIG_SCALE * k, 200 * RIG_SCALE * k);

// ======================= MARKERS =======================
export function teamBase(team, cx = 64, cy = 15, k = 1) {
  const R = RAMP[team];
  return `<path d="${ellipseD(cx, cy + 4 * k, 60 * k, 11 * k)}" fill="${R.shadow}" stroke="${C.ink}" stroke-width="${3 * k}"/>` +
    `<path d="${ellipseD(cx, cy, 60 * k, 11 * k)}" fill="${R.base}" stroke="${C.ink}" stroke-width="${3 * k}"/>` +
    `<path d="${ellipseD(cx - 16 * k, cy - 3 * k, 30 * k, 4 * k)}" fill="${R.light}"/>`;
}
export function youPointer(cx = 36, y = 4, k = 1) {
  const pill = (dy) => rrectD(cx - 30 * k, y + dy, 60 * k, 30 * k, 15 * k);
  const tip = (dy) => `M${cx - 9 * k} ${y + 28 * k + dy}L${cx - 2 * k} ${y + 39 * k + dy}Q${cx} ${y + 41.5 * k + dy} ${cx + 2 * k} ${y + 39 * k + dy}L${cx + 9 * k} ${y + 28 * k + dy}Z`;
  const shape = (dy, fill) => `<g fill="${C.ink}" stroke="${C.ink}" stroke-width="${6 * k}" stroke-linejoin="round"><path d="${pill(dy)}"/><path d="${tip(dy)}"/></g>` +
    `<path d="${pill(dy)}" fill="${fill}"/><path d="${tip(dy)}" fill="${fill}"/>`;
  return shape(4 * k, C.cream300) + shape(0, C.cream50) +
    uiText('YOU', { x: cx, y: y + 21 * k, size: 15 * k, weight: 900, anchor: 'middle', ls: 1.5 * k });
}

// ======================= MOCK GAMEPLAY (390 x 844) =======================
const W = PHONE.w, H = PHONE.h;
export function gameplayMock() {
  const worldX = W + 45; // phone 2 of 4 (net on its right edge)
  const clip = uid('gm');
  const sx = 128, ballX = 266, ballY = 352, ballD = 122, hitX = 196, hitY = 600, feet = FLOOR_Y + 10; // 11 mm ball at 5.57 px/mm
  const k = 1.08; // slime drawn ~120 px wide
  // trail along the ball's arc from the hit point; ribbon rotated to the velocity
  const ang = r2((Math.atan2(ballY - hitY, ballX - hitX) * 180) / Math.PI);
  const tr = `<g transform="translate(${ballX} ${ballY}) rotate(${ang}) translate(-236 -32)">${trail(256, 64)}</g>`;
  return `<clipPath id="${clip}"><rect width="${W}" height="${H}"/></clipPath><g clip-path="url(#${clip})">` +
    courtSky(W, H, worldX) + courtFloor(W, 'coral', worldX) + edgeNet(W, 'right') +
    ballFloorShadow(ballX, feet, 30, 6) +
    teamBase('coral', sx, feet, 1.25) +
    slimeAt('pip', SLIME_FRAMES[8][1], sx, feet, k) +
    youPointer(sx - 22, FLOOR_Y - 196, 1) +
    tr +
    burst(hitX, hitY, 0.55, 0.62) +
    ballAt({ spin: 8, tilt: 20 }, ballX, ballY, ballD) +
    sparkle(330, 214, 13, C.cream50) +
    // HUD: score pills and the match goal (v2: no clock, no touch limit)
    scorePill(20, 40, 'coral', 3, { w: 84, h: 50 }) + scorePill(W - 104, 40, 'cyan', 2, { w: 84, h: 50 }) +
    `<path d="${rrectD(W / 2 - 58, 52, 116, 30, 15)}" fill="${C.cream300}" stroke="${C.ink}" stroke-width="3"/>` +
    `<path d="${rrectD(W / 2 - 58, 48, 116, 30, 15)}" fill="${C.cream50}" stroke="${C.ink}" stroke-width="3"/>` +
    uiText('FIRST TO 5', { x: W / 2, y: 68.5, size: 13, weight: 900, anchor: 'middle', ls: 1.2 }) +
    `<path d="${rrectD(16, FLOOR_Y + 22, 112, 34, 17)}" fill="${C.cream50}" stroke="${C.ink}" stroke-width="3"/>` + uiText('Mia · YOU', { x: 72, y: FLOOR_Y + 45, size: 15, weight: 900, anchor: 'middle' }) +
    `</g>` + `<path d="${rrectD(W / 2 - 67, H - 13, 134, 5, 2.5)}" fill="${C.ink}" opacity="0.85"/>`;
}

// ======================= FORGE =======================
export async function forgeV2() {
  const out = {};
  // ball
  const main = ballAt({}, 128, 128, BALL_D.main);
  await emit('v2/ball/volleyball', doc(256, 256, main), [{ suffix: '', width: 256 }, { suffix: '@2x', width: 512 }, { suffix: '-32', width: 32 }]);
  const spin = Array.from({ length: SPIN_FRAMES }, (_, i) => ballAt({ spin: i * SPIN_STEP }, 64 + i * 128, 64, BALL_D.spin)).join('');
  await emit('v2/ball/volleyball-spin-8x128', doc(1024, 128, spin), x2(1024));
  const hit = HIT.map(hitCell).join('');
  await emit('v2/ball/volleyball-hit-4x128', doc(512, 128, hit), x2(512));
  await emit('v2/ball/volleyball-fast-192x128', doc(192, 128, fastBall()), x2(192));
  await emit('v2/ball/volleyball-trail-256x64', doc(256, 64, trail()), x2(256));
  const sq = ballAt({ sAlong: 0.8, sAcross: 1.18, axis: 90 }, 64, 64 + 10, BALL_D.squash) + ballAt({ sAlong: 1.18, sAcross: 0.86, axis: 90 }, 192, 64, BALL_D.squash);
  await emit('v2/ball/volleyball-squash-stretch-2x128', doc(256, 128, sq), x2(256));
  out.ball = { main, spin, hit, sq };

  // slimes: 1x horizontal strip (requested) and a @2x 6 x 2 grid (4224 px strips exceed the 4096 px GPU texture limit)
  const n = SLIME_FRAMES.length, rows = Math.ceil(n / GRID_COLS);
  for (const k of Object.keys(FRIENDS)) {
    const cells = SLIME_FRAMES.map(([, o]) => slimeCell(k, o));
    await emit(`v2/characters/sheets/${k}-sheet-${n}x192`, doc(SLIME_CELL * n, SLIME_CELL, cells.map((c, i) => `<g transform="translate(${i * SLIME_CELL} 0)">${c}</g>`).join('')), [{ suffix: '', width: SLIME_CELL * n }]);
    await emit(`v2/characters/sheets/${k}-sheet-grid${GRID_COLS}x${rows}`, doc(SLIME_CELL * GRID_COLS, SLIME_CELL * rows,
      cells.map((c, i) => `<g transform="translate(${(i % GRID_COLS) * SLIME_CELL} ${Math.floor(i / GRID_COLS) * SLIME_CELL})">${c}</g>`).join('')), [{ suffix: '@2x', width: SLIME_CELL * GRID_COLS * 2 }]);
  }

  // markers
  await emit('v2/markers/team-base-coral', doc(128, 32, teamBase('coral')), x2(128));
  await emit('v2/markers/team-base-cyan', doc(128, 32, teamBase('cyan')), x2(128));
  await emit('v2/markers/you-pointer', doc(72, 52, youPointer()), x2(72));

  // mock screen
  const mock = gameplayMock();
  await emit('v2/screens/gameplay-v2-mock', doc(W, H, mock), x2(W));
  const mockPng = renderPng(doc(W, H, mock), W * 2);

  // readability check at small sizes, on sky and on sand
  const small = (d) => renderPng(doc(256, 256, main), d);
  const sizes = [24, 32, 48, 64];
  let chk = `<rect width="900" height="420" fill="${C.lilac100}"/><rect y="210" width="900" height="210" fill="${C.sand500}"/>` +
    uiText('Actual size (1x bitmaps)', { x: 24, y: 34, size: 17, weight: 900, fill: C.grape700 }) +
    uiText('32 px bitmap, zoomed 5x', { x: 470, y: 34, size: 17, weight: 900, fill: C.grape700 });
  for (const [row, y] of [[0, 60], [1, 270]]) {
    let x = 30;
    for (const d of sizes) { chk += img(small(d), x, y + (64 - d) / 2, d, d); x += d + 30; }
    chk += img(small(32), 470, y - 10, 160, 160);
    chk += place(slimeCell('bloop', SLIME_FRAMES[0][1]), SLIME_CELL, SLIME_CELL, 690, y - 30, 180);
  }
  await emitPngOnly('v2/previews/volleyball-small-size-check', doc(900, 420, chk), 900);

  // review board
  const BW = 2600, BH = 2540;
  const card = (x, y, w, h, fill = C.lilac100) => `<path d="${rrectD(x, y, w, h, 28)}" fill="${fill}" stroke="${C.ink}" stroke-width="4"/>`;
  const lab = (t, x, y, fill = C.cream50) => uiText(t, { x, y, size: 22, weight: 900, fill, ls: 1.5 });
  const cap = (t, x, y) => uiText(t, { x, y, size: 17, weight: 800, fill: C.grape700 });
  let b = `<rect width="${BW}" height="${BH}" fill="${C.grape900}"/>` +
    displayText('Slime Volley v2 · volleyball & slime players', { x: 80, y: 110, size: 68, anchor: 'start' }) +
    uiText('Requested by the user 2026-11-07 · pending visual review · not in production', { x: 80, y: 162, size: 28, weight: 900, fill: C.lilac300 });
  // ball row
  b += lab('VOLLEYBALL', 80, 230) + card(80, 250, 1560, 640);
  b += place(main, 256, 256, 110, 290, 300) + cap('main · 256 (+@2x 512)', 160, 630);
  b += sizes.map((d, i) => ballAt({}, 520 + i * 80, 330, d)).join('') + cap('64 · 48 · 32 · 24 px', 490, 410);
  b += place(spin, 1024, 128, 490, 440, 1024) + cap('spin · 8 × 128 · 15° steps about the ball axis, loops every 120°', 490, 600);
  b += place(hit, 512, 128, 490, 630, 512) + cap('hit · 4 × 128 · squash + burst ring', 490, 790);
  b += place(sq, 256, 128, 1040, 630, 256) + cap('squash / stretch · 2 × 128', 1040, 790);
  b += place(fastBall(), 192, 128, 1330, 630, 192) + cap('fast · 192 × 128', 1330, 790);
  b += `<rect x="1310" y="800" width="320" height="80" fill="${C.sand500}"/>` + place(trail(), 256, 64, 1330, 808, 256) + cap('trail · 256 × 64', 1100, 850);
  // mock screen
  b += lab('MOCK GAMEPLAY · 390 × 844', 1720, 230) + `<path d="${rrectD(1712, 252, 406, 860, 40)}" fill="#1B0F2E" stroke="${C.ink}" stroke-width="4"/>` + img(mockPng, 1720, 260, W, H);
  // markers
  b += lab('TEAM MARKERS & YOU', 2170, 230) + card(2170, 250, 360, 640);
  b += place(teamBase('coral'), 128, 32, 2220, 300, 256) + place(teamBase('cyan'), 128, 32, 2220, 390, 256) + place(youPointer(), 72, 52, 2280, 470, 144) +
    teamBase('cyan', 2350, 840, 1) + slimeAt('splash', SLIME_FRAMES[0][1], 2350, 840, 1) + youPointer(2346, 610, 1) +
    cap('base 128 × 32 · pointer 72 × 52', 2195, 875);
  // slime sheets
  b += lab('SLIME PLAYERS · 192 × 192 cells · feet at y = 178 · face right (engine mirrors)', 80, 1160);
  const names = SLIME_FRAMES.map(([k]) => k);
  Object.keys(FRIENDS).forEach((k, row) => {
    const y = 1180 + row * 214;
    b += card(80, y, 2112 * 0.74 + 40, 200) +
      `<path d="M100 ${y + 12 + GROUND_Y * 0.74}L${100 + 2112 * 0.74} ${y + 12 + GROUND_Y * 0.74}" stroke="${C.grape300}" stroke-width="3" stroke-dasharray="10 8"/>` +
      `<g transform="translate(100 ${y + 12}) scale(0.74)">${SLIME_FRAMES.map(([, o], i) => `<g transform="translate(${i * SLIME_CELL} 0)">${slimeCell(k, o)}</g>`).join('')}</g>` +
      displayText(FRIENDS[k].name, { x: 100 + 2112 * 0.74 + 60, y: y + 115, size: 40, anchor: 'start', fill: RAMP[FRIENDS[k].ramp].light });
  });
  b += names.map((nm, i) => uiText(nm.toUpperCase(), { x: 100 + (i + 0.5) * SLIME_CELL * 0.74, y: 2290, size: 15, weight: 900, fill: C.lilac300, anchor: 'middle', ls: 1.2 })).join('');
  b += uiText('Anchor = feet, bottom-centre (96, 178) in every 1x cell; (192, 356) in the @2x grid. No floor shadow is baked in: the engine draws the team base.', { x: 80, y: 2350, size: 22, weight: 800, fill: C.cream50 });
  b += uiText('Ball: cream panels with sunny and grape accent strips (no team colours), ink outline 4% of diameter, gloss top-left, cel shadow crescent bottom-right.', { x: 80, y: 2390, size: 22, weight: 800, fill: C.cream50 });
  await emitPngOnly('previews/v2-ball-and-players', doc(BW, BH, b), BW);
  return out;
}
