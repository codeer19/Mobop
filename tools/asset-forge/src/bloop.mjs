// The one and only Bloop rig. Every slime in MOBOP is drawn by this file.
// Local box: 200 x 200, ground line y = 192, light from top-left.
import { C, RAMP } from './tokens.mjs';
import {
  uid, deform, ellipseD, circleD, starD, compose, axisScale, translate, rotateAbout, shearX, r2,
} from './lib.mjs';

export const OW = 5; // outline width (~2.7% of character height)
const GROUND = 192;

// ---------------- body ----------------
/** Dome with a three-scallop ghost skirt. c1/c2 = x of the two notches. */
export function bodyD({ c1 = 75, c2 = 125, cuspY = 176, left = 23, right = 177, top = 40 } = {}) {
  const mid = (left + right) / 2;
  const bR = (right + c2) / 2, wR = right - c2;
  const bM = (c1 + c2) / 2, wM = c2 - c1;
  const bL = (c1 + left) / 2, wL = c1 - left;
  const n = (v) => r2(v);
  return `M${left} 164C${left - 4} 98 ${n(mid - 58)} ${top} ${n(mid)} ${top}` +
    `C${n(mid + 58)} ${top} ${right + 4} 98 ${right} 164` +
    `C${right} 181 ${n(bR + wR * 0.27)} 191 ${n(bR)} 191C${n(bR - wR * 0.23)} 191 ${n(c2 + wR * 0.08)} ${cuspY + 8} ${c2} ${cuspY}` +
    `C${n(c2 - wM * 0.08)} ${cuspY + 8} ${n(bM + wM * 0.27)} 192 ${n(bM)} 192C${n(bM - wM * 0.27)} 192 ${n(c1 + wM * 0.08)} ${cuspY + 8} ${c1} ${cuspY}` +
    `C${n(c1 - wL * 0.08)} ${cuspY + 8} ${n(bL + wL * 0.23)} 191 ${n(bL)} 191C${n(bL - wL * 0.27)} 191 ${left} 181 ${left} 164Z`;
}

// ---------------- tufts (top shapes, one per character) ----------------
const TUFTS = {
  // Bloop: a single droplet that leans right and curls at the tip
  curl: { d: ['M62 58C77 50 83 38 86 26C90 10 104 3 119 3C137 3 149 14 145 27C142 37 129 39 125 32C122 27 116 27 113 33C111 39 114 46 128 54Z'] },
  // Pip: two little round drops
  twin: { d: ['M74 58C66 42 70 24 82 21C93 23 96 41 92 56Z', 'M108 56C104 41 107 23 118 21C130 24 134 42 126 58Z'] },
  // Splash: a wave crest breaking to the left, plus a flying droplet
  wave: { d: ['M118 54C122 34 106 16 82 13C71 12 63 18 66 25C68.5 30.5 76 29 80 28.5C90 27.5 88 42 84 54Z', 'M128 30C123 24 125 16 131 13C137 17 138 25 134 30C132.5 31.5 129.5 31.5 128 30Z'] },
  // Jam: three soft flame points
  flame: { d: ['M70 58C66 44 70 32 77 23C82 31 85 37 90 40C91 27 96 15 103 8C109 19 112 30 113 40C118 35 123 29 128 23C134 33 135 46 130 58Z'] },
  // Zest: a leaf on a stem (leaf uses its own lime ramp)
  leaf: { d: ['M96 50C95 42 97 35 101 29L106 31C103 37 102 43 103 50Z'], leaf: 'M101 31C99 18 110 7 131 5C134 21 122 32 101 31Z' },
};

