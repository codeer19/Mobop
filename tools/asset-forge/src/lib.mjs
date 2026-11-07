import { Resvg } from '@resvg/resvg-js';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const FONTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fonts');
export const OUT = path.join(ROOT, 'design-preview');

const FONT_FILES = ['LilitaOne-Regular.ttf', 'Nunito-700.ttf', 'Nunito-800.ttf', 'Nunito-900.ttf']
  .map((f) => path.join(FONTS_DIR, f));

let idn = 0;
/** Unique SVG id so composed documents never collide. */
export const uid = (p = 'i') => `${p}_${(idn++).toString(36)}`;

export const r2 = (n) => Math.round(n * 100) / 100;

// ---------- path DSL: absolute M/L/C/Q/Z only, so every point can be deformed ----------
/** Parse "M x y C ... Z" into [{c:'M', p:[x,y]}, ...] */
export function parse(d) {
  const tok = d.match(/[MLCQZ]|-?\d*\.?\d+(?:e-?\d+)?/gi) ?? [];
  const out = [];
  let i = 0;
  while (i < tok.length) {
    const c = tok[i++].toUpperCase();
    const n = { M: 2, L: 2, C: 6, Q: 4, Z: 0 }[c];
    if (n === undefined) throw new Error(`bad path token ${c}`);
    const p = tok.slice(i, i + n).map(Number);
    i += n;
    out.push({ c, p });
    // implicit repeats (e.g. "C a b c d e f a b c d e f")
    while (n && i < tok.length && !/[MLCQZ]/i.test(tok[i])) {
      out.push({ c: c === 'M' ? 'L' : c, p: tok.slice(i, i + n).map(Number) });
      i += n;
    }
  }
  return out;
}
export const toD = (segs) => segs.map((s) => s.c + s.p.map(r2).join(' ')).join('');
/** Apply fn(x,y)->[x,y] to every control point. */
export function deform(d, fn) {
  if (!fn) return d;
  const segs = parse(d).map((s) => {
    const p = [];
    for (let k = 0; k < s.p.length; k += 2) p.push(...fn(s.p[k], s.p[k + 1]));
    return { c: s.c, p };
  });
  return toD(segs);
}
export function ellipseD(cx, cy, rx, ry, rot = 0) {
  const k = 0.5523;
  const pts = [
    [cx + rx, cy], [cx + rx, cy + ry * k], [cx + rx * k, cy + ry], [cx, cy + ry],
    [cx - rx * k, cy + ry], [cx - rx, cy + ry * k], [cx - rx, cy],
    [cx - rx, cy - ry * k], [cx - rx * k, cy - ry], [cx, cy - ry],
    [cx + rx * k, cy - ry], [cx + rx, cy - ry * k], [cx + rx, cy],
  ];
  const a = (rot * Math.PI) / 180;
  const R = ([x, y]) => [cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a), cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a)];
  const q = pts.map(R).map((p) => p.map(r2).join(' '));
  return `M${q[0]}C${q[1]} ${q[2]} ${q[3]}C${q[4]} ${q[5]} ${q[6]}C${q[7]} ${q[8]} ${q[9]}C${q[10]} ${q[11]} ${q[12]}Z`;
}
export const circleD = (cx, cy, r) => ellipseD(cx, cy, r, r);
export function rrectD(x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  const k = r * 0.4477; // 1 - 0.5523
  return `M${x + r} ${y}L${x + w - r} ${y}C${x + w - k} ${y} ${x + w} ${y + k} ${x + w} ${y + r}L${x + w} ${y + h - r}` +
    `C${x + w} ${y + h - k} ${x + w - k} ${y + h} ${x + w - r} ${y + h}L${x + r} ${y + h}C${x + k} ${y + h} ${x} ${y + h - k} ${x} ${y + h - r}` +
    `L${x} ${y + r}C${x} ${y + k} ${x + k} ${y} ${x + r} ${y}Z`;
}
/** Star / burst polygon with rounded-ish points. */
export function starD(cx, cy, rOut, rIn, n, rot = -90) {
  const pts = [];
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? rIn : rOut;
    const a = ((rot + (i * 180) / n) * Math.PI) / 180;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return 'M' + pts.map((p) => p.map(r2).join(' ')).join('L') + 'Z';
}

