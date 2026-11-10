// Bumper Bash car rig. Every car frame, chip and illustration is drawn by this file, so the four cars
// never drift apart: they share one silhouette and differ only in colour and hood decoration.
// Local box: 200 x 200 rig units, car centre (anchor) at (100, 100), front = +x (right), light from the top-left.
// 1 rig unit = 0.14 mm. The OUTER EDGE of the ink outline of the rubber bumper ring is a circle of radius 50
// units = 7 mm: this is the collision circle. Nothing else of the car (body, wheels, driver) reaches past it,
// except FX and the high-speed scarf tail.
import { C, RAMP } from './tokens.mjs';
import { uid, deform, ellipseD, circleD, rrectD, starD, compose, axisScale, rotateAbout, r2 } from './lib.mjs';

export const K = { box: 200, cx: 100, cy: 100, R: 50, ow: 2.7, ringFill: 47.3, ringInner: 40.7, deck: 38 };
const INK = C.ink;

// ---------------- colours ----------------
/** PROPOSED new token ramp (palette exception, needs user approval): tangerine for the orange car. */
export const TANGERINE = { t300: '#FFBE73', t500: '#FF9131', t700: '#DB661B' };
export const CARS = {
  red: { key: 'red', name: 'RED', light: C.coral500, base: C.coral700, shadow: RAMP.coral.deep, deco: 'stripes', tokens: 'coral-500 / coral-700 / coral deep #A8302E (existing ramp tone)' },
  blue: { key: 'blue', name: 'BLUE', light: C.cyan300, base: C.cyan500, shadow: C.cyan700, deco: 'star', tokens: 'cyan-300 / cyan-500 / cyan-700' },
  green: { key: 'green', name: 'GREEN', light: C.lime300, base: C.lime500, shadow: C.lime700, deco: 'bolt', tokens: 'lime-300 / lime-500 / lime-700' },
  orange: { key: 'orange', name: 'ORANGE', light: TANGERINE.t300, base: TANGERINE.t500, shadow: TANGERINE.t700, deco: 'dots', tokens: 'PROPOSED tangerine-300 #FFBE73 / tangerine-500 #FF9131 / tangerine-700 #DB661B', exception: true },
};
/** Token-only alternative for the fourth car (no new token, but it reads yellow, not orange). Preview only. */
export const ALT_YELLOW = { key: 'yellow', name: 'YELLOW', light: C.sunny300, base: C.sunny500, shadow: C.sunny700, deco: 'dots', tokens: 'sunny-300 / sunny-500 / sunny-700' };
export const CAR_ORDER = ['red', 'blue', 'green', 'orange'];
/** Ramp shape for ui.banner(): { light, base, shadow }. */
export const carRamp = (k) => { const c = typeof k === 'string' ? CARS[k] : k; return { light: c.light, base: c.base, shadow: c.shadow }; };

