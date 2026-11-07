// Glyph outlines for logos (so letters can be bent, bounced and extruded), plus <text> helpers for UI.
import opentypeNs from 'opentype.js';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { FONTS_DIR, deform, uid, r2 } from './lib.mjs';
import { C } from './tokens.mjs';

const opentype = opentypeNs.parse ? opentypeNs : opentypeNs.default;
const cache = {};
export function font(file = 'LilitaOne-Regular.ttf') {
  if (!cache[file]) {
    const buf = readFileSync(path.join(FONTS_DIR, file));
    cache[file] = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  }
  return cache[file];
}

/**
 * Lay out glyphs. Returns [{ d, x0, x1 }] in absolute coords with baseline at y.
 * fx(i, n) -> { dy, rot, scale } for bouncy per-letter placement.
 */
export function glyphs(text, { size = 100, x = 0, y = 0, tracking = 0, anchor = 'start', file, fx } = {}) {
  const f = font(file);
  const scale = size / f.unitsPerEm;
  const chars = [...text];
  const advs = chars.map((ch) => f.charToGlyph(ch).advanceWidth * scale);
  const total = advs.reduce((a, b) => a + b, 0) + tracking * (chars.length - 1);
  let cx = anchor === 'middle' ? x - total / 2 : anchor === 'end' ? x - total : x;
  const out = [];
  chars.forEach((ch, i) => {
    const g = f.charToGlyph(ch);
    const p = g.getPath(cx, y, size);
    let d = p.toPathData(2);
    const e = fx ? fx(i, chars.length) : null;
    if (e && d) {
      const mx = cx + advs[i] / 2, my = y - size * 0.35;
      const a = ((e.rot ?? 0) * Math.PI) / 180, s = e.scale ?? 1;
      d = deform(d, (px, py) => {
        const dx = (px - mx) * s, dy = (py - my) * s;
        return [mx + dx * Math.cos(a) - dy * Math.sin(a), my + dx * Math.sin(a) + dy * Math.cos(a) + (e.dy ?? 0)];
      });
    }
    if (d) out.push({ d, x0: cx, x1: cx + advs[i], ch });
    cx += advs[i] + tracking;
  });
  return { list: out, width: total };
}

/**
 * Chunky arcade title: ink outer outline, extruded block, two-tone face, inner gloss.
 * ramp: { face, band, side } colours.  warp: optional (x,y)->[x,y] applied to every glyph.
 */
export function titleText(text, o) {
  const { size, x, y, anchor = 'middle', tracking = 0, face, band, side, outline = size * 0.13, depth = size * 0.1, fx, warp, gloss = true, file } = o;
  const { list } = glyphs(text, { size, x, y, anchor, tracking, fx, file });
  const ds = list.map((g) => (warp ? deform(g.d, warp) : g.d));
  const all = ds.join('');
  const shift = (d, dy) => deform(d, (px, py) => [px, py + dy]);
  const steps = Math.max(2, Math.ceil(depth / 2));
  const ext = [];
  for (let k = steps; k >= 1; k--) ext.push(shift(all, (depth * k) / steps));
  const clip = uid('t');
  const top = Math.min(...ds.flatMap((d) => (d.match(/-?\d+\.?\d*/g) ?? []).filter((_, i) => i % 2 === 1).map(Number)));
  const bandY = top + (y - top) * 0.46;
  return [
    // outer ink silhouette (face + extrusion)
    `<g stroke="${C.ink}" stroke-width="${r2(outline * 2)}" stroke-linejoin="round" fill="${C.ink}"><path d="${all}"/>${ext.map((d) => `<path d="${d}"/>`).join('')}</g>`,
    // extrusion
    `<g fill="${side}" stroke="${side}" stroke-width="1.5" stroke-linejoin="round">${ext.map((d) => `<path d="${d}"/>`).join('')}</g>`,
    // face
    `<clipPath id="${clip}"><path d="${all}"/></clipPath>`,
    `<path d="${all}" fill="${face}"/>`,
    `<g clip-path="url(#${clip})">` + (band ? `<path d="M${x - 4000} ${r2(bandY)}Q${x} ${r2(bandY + size * 0.08)} ${x + 4000} ${r2(bandY)}L${x + 4000} ${y + size}L${x - 4000} ${y + size}Z" fill="${band}"/>` : '') +
    `<path d="${all}" fill="none" stroke="${C.ink}" stroke-width="${r2(Math.max(2, outline * 0.32))}" stroke-linejoin="round"/>`,
    gloss ? list.map((g, i) => {
      // small gloss tick on the upper-left of each letter
      const nums = (ds[i].match(/-?\d+\.?\d*/g) ?? []).map(Number);
      const xs = nums.filter((_, k) => k % 2 === 0), ys = nums.filter((_, k) => k % 2 === 1);
      const gx = Math.min(...xs) + size * 0.1, gy = Math.min(...ys) + size * 0.12;
      return `<ellipse cx="${r2(gx)}" cy="${r2(gy)}" rx="${r2(size * 0.035)}" ry="${r2(size * 0.07)}" transform="rotate(30 ${r2(gx)} ${r2(gy)})" fill="${C.cream50}" opacity="0.9"/>`;
    }).join('') : '',
    '</g>',
  ].join('');
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** Display text (Lilita One) with ink outline + drop, as live <text> so Figma keeps it editable. */
export function displayText(str, { x, y, size = 28, fill = C.cream50, anchor = 'middle', outline = size * 0.16, drop = size * 0.08, stroke = C.ink, ls = 0.5 } = {}) {
  const common = `x="${x}" font-family="Lilita One" font-size="${size}" text-anchor="${anchor}" letter-spacing="${ls}"`;
  return (drop ? `<text ${common} y="${r2(y + drop)}" fill="${stroke}" stroke="${stroke}" stroke-width="${r2(outline * 2)}" stroke-linejoin="round">${esc(str)}</text>` : '') +
    `<text ${common} y="${y}" fill="${fill}" stroke="${stroke}" stroke-width="${r2(outline * 2)}" stroke-linejoin="round" paint-order="stroke">${esc(str)}</text>`;
}

/** UI text (Nunito). */
export function uiText(str, { x, y, size = 17, weight = 800, fill = C.ink, anchor = 'start', ls = 0, opacity } = {}) {
  return `<text x="${x}" y="${y}" font-family="Nunito" font-weight="${weight}" font-size="${size}" text-anchor="${anchor}" letter-spacing="${ls}" fill="${fill}"${opacity ? ` opacity="${opacity}"` : ''}>${esc(str)}</text>`;
}
