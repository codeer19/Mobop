// The MOBOP volleyball (v2 gameplay). One parametric 3D ball: every sprite, frame and preview is
// drawn by this file, so seams, colours and outline never drift.
//
// Local box: 200 x 200, centre (100, 100), radius 90, light from the top-left.
// The seam layout is the classic volleyball one: 6 panel groups of 3 strips, arranged like the
// faces of a cube, with the strips of neighbouring groups perpendicular to each other.
// Seams live on a real sphere and are projected orthographically, so a rotation of the sphere
// (spin sheet) makes them roll around the ball the way a real spinning ball does.
import { C } from './tokens.mjs';
import { uid, deform, ellipseD, circleD, axisScale, compose, r2 } from './lib.mjs';

export const BALL = { cx: 100, cy: 100, r: 90 };
/** Ink outline, 4% of the drawn diameter (2r + outline). */
export const BALL_OW = 7.5;
const SEAM_W = 4.6;

/** Panel colour ramps: light / base / shadow. Two accents that are neither team colour. */
export const BALL_RAMPS = {
  cream: { light: C.cream50, base: C.cream100, shadow: C.cream300 },
  sunny: { light: C.sunny300, base: C.sunny500, shadow: C.sunny700 },
  grape: { light: C.grape300, base: C.grape500, shadow: C.grape700 },
};
// Strip colours per panel group: [outer, middle, outer]. "+" groups carry sunny, "-" groups grape.
// The 120-degree rotation about the (1,1,1) diagonal maps every "+" group onto the next one,
// so the pattern repeats every 120 degrees and an 8-frame spin of 15-degree steps loops exactly.
const STRIPS = { '1': ['cream', 'sunny', 'cream'], '-1': ['cream', 'grape', 'cream'] };