// ---------------- helpers ----------------
const sk = (w = 2.3) => `fill="none" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;
/** Polyline arc (the path DSL has no A command, and every point must stay deformable). */
function arcPts(cx, cy, r, a0, a1, n = 10) {
  const p = [];
  for (let i = 0; i <= n; i++) { const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180; p.push(`${r2(cx + Math.cos(a) * r)} ${r2(cy + Math.sin(a) * r)}`); }
  return 'M' + p.join('L');
}
function hullD(x0 = 65, y0 = 73, x1 = 137, y1 = 127, fr = 24, rr = 18) {
  const kf = fr * 0.4477, kr = rr * 0.4477;
  return `M${x0 + rr} ${y0}L${x1 - fr} ${y0}C${x1 - kf} ${y0} ${x1} ${y0 + kf} ${x1} ${y0 + fr}L${x1} ${y1 - fr}C${x1} ${y1 - kf} ${x1 - kf} ${y1} ${x1 - fr} ${y1}` +
    `L${x0 + rr} ${y1}C${x0 + kr} ${y1} ${x0} ${y1 - kr} ${x0} ${y1 - rr}L${x0} ${y0 + rr}C${x0} ${y0 + kr} ${x0 + kr} ${y0} ${x0 + rr} ${y0}Z`;
}
export const HULL = hullD();

// ---------------- driver face (upright: head centre 0,0, radius 18, y down) ----------------
const HEAD_R = 18;
function face(expr) {
  const E = [{ x: -5.6, y: 0.8 }, { x: 5.6, y: 0.8 }], RX = 3.3, RY = 4.6;
  const hl = (e, k = 1, dx = 0, dy = 0) => `<path d="${circleD(e.x - RX * 0.3 * k + dx, e.y - RY * 0.36 * k + dy, RX * 0.46 * k)}" fill="${C.cream50}"/>` +
    `<path d="${circleD(e.x + RX * 0.32 * k + dx, e.y + RY * 0.4 * k + dy, RX * 0.2 * k)}" fill="${C.cream50}"/>`;
  const oval = (e, k = 1) => `<path d="${ellipseD(e.x, e.y, RX * k, RY * k)}" fill="${INK}"/>` + hl(e, k);
  const blush = (op = 0.9) => [-1, 1].map((s) => `<path d="${ellipseD(s * 10.4, 6.6, 3.1, 1.9)}" fill="${C.coral300}" opacity="${op}"/>`).join('');
  const closedUp = (e) => `<path d="M${e.x - 3.4} ${e.y + 1.6}Q${e.x} ${e.y - 3.6} ${e.x + 3.4} ${e.y + 1.6}" ${sk(2.3)}/>`;
  const open = (d, tongue) => { const id = uid('bm'); return `<clipPath id="${id}"><path d="${d}"/></clipPath><path d="${d}" fill="${INK}" stroke="${INK}" stroke-width="1.2" stroke-linejoin="round"/>` + (tongue ? `<path clip-path="url(#${id})" d="${tongue}" fill="${C.coral500}"/>` : ''); };
  const smile = `<path d="M-3.4 7.8Q0 11.2 3.4 7.8" ${sk(2.2)}/>`;
  const grin = open('M-4.8 7.2Q0 8.2 4.8 7.2C4.8 10.8 2.5 12.8 0 12.8C-2.5 12.8 -4.8 10.8 -4.8 7.2Z', ellipseD(0.4, 12.6, 3, 2));
  const wobble = `<path d="M-4.4 9.2Q-2.2 7 0 9.2Q2.2 11.4 4.4 9.2" ${sk(2.2)}/>`;
  const white = (e, k = 1.12, px = 0, py = 0) => `<path d="${ellipseD(e.x, e.y, RX * k, RY * k)}" fill="${C.cream50}" stroke="${INK}" stroke-width="1.9"/><path d="${circleD(e.x + px, e.y + py, 1.55)}" fill="${INK}"/>`;
  const spiral = (e) => { const p = []; for (let i = 0; i <= 26; i++) { const t = i / 26, a = t * Math.PI * 4 + 0.5, r = 0.6 + t * RX * 1.05; p.push(`${r2(e.x + Math.cos(a) * r)} ${r2(e.y + Math.sin(a) * r * 1.25)}`); } return `<path d="M${p.join('L')}" ${sk(1.7)}/>`; };
  const out = [];
  switch (expr) {
    case 'smile': out.push(oval(E[0]), oval(E[1]), blush(), smile); break;
    case 'happy': out.push(oval(E[0]), oval(E[1]), blush(), grin); break;
    case 'blink': out.push(...E.map((e) => `<path d="M${e.x - 3.2} ${e.y + 0.8}Q${e.x} ${e.y + 2.2} ${e.x + 3.2} ${e.y + 0.8}" ${sk(2.3)}/>`), blush(), smile); break;
    case 'determined':
      out.push(oval(E[0], 0.92), oval(E[1], 0.92),
        `<path d="M-9 -5.4L-2.4 -2.8M9 -5.4L2.4 -2.8" ${sk(2.5)}/>`, blush(0.7),
        `<path d="${rrectD(-4.8, 7.4, 9.6, 4.4, 2.2)}" fill="${C.cream50}" stroke="${INK}" stroke-width="1.8"/><path d="M-4.4 9.6L4.4 9.6" ${sk(1.2)}/>`);
      break;
    case 'whee':
      E.forEach((e) => out.push(`<path d="${ellipseD(e.x, e.y, RX * 1.06, RY * 1.06)}" fill="${INK}"/><path d="${starD(e.x - RX * 0.28, e.y - RY * 0.3, RX * 0.72, RX * 0.24, 4)}" fill="${C.cream50}"/><path d="${circleD(e.x + RX * 0.36, e.y + RY * 0.46, RX * 0.2)}" fill="${C.cream50}"/>`));
      out.push(blush(1), open(ellipseD(0, 9.8, 3.4, 3.6), ellipseD(0, 12.6, 2.6, 1.8)));
      break;
    case 'shock': out.push(white(E[0]), white(E[1]), open(ellipseD(0, 9.6, 2.5, 3.3), ellipseD(0, 12, 2, 1.4))); break;
    case 'oof':
      out.push(`<path d="M-8 -2.4L-3.4 0.8L-8 4" ${sk(2.4)}/><path d="M8 -2.4L3.4 0.8L8 4" ${sk(2.4)}/>`, blush(1), wobble);
      break;
    case 'dazed': out.push(spiral(E[0]), spiral(E[1]), blush(0.8), wobble); break;
    case 'panic':
      out.push(white(E[0], 1.18, 0, -1.6), white(E[1], 1.18, 0, -1.6),
        open('M-5 7.4Q-2.5 6 0 7.4Q2.5 6 5 7.4C5 11.6 2.6 13.4 0 13.4C-2.6 13.4 -5 11.6 -5 7.4Z', ellipseD(0, 13.2, 3, 2)),
        `<path d="M13.6 -9.4C15.6 -6.6 16.4 -5 16.4 -3.8A2.8 2.8 0 0 1 10.8 -3.8C10.8 -5 11.6 -6.6 13.6 -9.4Z" fill="${C.cream50}" stroke="${INK}" stroke-width="1.5" stroke-linejoin="round"/>`);
      break;
    case 'cheer':
      out.push(closedUp(E[0]), closedUp(E[1]), blush(1), open('M-5.6 6.6Q0 7.8 5.6 6.6C5.6 11 3 13.6 0 13.6C-3 13.6 -5.6 11 -5.6 6.6Z', ellipseD(0, 13.6, 3.6, 2.4)));
      break;
    case 'ko':
      E.forEach((e) => out.push(`<path d="M${e.x - 2.8} ${e.y - 2.8}L${e.x + 2.8} ${e.y + 2.8}M${e.x + 2.8} ${e.y - 2.8}L${e.x - 2.8} ${e.y + 2.8}" ${sk(2.3)}/>`));
      out.push(blush(0.5), wobble);
      break;
    default: throw new Error(`unknown driver expression ${expr}`);
  }
  return out.join('');
}
export const EXPRESSIONS = ['smile', 'happy', 'blink', 'determined', 'whee', 'shock', 'oof', 'dazed', 'panic', 'cheer', 'ko'];

/** Driver head, upright (face up = -y), centre (0,0). Helmet in the car colour, goggles pushed up on the dome. */
export function head(col, expr = 'smile') {
  const r = HEAD_R, clip = uid('bh');
  return `<path d="${circleD(0, 0, r + 2.4)}" fill="${INK}"/>` +
    `<clipPath id="${clip}"><path d="${circleD(0, 0, r)}"/></clipPath><g clip-path="url(#${clip})">` +
    `<rect x="-30" y="-30" width="60" height="60" fill="${col.shadow}"/><path d="${circleD(-2.2, -2.2, r)}" fill="${col.base}"/>` +
    `<path d="${ellipseD(-7, -9.5, 9, 5, -32)}" fill="${col.light}"/></g>` +
    `<path d="${ellipseD(0, 3.4, 14, 12)}" fill="${C.cream100}" stroke="${INK}" stroke-width="1.8"/>` +
    `<path d="${ellipseD(-1.2, 1.6, 10.5, 8.6)}" fill="${C.cream50}" opacity="0.55"/>` +
    `<g clip-path="url(#${clip})"><path d="M-20 -9.4Q0 -13.4 20 -9.4" fill="none" stroke="${INK}" stroke-width="4.6"/><path d="M-20 -9.4Q0 -13.4 20 -9.4" fill="none" stroke="${C.grape900}" stroke-width="1.6"/></g>` +
    [-5.4, 5.4].map((x) => `<path d="${ellipseD(x, -10.6, 4, 3.2)}" fill="${C.lilac100}" stroke="${INK}" stroke-width="1.9"/><path d="${ellipseD(x - 1.2, -11.6, 1.4, 0.9, -20)}" fill="${C.cream50}"/>`).join('') +
    `<path d="${ellipseD(-12.6, -3.2, 1.7, 3.2, 20)}" fill="${C.cream50}"/>` +
    face(expr);
}

// ---------------- hood decoration (cream paint) ----------------
function decoD(kind) {
  switch (kind) {
    case 'stripes': return [rrectD(116, 91.2, 20, 5, 2.5), rrectD(116, 103.8, 20, 5, 2.5)];
    case 'star': return [starD(126.5, 100, 8.4, 3.8, 5, 0)];
    case 'bolt': return ['M121 88.6L131.6 96.6L126.8 98.4L132.4 111.4L120.6 101.8L125.6 100.4Z'];
    case 'dots': return [circleD(122.5, 90.6, 3.2), circleD(130.4, 100, 3.2), circleD(122.5, 109.4, 3.2)];
    default: return [];
  }
}

// Hands for each arm pose: [shoulder, hand] pairs in sprite units (before body deformation), hand radius.
const ARMS = {
  wheel: { pts: [[[84, 87], [109.5, 89.5]], [[84, 113], [109.5, 110.5]]], r: 4.4 },
  cheer: { pts: [[[82, 86], [95, 63]], [[82, 114], [95, 137]]], r: 5.6 },
  cheer2: { pts: [[[82, 86], [102, 65]], [[82, 114], [88, 138]]], r: 5.6 },
  panic: { pts: [[[82, 86], [101, 71]], [[82, 114], [95, 130]]], r: 5 },
  panic2: { pts: [[[82, 86], [93, 70]], [[82, 114], [103, 128]]], r: 5 },
  none: { pts: [], r: 0 },
};

function scarfD(len, phase, amp) {
  const n = 12, top = [], bot = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = 72 - len * t, y = 104 + amp * Math.sin(phase + t * 3.4) * t + 2 * t, w = 5 - 1.6 * t;
    top.push(`${r2(x)} ${r2(y - w)}`); bot.unshift(`${r2(x)} ${r2(y + w)}`);
  }
  return `M${top.join('L')}L${bot.join('L')}Z`;
}
function scarfLine(len, phase, amp) {
  const p = [];
  for (let i = 1; i <= 11; i++) { const t = i / 12; p.push(`${r2(72 - len * t)} ${r2(104 + amp * Math.sin(phase + t * 3.4) * t + 2 * t)}`); }
  return 'M' + p.join('L');
}

/**
 * Draw one car (200 x 200 unit box).
 * colour: key of CARS or a colour object. expr: driver face. arms: ARMS key.
 * sx, sy: stretch along / across the driving axis (about pivotX). front (0..1) + widen: squash of the front half
 * (bumper impact). ring: 'follow' (ring deforms with the body) | 'fixed'. rot, scale, dx, dy: whole-car transform.
 * head: { dx, dy, rot, s }. wheel: wheel jiggle (units). scarf: { len, phase, amp }. blur: [deg, ...] spin smear.
 * dark: 0..1 grape overlay (falling). fade: 0..1 opacity. hidden: draw nothing.
 */
export function car(o = {}) {
  if (o.hidden) return '';
  const col = typeof o.colour === 'string' ? CARS[o.colour] : o.colour ?? CARS.red;
  const { expr = 'smile', arms = 'wheel', sx = 1, sy = 1, pivotX = 100, front = 1, widen = 0, ring = 'follow', rot = 0, scale = 1, dx = 0, dy = 0, head: hd = {}, wheel = 0, scarf, blur, dark = 0, fade = 1 } = o;
  const frontFn = front !== 1 || widen ? (x, y) => { const u = Math.max(0, x - 100); return [x > 100 ? 100 + u * front : x, 100 + (y - 100) * (1 + widen * Math.min(1, u / 50))]; } : null;
  const bodyFn = compose(frontFn, sx !== 1 || sy !== 1 ? axisScale(pivotX, 100, sx, sy, 0) : null);
  const ringFn = ring === 'fixed' ? null : bodyFn;
  const B = (d) => deform(d, bodyFn), RG = (d) => (ringFn ? deform(d, ringFn) : d);
  const p = [];
  // 1. rubber bumper ring (the collision circle)
  const rc = uid('br');
  p.push(`<path d="${RG(circleD(100, 100, K.R))}" fill="${INK}"/>`,
    `<path d="${RG(circleD(100, 100, K.ringFill))}" fill="${C.cream300}"/>`,
    `<clipPath id="${rc}"><path d="${RG(circleD(100, 100, K.ringFill))}"/></clipPath><path clip-path="url(#${rc})" d="${RG(circleD(97.4, 97.4, K.ringFill))}" fill="${C.cream100}"/>`,
    `<path d="${RG(arcPts(100, 100, 44, 196, 254))}" fill="none" stroke="${C.cream50}" stroke-width="3.2" stroke-linecap="round"/>`,
    `<path d="${Array.from({ length: 16 }, (_, i) => { const a = ((i + 0.5) / 16) * Math.PI * 2; return RG(`M${r2(100 + Math.cos(a) * 41.6)} ${r2(100 + Math.sin(a) * 41.6)}L${r2(100 + Math.cos(a) * 46.4)} ${r2(100 + Math.sin(a) * 46.4)}`); }).join('')}" stroke="${C.cream300}" stroke-width="1.8" stroke-linecap="round"/>`,
    `<path d="${RG(circleD(100, 100, K.ringInner))}" fill="${INK}"/>`,
    `<path d="${RG(circleD(100, 100, K.deck))}" fill="${C.grape700}"/>`);
  // 2. wheels peeking out from under the body (inside the ring)
  const wheels = [[81, 72.4, wheel], [81, 127.6, -wheel], [119, 72.4, -wheel], [119, 127.6, wheel]];
  p.push(wheels.map(([x, y, j]) => `<path d="${B(rrectD(x - 7 + j, y - 4, 14, 8, 3.6))}" fill="${INK}"/><path d="${B(`M${x - 4 + j} ${y}L${x + 4 + j} ${y}`)}" stroke="${C.grape500}" stroke-width="1.8" stroke-linecap="round"/>`).join(''));
  // 2b. spin smear (rotated hull silhouettes, under the body)
  if (blur) p.push(blur.map((a, i) => `<path d="${B(deform(HULL, rotateAbout(100, 100, a)))}" fill="${col.light}" opacity="${r2(0.5 - i * 0.18)}"/>`).join(''));
  // 3. body shell with cel shading
  const hull = B(HULL), hc = uid('bb');
  p.push(`<path d="${hull}" fill="${INK}" stroke="${INK}" stroke-width="${K.ow * 2}" stroke-linejoin="round"/>`,
    `<clipPath id="${hc}"><path d="${hull}"/></clipPath><g clip-path="url(#${hc})">` +
    `<rect x="0" y="0" width="200" height="200" fill="${col.shadow}"/>` +
    `<path d="${B(ellipseD(97, 96.6, 40, 27.4))}" fill="${col.base}"/>` +
    `<path d="${B(ellipseD(92, 80, 36, 8.6))}" fill="${col.light}"/></g>`,
    `<path d="${B(ellipseD(76, 79.4, 6.4, 2.8, -18))}" fill="${C.cream50}"/><path d="${B(circleD(86.4, 77.4, 1.6))}" fill="${C.cream50}"/>`);
  // 4. cockpit recess
  p.push(`<path d="${B(rrectD(69, 80, 48, 40, 17))}" fill="${col.shadow}" stroke="${INK}" stroke-width="2.2"/>`,
    `<path d="${B('M76 117.6L104 117.6Q114.6 117.6 114.6 107')}" fill="none" stroke="${col.base}" stroke-width="1.8" stroke-linecap="round"/>`);
  // 5. hood paint + headlights
  p.push(decoD(col.deco).map((d) => `<path d="${B(d)}" fill="${C.cream50}"/>`).join(''),
    [[131.4, 82.6], [131.4, 117.4]].map(([x, y]) => `<path d="${B(ellipseD(x, y, 2.5, 4, 0))}" fill="${C.cream50}" stroke="${INK}" stroke-width="1.6"/>`).join(''));
  // 6. steering wheel
  p.push(`<path d="${B(rrectD(108, 88.4, 5.6, 23.2, 2.8))}" fill="${C.grape900}" stroke="${INK}" stroke-width="2"/>`);
  // 7. scarf (behind the head)
  if (scarf) {
    const sd = B(scarfD(scarf.len, scarf.phase ?? 0, scarf.amp ?? 3));
    p.push(`<path d="${sd}" fill="${C.cream50}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>`,
      `<path d="${B(scarfLine(scarf.len, scarf.phase ?? 0, scarf.amp ?? 3))}" fill="none" stroke="${col.base}" stroke-width="1.6" stroke-linecap="round"/>`);
  }
  // 8. arms (under the head) and hands (over)
  const A = ARMS[arms] ?? ARMS.none;
  const armD = A.pts.map(([s, h]) => B(`M${s[0]} ${s[1]}L${h[0]} ${h[1]}`)).join('');
  if (A.pts.length) p.push(`<path d="${armD}" fill="none" stroke="${INK}" stroke-width="8.2" stroke-linecap="round"/><path d="${armD}" fill="none" stroke="${col.base}" stroke-width="3.6" stroke-linecap="round"/>`);
  // 9. head (uniform transform so the face stays round and readable)
  const [hx, hy] = bodyFn ? bodyFn(86, 100) : [86, 100];
  const hs = hd.s ?? 1;
  p.push(`<g transform="translate(${r2(hx + (hd.dx ?? 0))} ${r2(hy + (hd.dy ?? 0))}) rotate(${r2(90 + (hd.rot ?? 0))}) scale(${r2(hs)})">${head(col, expr)}</g>`);
  if (A.pts.length) p.push(A.pts.map(([, h]) => { const [x, y] = bodyFn ? bodyFn(h[0], h[1]) : h; return `<path d="${circleD(x, y, A.r)}" fill="${col.light}" stroke="${INK}" stroke-width="2.2"/>`; }).join(''));
  // 10. falling: darken the whole silhouette
  if (dark > 0) p.push(`<path d="${RG(circleD(100, 100, K.R))}" fill="${C.grape900}" opacity="${r2(dark)}"/>`);
  let body = p.join('');
  if (rot || scale !== 1 || dx || dy) body = `<g transform="translate(${r2(100 + dx)} ${r2(100 + dy)}) rotate(${r2(rot)}) scale(${r2(scale)}) translate(-100 -100)">${body}</g>`;
  return fade < 1 ? `<g opacity="${r2(fade)}">${body}</g>` : body;
}

