import { C, RAMP } from './tokens.mjs';
import { titleText, glyphs, uiText, displayText } from './text.mjs';
import { bloop, slime } from './bloop.mjs';
import { uid, place, ellipseD, circleD, rrectD, starD, r2 } from './lib.mjs';

/** Mini Bloop head used as the first "O" of MOBOP. */
function bloopBall(cx, cy, r, { outline, depth }) {
  const clip = uid('b');
  const tuft = `M${cx + r * 0.05} ${cy - r * 0.9}C${cx + r * 0.1} ${cy - r * 1.35} ${cx + r * 0.45} ${cy - r * 1.55} ${cx + r * 0.75} ${cy - r * 1.42}C${cx + r * 0.98} ${cy - r * 1.3} ${cx + r * 0.9} ${cy - r * 1.05} ${cx + r * 0.68} ${cy - r * 1.1}C${cx + r * 0.52} ${cy - r * 1.14} ${cx + r * 0.48} ${cy - r * 1.0} ${cx + r * 0.52} ${cy - r * 0.82}Z`;
  const ball = circleD(cx, cy, r);
  const sh = (d, dy) => d.replace(/(-?\d+\.?\d*) (-?\d+\.?\d*)/g, (_, a, b) => `${a} ${r2(+b + dy)}`);
  return [
    `<g fill="${C.ink}" stroke="${C.ink}" stroke-width="${outline * 2}" stroke-linejoin="round"><path d="${ball}"/><path d="${tuft}"/><path d="${sh(ball, depth)}"/></g>`,
    `<path d="${sh(ball, depth)}" fill="${C.lime900}"/>`,
    `<clipPath id="${clip}"><path d="${ball}"/><path d="${tuft}"/></clipPath>`,
    `<g clip-path="url(#${clip})"><rect x="${cx - r * 2}" y="${cy - r * 2}" width="${r * 4}" height="${r * 4}" fill="${C.lime700}"/>` +
      `<path d="${ellipseD(cx - r * 0.1, cy - r * 0.12, r * 0.98, r * 1.0)}" fill="${C.lime500}"/>` +
      `<path d="${ellipseD(cx + r * 0.45, cy - r * 1.3, r * 0.4, r * 0.3)}" fill="${C.lime500}"/>` +
      `<path d="${ellipseD(cx - r * 0.42, cy - r * 0.45, r * 0.5, r * 0.36, -35)}" fill="${C.lime300}"/></g>`,
    `<path d="${ball}" fill="none" stroke="${C.ink}" stroke-width="${r2(outline * 0.32)}"/>`,
    `<path d="${ellipseD(cx - r * 0.55, cy - r * 0.48, r * 0.17, r * 0.09, -45)}" fill="${C.cream50}"/>`,
    // eyes
    ...[-1, 1].map((s) => `<path d="${ellipseD(cx + s * r * 0.3, cy + r * 0.02, r * 0.15, r * 0.21)}" fill="${C.ink}"/>` +
      `<path d="${circleD(cx + s * r * 0.3 - r * 0.05, cy - r * 0.07, r * 0.065)}" fill="${C.cream50}"/>`),
    `<path d="M${cx - r * 0.13} ${cy + r * 0.33}Q${cx} ${cy + r * 0.45} ${cx + r * 0.13} ${cy + r * 0.33}" fill="none" stroke="${C.ink}" stroke-width="${r * 0.075}" stroke-linecap="round"/>`,
    ...[-1, 1].map((s) => `<path d="${ellipseD(cx + s * r * 0.55, cy + r * 0.28, r * 0.13, r * 0.07)}" fill="${C.coral300}" opacity="0.85"/>`),
  ].join('');
}

const WORD_FX = (i) => ({ rot: [-7, 0, 4, -4, 7][i], dy: [4, -10, 2, -8, 4][i] });

/** MOBOP wordmark. Returns { w, h, body }. variant: 'light' (on dark bg) | 'dark' (on light bg) */
export function wordmark({ variant = 'light' } = {}) {
  const W = 1200, H = 420, size = 300, y = 300;
  const opts = { size, x: W / 2, y, anchor: 'middle', tracking: 6, fx: WORD_FX };
  const { list } = glyphs('MOBOP', opts);
  const o1 = list[1];
  const cx = (o1.x0 + o1.x1) / 2, r = size * 0.335, cy = y - size * 0.35 - 10;
  // draw every letter except the first O, then the Bloop ball in its place
  const parts = ['M', null, 'B', 'O', 'P'];
  const face = variant === 'light' ? C.cream50 : C.cream50;
  const side = variant === 'light' ? C.grape900 : C.grape700;
  const band = C.cream300;
  const body = parts.map((ch, i) => {
    if (!ch) return '';
    const g = list[i];
    return titleText(ch, { size, x: g.x0, y, anchor: 'start', face, band, side, fx: () => WORD_FX(i) });
  }).join('') + bloopBall(cx, cy, r, { outline: size * 0.13, depth: size * 0.1 });
  return { w: W, h: H, body };
}

