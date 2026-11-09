// The Ghost Chase runner rig. Every frame of the ghost is drawn by this file, so proportions never drift.
// Local box: 120 x 120 rig units, ground line y = 116, anchor (feet centre) at (58, 116), faces right,
// light from the top-left. Silhouette (outer edge of the ink outline) is 105.2 units tall at rest.
// Deliberately unlike Bloop: cream (not lime), a round head that streams into ONE smooth wavy tail
// sweeping back to a flicked-up tip (no three-scallop skirt, no droplet on top), eyes set high (37%).
import { C } from './tokens.mjs';
import { uid, deform, ellipseD, circleD, starD, compose, axisScale, translate, rotateAbout, shearX, r2 } from './lib.mjs';

export const G = { box: 120, ground: 116, ax: 58, top: 14, ow: 3.2 };
/** Rest silhouette height in rig units (outline included). */
export const GHOST_SIL = G.ground - (G.top - G.ow);
const INK = C.ink;
const FC = { x: 80, y: 56 }; // face centre

// Body outline control points: [x, y, waveWeight, tailWeight]. Closed Catmull-Rom spline, clockwise from the crown.
const BASE = [
  [58, 14, 0, 0], [80, 17, 0, 0], [96, 31, 0, 0], [101, 51, 0, 0], [99, 71, 0, 0], [92, 89, 0, 0],
  [81, 103, 0.15, 0], [69, 110, 0.35, 0], [57, 107, 0.6, 0.05], [45, 111, 0.85, 0.15], [33, 107, 1, 0.3],
  [22, 105, 1, 0.5], [12, 97, 1, 0.8], [5, 87, 1, 1], [9, 81, 1, 1], [16, 86, 0.8, 0.8], [25, 88, 0.5, 0.5],
  [31, 77, 0.2, 0.15], [33, 57, 0, 0], [40, 31, 0, 0],
];