// ---------------- face parts ----------------
const INK = C.ink;
const strokeAttrs = (w = 5.5) => `fill="none" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;

function faceSvg(expr, f, D, ramp) {
  // f: { lx, rx, ey, ls, rs, mx, my, one } (one = side view, right eye only)
  const out = [];
  const eyes = f.one ? [{ x: f.rx, s: f.rs, side: 1 }] : [{ x: f.lx, s: f.ls, side: -1 }, { x: f.rx, s: f.rs, side: 1 }];
  const ERX = 10.5, ERY = 14.5;
  const hl = (x, y, s, big = 1) =>
    `<path d="${D(circleD(x - 3.2 * s, y - 6, 4.3 * big))}" fill="${C.cream50}"/>` +
    `<path d="${D(circleD(x + 3.6 * s, y + 5.2, 2.1 * big))}" fill="${C.cream50}"/>`;
  const ovalEye = (e, ry = ERY, big = 1) =>
    `<path d="${D(ellipseD(e.x, f.ey, ERX * e.s, ry))}" fill="${INK}"/>` + hl(e.x, f.ey, e.s, big);

  const blush = () => eyes.map((e) =>
    `<path d="${D(ellipseD(e.x + e.side * 16 * e.s, f.ey + 17, 8.5 * e.s, 4.6))}" fill="${C.coral300}" opacity="0.85"/>`).join('');

  const mx = f.mx, my = f.my, ms = f.ms ?? 1; // mouth scale (x)
  const X = (dx) => r2(mx + dx * ms);

  switch (expr) {
    case 'neutral':
      out.push(eyes.map((e) => ovalEye(e)).join(''), blush());
      out.push(`<path d="${D(`M${X(-7)} ${my}Q${mx} ${my + 6} ${X(7)} ${my}`)}" ${strokeAttrs()}/>`);
      break;
    case 'happy': {
      out.push(eyes.map((e) => ovalEye(e)).join(''), blush());
      const id = uid('m');
      const m = `M${X(-12)} ${my - 3}Q${mx} ${my - 1} ${X(12)} ${my - 3}C${X(12)} ${my + 6} ${X(6)} ${my + 12} ${mx} ${my + 12}C${X(-6)} ${my + 12} ${X(-12)} ${my + 6} ${X(-12)} ${my - 3}Z`;
      out.push(`<clipPath id="${id}"><path d="${D(m)}"/></clipPath>`,
        `<path d="${D(m)}" fill="${INK}" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>`,
        `<path clip-path="url(#${id})" d="${D(ellipseD(mx, my + 12, 8 * ms, 5.5))}" fill="${C.coral500}"/>`);
      break;
    }
    case 'excited': {
      // sparkle eyes + wide-open cheering mouth
      out.push(eyes.map((e) =>
        `<path d="${D(ellipseD(e.x, f.ey - 1, ERX * 1.08 * e.s, ERY * 1.12))}" fill="${INK}"/>` +
        `<path d="${D(starD(e.x - 3 * e.s, f.ey - 6, 6.4, 2.1, 4, -90))}" fill="${C.cream50}"/>` +
        `<path d="${D(circleD(e.x + 4 * e.s, f.ey + 6, 2.2))}" fill="${C.cream50}"/>`).join(''), blush());
      const id = uid('m');
      const m = `M${X(-14)} ${my - 5}Q${mx} ${my - 2} ${X(14)} ${my - 5}C${X(14)} ${my + 9} ${X(7)} ${my + 17} ${mx} ${my + 17}C${X(-7)} ${my + 17} ${X(-14)} ${my + 9} ${X(-14)} ${my - 5}Z`;
      out.push(`<clipPath id="${id}"><path d="${D(m)}"/></clipPath>`,
        `<path d="${D(m)}" fill="${INK}" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>`,
        `<path clip-path="url(#${id})" d="${D(ellipseD(mx, my + 17, 10 * ms, 7))}" fill="${C.coral500}"/>`);
      break;
    }
    case 'angry': {
      eyes.forEach((e) => {
        const id = uid('e');
        // lid cut slants down toward the centre of the face
        const inner = e.side === -1 ? 1 : -1;
        const xa = e.x - 16, xb = e.x + 16;
        const ya = f.ey - 4 + (inner === -1 ? 6 : -4) * (e.side === -1 ? -1 : 1);
        const yb = f.ey - 4 + (inner === -1 ? -4 : 6) * (e.side === -1 ? -1 : 1);
        const cut = `M${xa} ${ya}L${xb} ${yb}L${xb} ${f.ey + 30}L${xa} ${f.ey + 30}Z`;
        out.push(`<clipPath id="${id}"><path d="${D(cut)}"/></clipPath>`,
          `<g clip-path="url(#${id})"><path d="${D(ellipseD(e.x, f.ey + 1, ERX * e.s, ERY))}" fill="${INK}"/>` +
          `<path d="${D(circleD(e.x - 2.5 * e.s, f.ey + 1, 3.6))}" fill="${C.cream50}"/></g>`,
          `<path d="${D(`M${xa + 3} ${ya - 3.5}L${xb - 3} ${yb - 3.5}`)}" ${strokeAttrs(6.5)}/>`);
      });
      out.push(blush());
      out.push(`<path d="${D(`M${X(-10)} ${my + 7}Q${mx} ${my - 4} ${X(10)} ${my + 7}`)}" ${strokeAttrs(6)}/>`);
      break;
    }
    case 'shocked': {
      eyes.forEach((e) => {
        out.push(`<path d="${D(ellipseD(e.x, f.ey - 1, 12.5 * e.s, 14.5))}" fill="${C.cream50}" stroke="${INK}" stroke-width="4.5"/>`,
          `<path d="${D(circleD(e.x + 0.5 * e.s, f.ey + 1, 4.6))}" fill="${INK}"/>`);
      });
      out.push(`<path d="${D(ellipseD(mx, my + 6, 7.5 * ms, 10))}" fill="${INK}"/>`,
        `<path d="${D(ellipseD(mx, my + 11, 4.6 * ms, 3.6))}" fill="${C.coral500}"/>`);
      break;
    }
    case 'sad': {
      out.push(eyes.map((e) => `<path d="${D(ellipseD(e.x, f.ey + 2, ERX * e.s, ERY - 1))}" fill="${INK}"/>` +
        `<path d="${D(circleD(e.x - 3 * e.s, f.ey - 3, 5))}" fill="${C.cream50}"/>` +
        `<path d="${D(circleD(e.x + 3.5 * e.s, f.ey + 7, 2.6))}" fill="${C.cream50}"/>` +
        // worried brows: high at the centre of the face
        `<path d="${D(`M${e.x + e.side * 10} ${f.ey - 18}Q${e.x} ${f.ey - 22} ${e.x - e.side * 9} ${f.ey - 26}`)}" ${strokeAttrs(5.5)}/>`).join(''), blush());
      out.push(`<path d="${D(`M${X(-8)} ${my + 7}Q${mx} ${my} ${X(8)} ${my + 7}`)}" ${strokeAttrs()}/>`);
      // tear under the right eye
      const t = eyes[eyes.length - 1];
      const tx = t.x + 7 * t.s, ty = f.ey + 16;
      out.push(`<path d="${D(`M${tx} ${ty}C${tx + 4} ${ty + 6} ${tx + 6} ${ty + 10} ${tx} ${ty + 13}C${tx - 6} ${ty + 10} ${tx - 4} ${ty + 6} ${tx} ${ty}Z`)}" fill="${C.cyan300}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`);
      break;
    }
    case 'mischievous': {
      eyes.forEach((e) => {
        const id = uid('e');
        const lid = f.ey - 3 + (e.side === 1 ? -3 : 0);
        out.push(`<clipPath id="${id}"><path d="${D(`M${e.x - 16} ${lid}L${e.x + 16} ${lid + 2 * e.side}L${e.x + 16} ${f.ey + 30}L${e.x - 16} ${f.ey + 30}Z`)}"/></clipPath>`,
          `<g clip-path="url(#${id})"><path d="${D(ellipseD(e.x, f.ey, ERX * e.s, ERY))}" fill="${INK}"/>` +
          `<path d="${D(circleD(e.x + 2.5 * e.s, f.ey + 2, 3.4))}" fill="${C.cream50}"/></g>`,
          `<path d="${D(`M${e.x - 12 * e.s} ${lid}L${e.x + 12 * e.s} ${lid + 2 * e.side}`)}" ${strokeAttrs(5.5)}/>`);
        // one brow raised (right eye only)
        if (e.side === 1) {
          const by = f.ey - 25;
          out.push(`<path d="${D(`M${e.x - 9 * e.s} ${by + 4}Q${e.x} ${by - 3} ${e.x + 10 * e.s} ${by + 1}`)}" ${strokeAttrs(5)}/>`);
        }
      });
      out.push(blush());
      // lopsided smirk with the tongue poking out of one corner
      out.push(`<path d="${D(`M${X(4)} ${my + 5}C${X(8)} ${my + 13} ${X(13)} ${my + 11} ${X(12)} ${my + 4}Z`)}" fill="${C.coral500}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`,
        `<path d="${D(`M${X(-11)} ${my + 1}Q${X(0)} ${my + 9} ${X(13)} ${my - 3}`)}" ${strokeAttrs()}/>`);
      break;
    }
    case 'dizzy': {
      eyes.forEach((e) => {
        const s = 8;
        out.push(`<path d="${D(`M${e.x - s} ${f.ey - s}L${e.x + s} ${f.ey + s}M${e.x + s} ${f.ey - s}L${e.x - s} ${f.ey + s}`)}" ${strokeAttrs(6)}/>`);
      });
      out.push(blush(), `<path d="${D(`M${X(-10)} ${my + 4}Q${X(-5)} ${my} ${mx} ${my + 4}Q${X(5)} ${my + 8} ${X(10)} ${my + 4}`)}" ${strokeAttrs(5)}/>`);
      break;
    }
    case 'closed': { // blink / content
      eyes.forEach((e) => out.push(`<path d="${D(`M${e.x - 9 * e.s} ${f.ey + 2}Q${e.x} ${f.ey + 9} ${e.x + 9 * e.s} ${f.ey + 2}`)}" ${strokeAttrs(5.5)}/>`));
      out.push(blush(), `<path d="${D(`M${X(-7)} ${my}Q${mx} ${my + 6} ${X(7)} ${my}`)}" ${strokeAttrs()}/>`);
      break;
    }
    default: throw new Error(`unknown expression ${expr}`);
  }
  return out.join('');
}