// ---------------- tiny 3D helpers ----------------
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Rodrigues rotation matrix about unit axis k by angle a (rad). */
function axisAngle(k, a) {
  const [x, y, z] = norm(k), c = Math.cos(a), s = Math.sin(a), t = 1 - c;
  return [
    [t * x * x + c, t * x * y - s * z, t * x * z + s * y],
    [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
    [t * x * z - s * y, t * y * z + s * x, t * z * z + c],
  ];
}
const mul = (A, B) => A.map((row) => [0, 1, 2].map((j) => row[0] * B[0][j] + row[1] * B[1][j] + row[2] * B[2][j]));
const apply = (M, v) => [dot(M[0], v), dot(M[1], v), dot(M[2], v)];
/** Rotation that turns unit vector u onto unit vector v. */
function align(u, v) {
  u = norm(u); v = norm(v);
  const ax = cross(u, v), s = Math.hypot(...ax), c = dot(u, v);
  return s < 1e-9 ? [[1, 0, 0], [0, 1, 0], [0, 0, 1]] : axisAngle(ax, Math.atan2(s, c));
}

// The spin axis is the (1,1,1) diagonal of the panel cube. On screen it points up-left and
// towards the viewer, so the seams visibly roll while the ball spins. +x right, +y up, +z viewer.
const SPIN_AXIS = [1, 1, 1];
const VIEW = mul(axisAngle([0, 0, 1], -0.12), align(SPIN_AXIS, [-0.6, 0.62, 0.5]));
/** Spin angle (deg) of the "hero" orientation used by the main sprite. */
export const HERO_SPIN = 0;

// ---------------- panels on the sphere ----------------
const EDGES = [-45, -15, 15, 45].map((d) => Math.tan((d * Math.PI) / 180)); // equal 30-degree strips
const N = 22; // samples per panel side

/** Point on panel group (axis a, sign s) at tan-coordinates (t, u). */
function groupPoint(a, s, t, u) {
  const v = [0, 0, 0];
  v[a] = 1; v[(a + 1) % 3] = t; v[(a + 2) % 3] = u;
  return norm([v[0] * s, v[1] * s, v[2] * s]);
}
const lerpTan = (t0, t1, k) => Math.tan(Math.atan(t0) + (Math.atan(t1) - Math.atan(t0)) * k);

/** 18 panels: { colour, sides: [[p3,...] x4] } with the boundary going around. */
const PANELS = (() => {
  const out = [];
  for (const s of [1, -1]) for (let a = 0; a < 3; a++) for (let i = 0; i < 3; i++) {
    const t0 = EDGES[i], t1 = EDGES[i + 1];
    const side = (fn) => Array.from({ length: N + 1 }, (_, k) => fn(k / N));
    const sides = [
      side((k) => groupPoint(a, s, lerpTan(t0, t1, k), -1)),
      side((k) => groupPoint(a, s, t1, lerpTan(-1, 1, k))),
      side((k) => groupPoint(a, s, lerpTan(t1, t0, k), 1)),
      side((k) => groupPoint(a, s, t0, lerpTan(1, -1, k))),
    ];
    out.push({ colour: STRIPS[String(s)][i], sides });
  }
  return out;
})();

/**
 * Draw the volleyball.
 * @param {object} o
 *  spin: deg of rotation about the ball's own spin axis (seams roll; light stays top-left)
 *  sAlong, sAcross, axis: squash/stretch about the centre, axis angle in deg (0 = horizontal)
 *  tilt: extra in-plane rotation of the seams in deg (engine-style roll)
 * @returns SVG body for the 200 x 200 box
 */
export function volleyball({ spin = HERO_SPIN, sAlong = 1, sAcross = 1, axis = 0, tilt = 0 } = {}) {
  const { cx, cy, r } = BALL;
  const M = mul(axisAngle([0, 0, 1], (-tilt * Math.PI) / 180), mul(VIEW, axisAngle(SPIN_AXIS, (spin * Math.PI) / 180)));
  const squash = (sAlong !== 1 || sAcross !== 1) ? axisScale(cx, cy, sAlong, sAcross, axis) : null;
  const P2 = compose(squash);
  const D = (d) => deform(d, squash);
  const proj = (p) => {
    const q = apply(M, p);
    return { x: cx + r * q[0], y: cy - r * q[1], z: q[2] };
  };
  // points behind the ball slide onto the rim, so a panel that wraps around the edge stays one shape
  const rimClamp = ({ x, y, z }) => {
    if (z >= 0) return [x, y];
    const dx = x - cx, dy = y - cy, l = Math.hypot(dx, dy) || 1;
    return [cx + (dx / l) * r, cy + (dy / l) * r];
  };
  const pt = (p) => P2(p[0], p[1]).map(r2).join(' ');

  const panelPaths = { cream: [], sunny: [], grape: [] };
  const seams = [];
  for (const pn of PANELS) {
    const ring = pn.sides.flatMap((sd, i) => (i ? sd.slice(1) : sd)).map(proj);
    if (!ring.some((q) => q.z > 0.02)) continue;
    panelPaths[pn.colour].push('M' + ring.map((q) => pt(rimClamp(q))).join('L') + 'Z');
    // seams: visible runs, cut into short pieces whose width follows the foreshortening
    for (const sd of pn.sides) {
      const q = sd.map(proj);
      for (let k = 0; k < q.length - 1; k += 2) {
        const seg = q.slice(k, k + 3);
        const zMin = Math.min(...seg.map((p) => p.z));
        if (zMin <= 0.015) continue;
        const zAvg = seg.reduce((s, p) => s + p.z, 0) / seg.length;
        const w = SEAM_W * (0.42 + 0.58 * Math.sqrt(zAvg));
        seams.push({ d: 'M' + seg.map((p) => pt([p.x, p.y])).join('L'), w: r2(w) });
      }
    }
  }

  const ball = D(circleD(cx, cy, r));
  const bClip = uid('vb'), sClip = uid('vs'), lClip = uid('vl');
  // cel shading: lit cap (top-left), base, hard shadow crescent (bottom-right)
  const shadowRegion = D(circleD(cx, cy, r + 30)) + D(circleD(cx - 19, cy - 21, r - 2));
  const lightRegion = D(ellipseD(cx - 38, cy - 40, 44, 32, -42));
  const fills = (tone) => Object.entries(panelPaths).map(([k, ds]) => (ds.length ? `<path d="${ds.join('')}" fill="${BALL_RAMPS[k][tone]}"/>` : '')).join('');
  // seams by width bucket keep the SVG small
  const byW = {};
  for (const s of seams) (byW[s.w] ??= []).push(s.d);
  const seamSvg = Object.entries(byW).map(([w, ds]) =>
    `<path d="${ds.join('')}" fill="none" stroke="${C.ink}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`).join('');

  return `<clipPath id="${bClip}"><path d="${ball}"/></clipPath>` +
    `<clipPath id="${sClip}"><path d="${shadowRegion}" clip-rule="evenodd"/></clipPath>` +
    `<clipPath id="${lClip}"><path d="${lightRegion}"/></clipPath>` +
    `<path d="${ball}" fill="${C.cream50}"/>` +
    `<g clip-path="url(#${bClip})">` +
      fills('base') +
      `<g clip-path="url(#${lClip})">${fills('light')}</g>` +
      `<g clip-path="url(#${sClip})">${fills('shadow')}</g>` +
      // gloss: a cream ellipse plus a dot, top-left. Drawn under the seams so they stay unbroken.
      `<path d="${D(ellipseD(cx - 42, cy - 42, 23, 12.5, -42))}" fill="${C.cream50}"/>` +
      `<path d="${D(circleD(cx - 14, cy - 66, 6))}" fill="${C.cream50}"/>` +
      seamSvg +
    `</g>` +
    `<path d="${ball}" fill="none" stroke="${C.ink}" stroke-width="${BALL_OW}" stroke-linejoin="round"/>`;
}

/** Floor shadow ellipse for the ball (ink 18%), centred under (x, floorY). */
export const ballFloorShadow = (x, y, rx, ry = rx * 0.2) => `<path d="${ellipseD(x, y, rx, ry)}" fill="${C.ink}" opacity="0.18"/>`;