/** Slime Volley game logo. */
export function slimeVolleyLogo() {
  const W = 1100, H = 820;
  const arc = (cx, k) => (x, y) => [x, y + k * ((x - cx) / 400) ** 2];
  const s1 = titleText('SLIME', {
    size: 250, x: W / 2 - 40, y: 470, tracking: 4, face: C.lime300, band: C.lime500, side: C.lime900,
    fx: (i) => ({ rot: [-6, -2, 3, -3, 5][i], dy: [8, -4, 0, -6, 6][i] }), warp: arc(W / 2, 46),
  });
  const s2 = titleText('VOLLEY', {
    size: 190, x: W / 2, y: 690, tracking: 4, face: C.sunny300, band: C.sunny500, side: '#B4720A',
    fx: (i) => ({ rot: [-5, 3, -2, 3, -3, 6][i], dy: [6, -4, 2, -5, 3, -2][i] }), warp: arc(W / 2, 40),
  });
  // Bloop arcing up out of the title: dashed flight path from the left, Bloop at the apex on the right
  const trail = `<path d="M170 270C280 110 520 60 770 150" fill="none" stroke="${C.cream50}" stroke-width="14" stroke-linecap="round" stroke-dasharray="2 34"/>`;
  const b = place(bloop({ expr: 'excited', arms: 'cheer', sx: 0.94, sy: 1.06, rot: 12, shadow: false }), 200, 200, 770, 50, 260);
  return { w: W, h: H, body: trail + s1 + s2 + b };
}

/** Square background art shared by the app icon & splash. */
function iconBackground(S) {
  const rays = [];
  const cx = S / 2, cy = S * 0.62;
  for (let i = 0; i < 16; i++) {
    const a0 = (i / 16) * Math.PI * 2, a1 = a0 + Math.PI / 16;
    if (i % 2) continue;
    rays.push(`M${cx} ${cy}L${r2(cx + Math.cos(a0) * S * 1.2)} ${r2(cy + Math.sin(a0) * S * 1.2)}L${r2(cx + Math.cos(a1) * S * 1.2)} ${r2(cy + Math.sin(a1) * S * 1.2)}Z`);
  }
  const clip = uid('ib');
  return `<clipPath id="${clip}"><rect width="${S}" height="${S}"/></clipPath><g clip-path="url(#${clip})">` +
    `<rect width="${S}" height="${S}" fill="${C.grape500}"/>` +
    `<path d="${rays.join('')}" fill="${C.grape700}" opacity="0.35"/>` +
    `<path d="${circleD(cx, cy, S * 0.36)}" fill="${C.grape300}" opacity="0.45"/>` +
    `<path d="M0 ${S * 0.86}C${S * 0.25} ${S * 0.8} ${S * 0.75} ${S * 0.8} ${S} ${S * 0.86}L${S} ${S}L0 ${S}Z" fill="${C.grape700}"/></g>`;
}

/** App icon (full-bleed square; Android masks it). Returns layers for adaptive icons too. */
export function appIcon() {
  const S = 1024;
  const fg = place(bloop({ expr: 'happy', arms: 'none', shadow: false, sx: 1.04, sy: 0.98 }), 200, 200, S * 0.17, S * 0.15, S * 0.66);
  const shadow = `<path d="${ellipseD(S / 2, S * 0.81, S * 0.24, S * 0.03)}" fill="${C.ink}" opacity="0.3"/>`;
  return {
    S,
    full: iconBackground(S) + shadow + fg,
    background: iconBackground(S),
    // adaptive foreground: art must sit in the central 66% safe zone
    foreground: place(bloop({ expr: 'happy', shadow: false }), 200, 200, S * 0.22, S * 0.2, S * 0.56),
  };
}