// ---------------- arms ----------------
const ARMS = {
  none: [],
  side: [[22, 138, 14, 9, 20], [178, 138, 14, 9, -20]],
  up: [[30, 86, 9, 17, -28], [170, 86, 9, 17, 28]],
  cheer: [[27, 78, 9.5, 19, -22], [173, 78, 9.5, 19, 22]],
  down: [[24, 168, 13, 8, 28], [176, 168, 13, 8, -28]],
  reach: [[22, 132, 11, 9, 15], [186, 100, 13, 10, -30]],
  wave: [[22, 138, 14, 9, 20], [172, 78, 9.5, 19, 24]],
  brace: [[20, 122, 13, 11, 0], [180, 122, 13, 11, 0]],
};

// ---------------- views ----------------
const VIEWS = {
  front: { body: {}, face: { lx: 77.5, rx: 122.5, ey: 112, ls: 1, rs: 1, mx: 100, my: 131 }, tuftDx: 0 },
  threequarter: { body: { c1: 88, c2: 140 }, face: { lx: 96, rx: 137, ey: 112, ls: 0.88, rs: 0.78, mx: 118, my: 131, ms: 0.9 }, tuftDx: -6 },
  side: { body: { c1: 98, c2: 150, top: 41 }, face: { rx: 150, ey: 112, rs: 0.72, mx: 166, my: 131, ms: 0.62, one: true }, tuftDx: -5 },
};