function closedSpline(P) {
  const n = P.length;
  let d = `M${r2(P[0][0])} ${r2(P[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = P[(i - 1 + n) % n], p1 = P[i], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
    d += `C${r2(p1[0] + (p2[0] - p0[0]) / 6)} ${r2(p1[1] + (p2[1] - p0[1]) / 6)} ${r2(p2[0] - (p3[0] - p1[0]) / 6)} ${r2(p2[1] - (p3[1] - p1[1]) / 6)} ${r2(p2[0])} ${r2(p2[1])}`;
  }
  return d + 'Z';
}

/** Body path. phase: tail wave phase (rad); wave: amplitude; tail: tip raise (+ up, - down). */
export const ghostBodyD = (phase = 0, wave = 2, tail = 0) =>
  closedSpline(BASE.map(([x, y, ww, tw]) => [x, y + ww * wave * Math.sin(phase + x * 0.13) - tw * tail]));

// Nub arms: [x, y, rx, ry, rot]
const ARMS = {
  none: [],
  run: [[33, 85, 6.5, 4.2, -25], [100, 80, 6, 4.2, 25]],
  run2: [[36, 81, 6.5, 4.2, -40], [99, 86, 6, 4.2, 5]],
  up: [[29, 56, 4.4, 7.4, -38], [104, 54, 4.4, 7.4, 38]],
  cheer: [[27, 50, 4.4, 7.8, -55], [106, 47, 4.4, 7.8, 55]],
  flail: [[30, 56, 7, 4.4, 35], [104, 44, 4.4, 7, 35]],
  forward: [[105, 90, 6.5, 4, 8], [29, 95, 6, 4, -12]],
  down: [[35, 92, 4.6, 6.5, 22], [97, 93, 4.6, 6.5, -22]],
};

const sk = (w = 3.6) => `fill="none" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;

function faceSvg(expr, D) {
  const E = [{ x: 70, y: 50, rx: 7.6, ry: 10.8 }, { x: 89.5, y: 49, rx: 6.4, ry: 10.2 }];
  const M = { x: 80.5, y: 68 };
  const out = [];
  const hl = (e, dx = 0, dy = 0) => `<path d="${D(circleD(e.x - e.rx * 0.32 + dx, e.y - e.ry * 0.38 + dy, e.rx * 0.44))}" fill="${C.cream50}"/>` +
    `<path d="${D(circleD(e.x + e.rx * 0.34 + dx, e.y + e.ry * 0.42 + dy, e.rx * 0.2))}" fill="${C.cream50}"/>`;
  const oval = (e, k = 1) => `<path d="${D(ellipseD(e.x, e.y, e.rx * k, e.ry * k))}" fill="${INK}"/>` + hl(e);
  const blush = (op = 0.85) => `<path d="${D(ellipseD(62.5, 64, 5.4, 3.1))}" fill="${C.coral300}" opacity="${op}"/>` +
    `<path d="${D(ellipseD(96.5, 63, 3.6, 2.9))}" fill="${C.coral300}" opacity="${op}"/>`;
  const closedUp = (e) => `<path d="${D(`M${e.x - e.rx * 0.85} ${e.y + 3}Q${e.x} ${e.y - 7} ${e.x + e.rx * 0.85} ${e.y + 3}`)}" ${sk(3.8)}/>`;
  const tongueMouth = (d, tongue) => {
    const id = uid('gm');
    return `<clipPath id="${id}"><path d="${D(d)}"/></clipPath><path d="${D(d)}" fill="${INK}" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>` +
      `<path clip-path="url(#${id})" d="${D(tongue)}" fill="${C.coral500}"/>`;
  };
  const fang = (x, y) => `<path d="${D(`M${x - 2.2} ${y - 0.4}L${x + 2.2} ${y - 0.4}L${x + 0.4} ${y + 3.6}Q${x} ${y + 4.3} ${x - 0.4} ${y + 3.6}Z`)}" fill="${C.cream50}"/>`;
  const wobble = `M${M.x - 6.5} ${M.y + 2}Q${M.x - 3.3} ${M.y - 2} ${M.x} ${M.y + 2}Q${M.x + 3.3} ${M.y + 6} ${M.x + 6.5} ${M.y + 2}`;
  const spiral = (e) => {
    const pts = [];
    for (let i = 0; i <= 30; i++) { const t = i / 30, a = t * Math.PI * 4.2 + 0.6, r = 1 + t * e.rx * 0.95; pts.push(`${r2(e.x + Math.cos(a) * r)} ${r2(e.y + Math.sin(a) * r * 1.25)}`); }
    return `<path d="${D('M' + pts.join('L'))}" ${sk(2.8)}/>`;
  };
  switch (expr) {
    case 'neutral':
      out.push(oval(E[0]), oval(E[1]), blush(), `<path d="${D(`M${M.x - 4.5} ${M.y}Q${M.x} ${M.y + 3.5} ${M.x + 4.5} ${M.y}`)}" ${sk(3.2)}/>`);
      break;
    case 'grin': // default run face: open grin with one tiny fang
      out.push(oval(E[0]), oval(E[1]), blush(),
        tongueMouth(`M${M.x - 6} ${M.y - 1.5}Q${M.x} ${M.y} ${M.x + 6} ${M.y - 1.5}C${M.x + 6} ${M.y + 4} ${M.x + 3.5} ${M.y + 7} ${M.x} ${M.y + 7}C${M.x - 3.5} ${M.y + 7} ${M.x - 6} ${M.y + 4} ${M.x - 6} ${M.y - 1.5}Z`, ellipseD(M.x + 0.5, M.y + 7, 4, 2.8)),
        fang(M.x - 2.6, M.y - 0.8));
      break;
    case 'mischief': { // half-lidded, one brow up, smirk + fang
      E.forEach((e, i) => {
        const id = uid('ge'), lid = e.y - 2 - (i ? 2 : 0);
        out.push(`<clipPath id="${id}"><path d="${D(`M${e.x - 12} ${lid}L${e.x + 12} ${lid + (i ? -1.5 : 1.5)}L${e.x + 12} ${e.y + 20}L${e.x - 12} ${e.y + 20}Z`)}"/></clipPath>`,
          `<g clip-path="url(#${id})"><path d="${D(ellipseD(e.x, e.y, e.rx, e.ry))}" fill="${INK}"/><path d="${D(circleD(e.x + 1.8, e.y + 2.4, e.rx * 0.34))}" fill="${C.cream50}"/></g>`,
          `<path d="${D(`M${e.x - e.rx - 1} ${lid}L${e.x + e.rx + 1} ${lid + (i ? -1.5 : 1.5)}`)}" ${sk(3.6)}/>`);
      });
      out.push(`<path d="${D(`M${E[1].x - 6} ${E[1].y - 14}Q${E[1].x - 1} ${E[1].y - 18} ${E[1].x + 3.5} ${E[1].y - 15.5}`)}" ${sk(3.2)}/>`, blush(),
        `<path d="${D(`M${M.x - 7} ${M.y}Q${M.x + 1} ${M.y + 5} ${M.x + 7.5} ${M.y - 3}`)}" ${sk(3.4)}/>`, fang(M.x - 3.2, M.y + 1.4));
      break;
    }
    case 'happy':
      out.push(closedUp(E[0]), closedUp(E[1]), blush(1), `<path d="${D(`M${M.x - 5} ${M.y - 1}Q${M.x} ${M.y + 5} ${M.x + 5} ${M.y - 1}`)}" ${sk(3.2)}/>`);
      break;
    case 'joy':
      out.push(closedUp(E[0]), closedUp(E[1]), blush(1),
        tongueMouth(`M${M.x - 7.5} ${M.y - 3}Q${M.x} ${M.y - 1} ${M.x + 7.5} ${M.y - 3}C${M.x + 7.5} ${M.y + 5} ${M.x + 4} ${M.y + 9} ${M.x} ${M.y + 9}C${M.x - 4} ${M.y + 9} ${M.x - 7.5} ${M.y + 5} ${M.x - 7.5} ${M.y - 3}Z`, ellipseD(M.x, M.y + 9, 5, 3.6)));
      break;
    case 'whee': // sparkle eyes, open "o"
      E.forEach((e) => out.push(`<path d="${D(ellipseD(e.x, e.y, e.rx * 1.06, e.ry * 1.06))}" fill="${INK}"/>` +
        `<path d="${D(starD(e.x - e.rx * 0.3, e.y - e.ry * 0.36, e.rx * 0.62, e.rx * 0.2, 4, -90))}" fill="${C.cream50}"/>` +
        `<path d="${D(circleD(e.x + e.rx * 0.36, e.y + e.ry * 0.44, e.rx * 0.2))}" fill="${C.cream50}"/>`));
      out.push(blush(1), tongueMouth(ellipseD(M.x, M.y + 2.5, 4.2, 5.2), ellipseD(M.x, M.y + 7, 3.4, 2.6)));
      break;
    case 'oops': // eyes wide, pupils look down, small o
      E.forEach((e) => out.push(`<path d="${D(ellipseD(e.x, e.y, e.rx, e.ry))}" fill="${INK}"/>` + hl(e, 0.5, 3.2)));
      out.push(blush(), `<path d="${D(ellipseD(M.x, M.y + 2, 2.8, 3.4))}" fill="${INK}"/>`);
      break;
    case 'squint': // landing: > < eyes
      out.push(`<path d="${D(`M${E[0].x - 5} ${E[0].y - 5}L${E[0].x + 4} ${E[0].y}L${E[0].x - 5} ${E[0].y + 5}`)}" ${sk(3.8)}/>`,
        `<path d="${D(`M${E[1].x + 4.5} ${E[1].y - 5}L${E[1].x - 4} ${E[1].y}L${E[1].x + 4.5} ${E[1].y + 5}`)}" ${sk(3.8)}/>`,
        blush(1), `<path d="${D(wobble)}" ${sk(3.2)}/>`);
      break;
    case 'cheeky': { // slide: wink + tongue out
      out.push(`<path d="${D(`M${E[0].x - 6} ${E[0].y + 1}Q${E[0].x} ${E[0].y - 6} ${E[0].x + 6} ${E[0].y + 1}`)}" ${sk(3.8)}/>`, oval(E[1], 1.05), blush(1));
      const t = `M${M.x - 1} ${M.y + 1.5}C${M.x - 1} ${M.y + 8} ${M.x + 7} ${M.y + 9} ${M.x + 7} ${M.y + 2}Z`;
      out.push(`<path d="${D(t)}" fill="${C.coral500}" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>`,
        `<path d="${D(`M${M.x - 7} ${M.y - 1}Q${M.x} ${M.y + 4.5} ${M.x + 8} ${M.y - 1.5}`)}" ${sk(3.4)}/>`);
      break;
    }
    case 'shock':
      E.forEach((e) => out.push(`<path d="${D(ellipseD(e.x, e.y, e.rx * 1.08, e.ry))}" fill="${C.cream50}" stroke="${INK}" stroke-width="3"/>` +
        `<path d="${D(circleD(e.x, e.y + 1, e.rx * 0.42))}" fill="${INK}"/>`));
      out.push(tongueMouth(ellipseD(M.x, M.y + 3, 3.8, 5.4), ellipseD(M.x, M.y + 7.5, 3, 2.4)));
      break;
    case 'dazed':
      out.push(spiral(E[0]), spiral({ ...E[1], rx: E[1].rx * 0.92 }), blush(), `<path d="${D(wobble)}" ${sk(3.2)}/>`);
      break;
    case 'ko':
      E.forEach((e) => { const s = e.rx * 0.78; out.push(`<path d="${D(`M${e.x - s} ${e.y - s}L${e.x + s} ${e.y + s}M${e.x + s} ${e.y - s}L${e.x - s} ${e.y + s}`)}" ${sk(3.8)}/>`); });
      out.push(blush(0.6), `<path d="${D(wobble)}" ${sk(3.2)}/>`,
        `<path d="${D(`M${M.x + 2} ${M.y + 3.5}C${M.x + 2} ${M.y + 8.5} ${M.x + 7.5} ${M.y + 8.5} ${M.x + 6.6} ${M.y + 2.8}Z`)}" fill="${C.coral500}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>`);
      break;
    default: throw new Error(`unknown ghost expression ${expr}`);
  }
  return out.join('');
}

/**
 * Draw the ghost (120 x 120 local box).
 * expr, arms (key or explicit list), sx/sy squash-stretch about the anchor, lean (shear, + = forward),
 * rot (deg, about the body centre), lift (units up), phase/wave/tail (tail motion), fade (0..1).
 */
export function ghost(o = {}) {
  const { expr = 'grin', arms = 'none', sx = 1, sy = 1, lean = 0, rot = 0, lift = 0, phase = 0, wave = 2, tail = 0, fade = 1 } = o;
  const fn = compose(
    lean ? shearX(lean, G.ground) : null,
    sx !== 1 || sy !== 1 ? axisScale(G.ax, G.ground, sy, sx, 90) : null,
    rot ? rotateAbout(64, 62, rot) : null,
    lift ? translate(0, -lift) : null,
  );
  const D = (d) => deform(d, fn);
  // the face squashes less than the body so it stays readable at 11 mm
  const fsx = 1 + (sx - 1) * 0.5, fsy = 1 + (sy - 1) * 0.6;
  const [fcx, fcy] = fn(FC.x, FC.y);
  const a = (rot * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
  const DF = (d) => deform(d, (x, y) => { const dx = (x - FC.x) * fsx, dy = (y - FC.y) * fsy; return [fcx + dx * ca - dy * sa, fcy + dx * sa + dy * ca]; });

  const body = D(ghostBodyD(phase, wave, tail));
  const armList = Array.isArray(arms) ? arms : ARMS[arms];
  const armShapes = armList.map(([x, y, rx, ry, rr]) => D(ellipseD(x, y, rx, ry, rr)));
  const shapes = [...armShapes, body];
  const clip = uid('gc');
  const p = [];
  p.push(`<g fill="${INK}" stroke="${INK}" stroke-width="${G.ow * 2}" stroke-linejoin="round">${shapes.map((d) => `<path d="${d}"/>`).join('')}</g>`);
  p.push(`<clipPath id="${clip}">${shapes.map((d) => `<path d="${d}"/>`).join('')}</clipPath>`);
  p.push(`<g clip-path="url(#${clip})">` +
    `<rect x="-200" y="-200" width="600" height="600" fill="${C.cream300}"/>` +
    `<path d="${D(ellipseD(60, 50, 43, 45))}" fill="${C.cream100}"/>` +
    `<path d="${D(ellipseD(22, 90, 12, 5.5, -28))}" fill="${C.cream100}"/>` +
    `<path d="${D(ellipseD(38, 30, 22, 15, -38))}" fill="${C.cream50}"/>` +
    `<path d="${D(ellipseD(54, 106, 26, 5))}" fill="${C.cream300}"/>` +
    `</g>`);
  // glossy highlight, top-left
  p.push(`<path d="${D(ellipseD(47, 28, 8, 4.4, -38))}" fill="${C.cream50}"/>`, `<path d="${D(circleD(60, 21, 2.6))}" fill="${C.cream50}"/>`);
  p.push(faceSvg(expr, DF));
  const body$ = p.join('');
  return fade < 1 ? `<g opacity="${r2(fade)}">${body$}</g>` : body$;
}