/** Slime Volley game tile (used on the game select card). */
export function gameIcon() {
  const S = 512;
  const clip = uid('g');
  const sky = `<rect width="${S}" height="${S}" fill="${C.lilac300}"/>` +
    `<path d="M0 300C90 270 160 290 256 270C350 250 420 280 512 262L512 512L0 512Z" fill="${C.lilac100}"/>`;
  const cloud = (x, y, s) => `<path d="M${x} ${y}c${-30 * s} 0 ${-30 * s} ${-36 * s} ${0} ${-36 * s}c${6 * s} ${-26 * s} ${46 * s} ${-26 * s} ${52 * s} ${-4 * s}c${26 * s} ${-6 * s} ${40 * s} ${24 * s} ${22 * s} ${40 * s}Z" fill="${C.cream50}" stroke="${C.grape300}" stroke-width="6" stroke-linejoin="round"/>`;
  const floor = `<path d="M0 420L512 420L512 512L0 512Z" fill="${C.sand500}"/><path d="M0 420L512 420L512 436L0 436Z" fill="${C.sand700}" opacity="0.35"/>` +
    `<path d="M0 420L512 420" stroke="${C.ink}" stroke-width="6"/>`;
  const net = netArt(256, 420, 200, 26);
  const b = place(bloop({ expr: 'excited', arms: 'cheer', shadow: false, sx: 0.94, sy: 1.06, rot: -8 }), 200, 200, 70, 70, 200);
  const shadow = `<path d="${ellipseD(170, 424, 48, 7)}" fill="${C.ink}" opacity="0.18"/>`;
  const sparkle = `<path d="${starD(330, 120, 26, 8, 4)}" fill="${C.sunny300}" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round"/>` +
    `<path d="${starD(372, 176, 14, 5, 4)}" fill="${C.cream50}" stroke="${C.ink}" stroke-width="4" stroke-linejoin="round"/>`;
  const tile = rrectD(0, 0, S, S, 96);
  return {
    S,
    body: `<clipPath id="${clip}"><path d="${tile}"/></clipPath><g clip-path="url(#${clip})">${sky}${cloud(420, 110, 1.2)}${cloud(90, 330, 0.8)}${floor}${shadow}${net}${b}${sparkle}</g>` +
      `<path d="${rrectD(5, 5, S - 10, S - 10, 92)}" fill="none" stroke="${C.ink}" stroke-width="10"/>`,
  };
}

/** Volleyball net: posts, cream tape, mesh. x = centre, floorY = ground, h = height, w = post width */
/**
 * Volleyball net seen slightly from the side: a back post, a mesh panel receding in depth, and a front post.
 * x = front post centre, floorY = ground, h = post height, w = post width.
 */
export function netArt(x, floorY, h, w = 20) {
  const top = floorY - h;
  const dx = w * 2.8, dy = w * 1.3;             // depth offset of the back post
  const meshH = h * 0.5;                        // mesh hangs from the tape
  const sw = r2(w * 0.28);
  const post = (px, py, ph, back) =>
    `<path d="${rrectD(px - w / 2, py, w, ph, w / 2)}" fill="${back ? C.cream300 : C.cream100}" stroke="${C.ink}" stroke-width="${sw}"/>` +
    (back ? '' : `<path d="${rrectD(px + w * 0.02, py + w * 0.5, w * 0.3, ph - w, w * 0.15)}" fill="${C.cream300}"/>`);
  // mesh parallelogram corners
  const A = [x, top + w * 0.5], B = [x + dx, top - dy + w * 0.5], Cc = [x + dx, top - dy + meshH], D = [x, top + meshH];
  const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  const lines = [];
  const nV = 4, nH = 8;
  for (let i = 1; i < nV; i++) { const p = lerp(A, B, i / nV), q = lerp(D, Cc, i / nV); lines.push(`M${r2(p[0])} ${r2(p[1])}L${r2(q[0])} ${r2(q[1])}`); }
  for (let i = 1; i < nH; i++) { const p = lerp(A, D, i / nH), q = lerp(B, Cc, i / nH); lines.push(`M${r2(p[0])} ${r2(p[1])}L${r2(q[0])} ${r2(q[1])}`); }
  const panel = `M${A.map(r2).join(' ')}L${B.map(r2).join(' ')}L${Cc.map(r2).join(' ')}L${D.map(r2).join(' ')}Z`;
  return [
    // floor shadows
    `<path d="${ellipseD(x + dx * 0.5, floorY + 2, dx * 0.9, w * 0.35)}" fill="${C.ink}" opacity="0.18"/>`,
    post(x + dx, top - dy, h + dy - w * 0.2, true),
    `<path d="${panel}" fill="${C.cream50}" opacity="0.35"/>`,
    `<path d="${lines.join('')}" stroke="${C.ink}" stroke-width="${r2(w * 0.14)}" stroke-linecap="round" opacity="0.75"/>`,
    `<path d="${panel}" fill="none" stroke="${C.ink}" stroke-width="${r2(w * 0.18)}" stroke-linejoin="round"/>`,
    // tape along the top edge
    `<path d="M${r2(A[0])} ${r2(A[1])}L${r2(B[0])} ${r2(B[1])}" stroke="${C.ink}" stroke-width="${r2(w * 0.95)}" stroke-linecap="round"/>`,
    `<path d="M${r2(A[0])} ${r2(A[1])}L${r2(B[0])} ${r2(B[1])}" stroke="${C.cream50}" stroke-width="${r2(w * 0.5)}" stroke-linecap="round"/>`,
    post(x, top, h, false),
    // cap balls
    `<path d="${circleD(x + dx, top - dy, w * 0.62)}" fill="${C.sunny700}" stroke="${C.ink}" stroke-width="${r2(w * 0.24)}"/>`,
    `<path d="${circleD(x, top, w * 0.78)}" fill="${C.sunny500}" stroke="${C.ink}" stroke-width="${r2(w * 0.26)}"/>`,
    `<path d="${circleD(x - w * 0.25, top - w * 0.25, w * 0.22)}" fill="${C.cream50}"/>`,
  ].join('');
}