/**
 * Render a slime.
 * @param {object} o
 *  ramp: 'lime'|'coral'|'cyan'|'grape'|'sunny'   tuft: key of TUFTS
 *  expr, view, arms
 *  sx, sy: squash/stretch about the ground point   axis: stretch axis angle (deg, 90 = vertical)
 *  lift: px above ground   rot: deg   lean: shear
 *  shadow: draw ground shadow   puddle: defeat puddle
 */
export function slime(o = {}) {
  const {
    ramp: rampName = 'lime', tuft = 'curl', expr = 'happy', view = 'front', arms = 'none',
    sx = 1, sy = 1, axis = 90, lift = 0, rot = 0, lean = 0, shadow = true, puddle = false, flip = false,
  } = o;
  const R = RAMP[rampName];
  const V = VIEWS[view];
  const anchorY = axis === 90 ? GROUND : 116;
  const fn = compose(
    flip ? (x, y) => [200 - x, y] : null,
    lean ? shearX(lean, GROUND) : null,
    (sx !== 1 || sy !== 1) ? axisScale(100, anchorY, axis === 90 ? sy : sx, axis === 90 ? sx : sy, axis) : null,
    rot ? rotateAbout(100, 120, rot) : null,
    lift ? translate(0, -lift) : null,
  );
  const D = (d) => deform(d, fn);

  const tf = TUFTS[tuft];
  const tdx = V.tuftDx;
  const tuftShapes = tf.d.map((d) => D(deform(d, (x, y) => [x + tdx, y])));
  const leafD = tf.leaf ? D(deform(tf.leaf, (x, y) => [x + tdx, y])) : null;
  const body = D(bodyD(V.body));
  const armShapes = (ARMS[arms] ?? []).map(([x, y, rx, ry, rr]) => D(ellipseD(x, y, rx, ry, rr)));
  const puddleD = puddle ? deform('M10 193C4 188 12 182 26 183C34 177 50 180 60 180C80 176 120 176 140 179C152 175 170 178 176 183C190 182 198 190 190 195C176 200 150 199 126 199C106 201 78 200 56 199C36 199 16 198 10 193Z', flip ? (x, y) => [200 - x, y] : null) : null;
  const shapes = [...(puddleD ? [puddleD] : []), ...armShapes, ...tuftShapes, body];

  const clip = uid('c');
  const parts = [];

  // ground shadow & puddle (not deformed by lift; they stay on the floor)
  const groundFn = compose(flip ? (x, y) => [200 - x, y] : null);
  if (shadow) {
    const k = Math.max(0.45, 1 - lift / 260);
    const w = 66 * k * Math.max(sx, 0.85);
    parts.push(`<path d="${deform(ellipseD(100, GROUND + 2, w, 8.5 * k), groundFn)}" fill="${C.ink}" opacity="0.18"/>`);
  }
  // 1) outline: every shape stroked double width, so the union gets one clean outline
  parts.push(`<g fill="${C.ink}" stroke="${C.ink}" stroke-width="${OW * 2}" stroke-linejoin="round">${shapes.map((d) => `<path d="${d}"/>`).join('')}${leafD ? `<path d="${leafD}"/>` : ''}</g>`);
  // 2) leaf (Zest) sits under the body fill but over the outline
  if (leafD) {
    const lc = uid('c');
    parts.push(`<clipPath id="${lc}"><path d="${leafD}"/></clipPath><path d="${leafD}" fill="${C.lime700}"/>` +
      `<path clip-path="url(#${lc})" d="${D(ellipseD(112 + tdx, 15, 22, 13, -25))}" fill="${C.lime500}"/>` +
      `<path d="${D(`M${104 + tdx} 29Q${115 + tdx} 18 ${127 + tdx} 9`)}" fill="none" stroke="${C.lime900}" stroke-width="2.5" stroke-linecap="round"/>`);
  }
  // 3) cel-shaded fill: shadow tone everywhere, base tone lit from the top-left, light rim, gloss
  parts.push(`<clipPath id="${clip}">${shapes.map((d) => `<path d="${d}"/>`).join('')}</clipPath>`);
  parts.push(`<g clip-path="url(#${clip})">` +
    `<rect x="-200" y="-200" width="600" height="600" fill="${R.shadow}"/>` +
    `<path d="${D(ellipseD(89, 99, 80, 83))}" fill="${R.base}"/>` +
    `<path d="${D(ellipseD(105 + tdx, 21, 27, 17, 8))}" fill="${R.base}"/>` +
    `<path d="${D(ellipseD(67, 82, 40, 30, -35))}" fill="${R.light}"/>` +
    // jelly bubbles in the shaded side
    `<path d="${D(circleD(148, 150, 5.5))}" fill="${R.light}" opacity="0.75"/>` +
    `<path d="${D(circleD(137, 166, 3.2))}" fill="${R.light}" opacity="0.75"/>` +
    `</g>`);
  // gloss highlight (top-left)
  parts.push(`<path d="${D(ellipseD(58, 76, 15, 8.5, -48))}" fill="${C.cream50}"/>`,
    `<path d="${D(circleD(79, 56, 4.6))}" fill="${C.cream50}"/>`);
  // tuft gloss
  parts.push(`<path d="${D(deform(ellipseD(92, 26, 3.6, 8, 22), (x, y) => [x + tdx, y]))}" fill="${C.cream50}" opacity="${tuft === 'leaf' ? 0 : 0.95}"/>`);

  // 4) face
  parts.push(faceSvg(expr, V.face, D, R));
  return parts.join('');
}

/** Bloop = the lime slime with the curl. */
export const bloop = (o = {}) => slime({ ramp: 'lime', tuft: 'curl', ...o });

export const FRIENDS = {
  bloop: { name: 'Bloop', ramp: 'lime', tuft: 'curl' },
  pip: { name: 'Pip', ramp: 'coral', tuft: 'twin' },
  splash: { name: 'Splash', ramp: 'cyan', tuft: 'wave' },
  jam: { name: 'Jam', ramp: 'grape', tuft: 'flame' },
  zest: { name: 'Zest', ramp: 'sunny', tuft: 'leaf' },
};