// ---------- affine helpers used for squash & stretch ----------
/** Scale about anchor (ax, ay) along an axis rotated by angle deg. */
export function axisScale(ax, ay, sAlong, sAcross, angleDeg = 90) {
  const a = (angleDeg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return (x, y) => {
    const dx = x - ax, dy = y - ay;
    const u = dx * c + dy * s, v = -dx * s + dy * c;
    const U = u * sAlong, V = v * sAcross;
    return [ax + U * c - V * s, ay + U * s + V * c];
  };
}
export const compose = (...fns) => (x, y) => fns.reduce((p, f) => (f ? f(p[0], p[1]) : p), [x, y]);
export const translate = (tx, ty) => (x, y) => [x + tx, y + ty];
export const shearX = (k, ay) => (x, y) => [x + k * (ay - y), y];
export const rotateAbout = (cx, cy, deg) => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return (x, y) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
};

// ---------- documents ----------
// Element-level `opacity` forces resvg to render an off-screen layer, and some layer/clip
// combinations crash resvg 2.6.2 (geom.rs unwrap). Fill/stroke opacity looks the same for
// single shapes and needs no layer, so leaf shapes are rewritten. Groups keep `opacity`.
const flattenOpacity = (s) =>
  s.replace(/<(path|rect|ellipse|circle)\b([^>]*?)(?<![-\w])opacity="([\d.]+)"/g, '<$1$2fill-opacity="$3" stroke-opacity="$3"');

export const svgDoc = (w, h, body, { bg } = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
  (bg ? `<rect width="${w}" height="${h}" fill="${bg}"/>` : '') + flattenOpacity(body) + '</svg>';

/** Place a sub-drawing (made for a w×h box) into a target rect. */
export const place = (inner, w, h, x, y, W, H = (W * h) / w) =>
  `<svg x="${r2(x)}" y="${r2(y)}" width="${r2(W)}" height="${r2(H)}" viewBox="0 0 ${w} ${h}" overflow="visible">${inner}</svg>`;

export function renderPng(svg, width) {
  if (process.env.FORGE_DEBUG) process.stderr.write('render ' + (renderPng.label ?? '') + '\n');
  const r = new Resvg(svg, {
    fitTo: width ? { mode: 'width', value: Math.round(width) } : { mode: 'original' },
    font: { fontFiles: FONT_FILES, loadSystemFonts: false, defaultFontFamily: 'Nunito' },
    shapeRendering: 2, textRendering: 2, imageRendering: 0,
  });
  return r.render().asPng();
}

export const written = [];
/** Write svg (+ optional png sizes). sizes = [{suffix, width}] */
export async function emit(rel, svg, sizes = [{ suffix: '', width: null }]) {
  const base = path.join(OUT, rel);
  renderPng.label = rel;
  await mkdir(path.dirname(base), { recursive: true });
  await writeFile(base + '.svg', svg);
  written.push({ file: rel + '.svg', format: 'SVG' });
  for (const s of sizes) {
    const png = renderPng(svg, s.width);
    await writeFile(base + s.suffix + '.png', png);
    const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
    written.push({ file: rel + s.suffix + '.png', format: 'PNG', w, h });
  }
}
export async function emitPngOnly(rel, svg, width) {
  renderPng.label = rel;
  const base = path.join(OUT, rel);
  await mkdir(path.dirname(base), { recursive: true });
  const png = renderPng(svg, width);
  await writeFile(base + '.png', png);
  written.push({ file: rel + '.png', format: 'PNG', w: png.readUInt32BE(16), h: png.readUInt32BE(20) });
}

/** Clip a drawing to its own w x h box (nested svgs overflow otherwise). */
export const clipBox = (w, h, body, r = 0) => { const id = uid('cb'); return `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${r}" fill="#fff"/></mask><g mask="url(#${id})">${body}</g>`; };