/** Palette sheet. */
export function paletteSheet() {
  const W = 1600, H = 900;
  const rows = [
    ['Ink', [['ink', C.ink]]],
    ['Lime · Bloop & Go', [['lime-100', C.lime100], ['lime-300', C.lime300], ['lime-500', C.lime500], ['lime-700', C.lime700], ['lime-900', C.lime900]]],
    ['Grape · MOBOP brand', [['grape-300', C.grape300], ['grape-500', C.grape500], ['grape-700', C.grape700], ['grape-900', C.grape900]]],
    ['Coral · Team left', [['coral-300', C.coral300], ['coral-500', C.coral500], ['coral-700', C.coral700]]],
    ['Cyan · Team right', [['cyan-300', C.cyan300], ['cyan-500', C.cyan500], ['cyan-700', C.cyan700]]],
    ['Sunny · Reward', [['sunny-300', C.sunny300], ['sunny-500', C.sunny500], ['sunny-700', C.sunny700]]],
    ['Cream · Panels', [['cream-50', C.cream50], ['cream-100', C.cream100], ['cream-300', C.cream300]]],
    ['Court', [['sand-500', C.sand500], ['sand-700', C.sand700], ['lilac-100', C.lilac100], ['lilac-300', C.lilac300]]],
  ];
  let body = `<rect width="${W}" height="${H}" fill="${C.cream50}"/>` + displayText('Colour palette', { x: 60, y: 96, size: 56, anchor: 'start', fill: C.grape500 });
  rows.forEach(([label, sw], ri) => {
    const col = ri < 4 ? 0 : 1, row = ri % 4;
    const x0 = 60 + col * 780, y0 = 150 + row * 180;
    body += uiText(label, { x: x0, y: y0 + 20, size: 22, weight: 900 });
    sw.forEach(([name, hex], i) => {
      const x = x0 + i * 140, y = y0 + 36;
      body += `<path d="${rrectD(x, y + 6, 120, 84, 18)}" fill="${C.ink}"/><path d="${rrectD(x, y, 120, 84, 18)}" fill="${hex}" stroke="${C.ink}" stroke-width="4"/>` +
        uiText(name, { x, y: y + 116, size: 16, weight: 900 }) + uiText(hex, { x, y: y + 136, size: 15, weight: 700, opacity: 0.7 });
    });
  });
  return { w: W, h: H, body };
}

/** Typography sheet. */
export function typeSheet() {
  const W = 1600, H = 900;
  let body = `<rect width="${W}" height="${H}" fill="${C.grape700}"/>` +
    displayText('Typography', { x: 60, y: 100, size: 56, anchor: 'start' }) +
    uiText('Display · Lilita One (OFL) — titles, buttons, scores, timer, room code', { x: 60, y: 150, size: 22, fill: C.lilac300 });
  const sizes = [[56, 'Slime Volley'], [40, 'PLAY  ·  REMATCH'], [28, 'ROOM  KZPW'], [22, 'COUNTDOWN 3 · 2 · 1']];
  let y = 240;
  sizes.forEach(([s, t]) => { body += displayText(t, { x: 60, y, size: s, anchor: 'start' }) + uiText(`${s}px`, { x: 1500, y, size: 18, fill: C.lilac300, anchor: 'end' }); y += s + 40; });
  body += `<path d="${rrectD(40, 520, W - 80, 330, 28)}" fill="${C.cream50}" stroke="${C.ink}" stroke-width="5"/>`;
  body += uiText('UI · Nunito 800 / 900 (OFL) — labels, names, body', { x: 80, y: 575, size: 22, weight: 900, fill: C.grape500 });
  body += uiText('Waiting for friends to join…', { x: 80, y: 630, size: 28, weight: 900 });
  body += uiText('Put your phones side by side, short edges facing you.', { x: 80, y: 680, size: 22, weight: 800 });
  body += uiText('Player names · Team Coral · Team Cyan · 3 of 4 ready', { x: 80, y: 725, size: 17, weight: 800 });
  body += uiText('Minimum size 15px · ink #2A1745 on cream, cream on grape', { x: 80, y: 765, size: 15, weight: 700, opacity: 0.7 });
  body += uiText('Aa Bb Cc 0123456789', { x: 80, y: 820, size: 22, weight: 700 });
  return { w: W, h: H, body };
}

export { RAMP, slime };