/** Round player chip (64 x 64 box): driver head in a ring of the car colour. out = eliminated (KO face, dimmed). */
export function chip(colour, { cx = 32, cy = 31, d = 60, expr = 'smile', out = false } = {}) {
  const col = typeof colour === 'string' ? CARS[colour] : colour, r = d / 2, k = d / 60, clip = uid('bc');
  return `<path d="${circleD(cx, cy + 3 * k, r)}" fill="${INK}"/>` +
    `<path d="${circleD(cx, cy, r)}" fill="${out ? C.lilac300 : col.base}" stroke="${INK}" stroke-width="${r2(3 * k)}"/>` +
    `<path d="${ellipseD(cx - r * 0.5, cy - r * 0.62, r * 0.2, r * 0.1, -35)}" fill="${C.cream50}" opacity="0.9"/>` +
    `<path d="${circleD(cx, cy, r - 6 * k)}" fill="${C.cream50}" stroke="${INK}" stroke-width="${r2(2.5 * k)}"/>` +
    `<clipPath id="${clip}"><path d="${circleD(cx, cy, r - 6 * k)}"/></clipPath>` +
    `<g clip-path="url(#${clip})"><g transform="translate(${r2(cx)} ${r2(cy + 4 * k)}) scale(${r2(1.12 * k)})">${head(col, out ? 'ko' : expr)}</g>` +
    (out ? `<path d="${circleD(cx, cy, r)}" fill="${C.grape900}" opacity="0.4"/>` : '') + `</g>`;
}
