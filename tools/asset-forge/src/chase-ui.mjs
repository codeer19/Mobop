// Ghost Chase UI pieces and screen mocks (390 x 844 at 1x), plus the arcade home with game cards.
import { C, RAMP } from './tokens.mjs';
import { uid, place, ellipseD, circleD, rrectD, starD, r2 } from './lib.mjs';
import { displayText, uiText, font } from './text.mjs';
import { button, iconButton, panel, banner, icon } from './ui.mjs';
import { wordmark, netArt } from './branding.mjs';
import { menuBackground, rays, sparkle, cloud, puff } from './gameart.mjs';
import { ballAt, slimeAt, SLIME_FRAMES } from './v2.mjs';
import {
  PXMM, PH, FLOOR_Y, ghostAt, obstacleAt, OBSTACLES, bat, sky, moon, farLayer, FAR, nearLayer, NEAR, groundTile, GROUND,
  fence, grassTuft, candles, edgeMarker, loopMarker, loopEntry, OVERHEAD_BOTTOM_MM, ANIMS, rope, vine, THREAD_W,
} from './chase-world.mjs';

const W = PH.w, H = PH.h;
const clipR = (x, y, w, h, r, body) => { const id = uid('cr'); return `<clipPath id="${id}"><path d="${rrectD(x, y, w, h, r)}"/></clipPath><g clip-path="url(#${id})">${body}</g>`; };
const textW = (s, size, weight = 800) => { const f = font(`Nunito-${weight}.ttf`); return [...s].reduce((a, ch) => a + f.charToGlyph(ch).advanceWidth, 0) * (size / f.unitsPerEm); };
const lilitaW = (s, size) => { const f = font('LilitaOne-Regular.ttf'); return [...s].reduce((a, ch) => a + f.charToGlyph(ch).advanceWidth, 0) * (size / f.unitsPerEm); };
function wrap(str, size, maxW, weight = 800) {
  const words = str.split(' '), lines = [];
  let cur = '';
  for (const w of words) { const t = cur ? `${cur} ${w}` : w; if (textW(t, size, weight) > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur);
  return lines;
}
export function statusBar(light = true) {
  const c = light ? C.cream50 : C.ink;
  return uiText('9:41', { x: 32, y: 32, size: 16, weight: 900, fill: c }) +
    `<path d="${rrectD(W - 58, 20, 28, 14, 4)}" fill="none" stroke="${c}" stroke-width="2"/><path d="${rrectD(W - 55, 23, 18, 8, 2)}" fill="${c}"/><path d="${rrectD(W - 28, 24, 3, 6, 1.5)}" fill="${c}"/>` +
    [0, 1, 2, 3].map((i) => `<path d="${rrectD(W - 100 + i * 6, 31 - i * 3, 4, 3 + i * 3, 1)}" fill="${c}"/>`).join('');
}
const homeIndicator = (light = true) => `<path d="${rrectD(W / 2 - 67, H - 13, 134, 5, 2.5)}" fill="${light ? C.cream50 : C.ink}" opacity="0.85"/>`;

// ======================= SCENE: one Ghost Chase phone =======================
/** A full phone view of the track. items: [{ kind:'obstacle'|'ghost'|'raw', ... }] in phone px. */
export function chasePhone({ worldX = 0, items = '', overlay = '', farOffset = 0, moonAt } = {}) {
  const clip = uid('cp');
  const fo = ((worldX * 0.35 + farOffset) % FAR.w + FAR.w) % FAR.w;
  return `<clipPath id="${clip}"><rect width="${W}" height="${H}"/></clipPath><g clip-path="url(#${clip})">` +
    sky() + (moonAt ? moon(...moonAt) : '') +
    `<g transform="translate(${r2(-fo)} ${FLOOR_Y - FAR.h + 8})">${farLayer()}</g><g transform="translate(${r2(FAR.w - fo)} ${FLOOR_Y - FAR.h + 8})">${farLayer()}</g>` +
    `<g transform="translate(0 ${FLOOR_Y - NEAR.h + 6})">${nearLayer()}</g>` +
    `<g transform="translate(0 ${FLOOR_Y})">${groundTile()}</g>` + items + overlay + `</g>`;
}
const obsAt = (name, x, overhead = false, frame = 0) => {
  const o = name === 'bat' ? bat(frame) : OBSTACLES[name].fn();
  const y = overhead ? FLOOR_Y - OVERHEAD_BOTTOM_MM * PXMM : FLOOR_Y + 2;
  // in the game the hang lines continue to the top of the screen with the 7 mm tiles
  const topMm = -y / PXMM - 1, end = o.bbox[1] + 1;
  const hang = overhead && o.hang?.length ? `<g transform="translate(${x} ${r2(y)}) scale(${r2(PXMM * 1000) / 1000})">` +
    o.hang.map((hx) => (o.hangLine === 'vine' ? vine(hx, topMm, end) : rope(hx, topMm, end, name === 'beam' ? 0.8 : THREAD_W))).join('') + `</g>` : '';
  return hang + obstacleAt(o, x, y);
};
const ghostShadow = (x, hMm) => `<path d="${ellipseD(x, FLOOR_Y + 3, Math.max(12, 24 - hMm * 0.5), 4.5)}" fill="${C.ink}" opacity="0.18"/>`;

// ======================= UI PIECES =======================
/** Ghost Chase game icon (same frame and treatment as the Slime Volley game tile). 512 x 512. */
export function chaseIcon() {
  const S = 512, clip = uid('gi'), gy = 420, s = 2.8;
  const band = (y0, amp, fill) => { let d = `M0 ${S}L0 ${y0}`; for (let x = 0; x <= S; x += 8) d += `L${x} ${r2(y0 + amp * Math.sin(x / 70))}`; return `<path d="${d}L${S} ${S}Z" fill="${fill}"/>`; };
  const tomb = obstacleAt(OBSTACLES.tombstone.fn(), 330, gy + 4, s);
  const hills = `<path d="M0 ${gy}L0 330C70 300 130 318 190 334C260 352 330 300 400 300C450 300 490 318 512 326L512 ${gy}Z" fill="${C.lilac300}" stroke="${C.grape300}" stroke-width="6" stroke-linejoin="round"/>`;
  const ground = `<rect y="${gy}" width="${S}" height="${S - gy}" fill="${C.grape700}"/><rect y="${gy}" width="${S}" height="16" fill="${C.grape500}"/><rect y="${gy}" width="${S}" height="5" fill="${C.grape300}"/><path d="M0 ${gy}L${S} ${gy}" stroke="${C.ink}" stroke-width="6"/>` +
    [[60, 470, 14, 6], [200, 486, 10, 5], [440, 466, 12, 5]].map(([x, y, rx, ry]) => `<path d="${ellipseD(x, y, rx, ry)}" fill="${C.grape900}"/>`).join('');
  const g = ghostAt({ ...ANIMS.jump.frames[3], rot: 8 }, 196, 296, s);
  const arc = `<path d="M70 ${gy - 10}Q190 150 420 ${gy - 30}" fill="none" stroke="${C.cream50}" stroke-width="10" stroke-linecap="round" stroke-dasharray="1 26" opacity="0.8"/>`;
  const tile = rrectD(0, 0, S, S, 96);
  return {
    S,
    body: `<clipPath id="${clip}"><path d="${tile}"/></clipPath><g clip-path="url(#${clip})">` +
      `<rect width="${S}" height="${S}" fill="${C.grape700}"/>` + band(150, 10, C.grape500) + band(250, 9, C.grape300) +
      moon(400, 110, 50) + `<path d="${starD(84, 92, 16, 6, 4)}" fill="${C.sunny300}" stroke="${C.sunny500}" stroke-width="3" stroke-linejoin="round"/><path d="${starD(150, 190, 9, 3.5, 4)}" fill="${C.cream50}" stroke="${C.lilac300}" stroke-width="2.5" stroke-linejoin="round"/>` +
      hills + ground + arc + `<path d="${ellipseD(196, gy + 4, 50, 8)}" fill="${C.ink}" opacity="0.18"/>` + tomb + g +
      `<path d="${starD(318, 168, 22, 7, 4)}" fill="${C.sunny300}" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round"/>` +
      `</g><path d="${rrectD(5, 5, S - 10, S - 10, 92)}" fill="none" stroke="${C.ink}" stroke-width="10"/>`,
  };
}

export const CARD_ART = { w: 326, h: 128 };
/** Landscape card illustrations (no text). kind: 'ghost-chase' | 'slime-volley' */
export function cardArt(kind) {
  const { w, h } = CARD_ART, gy = 104;
  let body;
  if (kind === 'ghost-chase') {
    const s = 0.9;
    body = `<rect width="${w}" height="${h}" fill="${C.grape700}"/>` +
      `<path d="M0 ${h}L0 46C80 36 160 54 240 42C280 36 310 40 ${w} 44L${w} ${h}Z" fill="${C.grape500}"/>` +
      `<path d="M0 ${h}L0 72C70 64 150 80 220 70C270 64 300 68 ${w} 70L${w} ${h}Z" fill="${C.grape300}"/>` +
      moon(232, 30, 15) + `<path d="${starD(300, 20, 6, 2.4, 4)}" fill="${C.sunny300}" stroke="${C.sunny500}" stroke-width="2" stroke-linejoin="round"/><path d="${starD(150, 18, 5, 2, 4)}" fill="${C.cream50}" stroke="${C.lilac300}" stroke-width="1.6" stroke-linejoin="round"/>` +
      `<path d="M0 ${gy}L0 88C60 80 120 92 180 86C240 80 290 84 ${w} 88L${w} ${gy}Z" fill="${C.lilac300}" stroke="${C.grape300}" stroke-width="4" stroke-linejoin="round"/>` +
      `<rect y="${gy}" width="${w}" height="${h - gy}" fill="${C.grape700}"/><rect y="${gy}" width="${w}" height="8" fill="${C.grape500}"/><path d="M0 ${gy}L${w} ${gy}" stroke="${C.ink}" stroke-width="3.5"/>` +
      `<path d="M110 ${gy - 4}Q176 30 250 ${gy - 6}" fill="none" stroke="${C.cream50}" stroke-width="4" stroke-linecap="round" stroke-dasharray="1 11" opacity="0.85"/>` +
      `<path d="${ellipseD(178, gy + 2, 16, 3.5)}" fill="${C.ink}" opacity="0.18"/>` +
      obstacleAt(OBSTACLES.pumpkin.fn(), 182, gy + 2, s) + obstacleAt(OBSTACLES.tombstone.fn(), 60, gy + 2, s) +
      obstacleAt(bat(0), 284, gy - OVERHEAD_BOTTOM_MM * PXMM * s - 4, s) +
      ghostAt({ ...ANIMS.jump.frames[3], rot: 6 }, 172, 63, s);
  } else {
    // Slime Volley from the approved art: court sky, sand floor, net, Pip vs Splash and the volleyball
    body = `<rect width="${w}" height="${h}" fill="${C.lilac100}"/>` +
      `<path d="M0 0L${w} 0L${w} 30Q${w / 2} 44 0 30Z" fill="${C.lilac300}" opacity="0.5"/>` + cloud(60, 52, 0.42) + cloud(266, 40, 0.36) +
      `<path d="M0 ${gy}L0 84C60 74 120 88 170 82C230 74 280 80 ${w} 84L${w} ${gy}Z" fill="${C.lilac300}" stroke="${C.grape300}" stroke-width="4" stroke-linejoin="round"/>` +
      `<rect y="${gy}" width="${w}" height="${h - gy}" fill="${C.sand500}"/><rect y="${h - 10}" width="${w / 2}" height="10" fill="${C.coral500}"/><rect x="${w / 2}" y="${h - 10}" width="${w / 2}" height="10" fill="${C.cyan500}"/>` +
      `<path d="M0 ${h - 10}L${w} ${h - 10}" stroke="${C.ink}" stroke-width="2.5"/><path d="M0 ${gy}L${w} ${gy}" stroke="${C.ink}" stroke-width="3.5"/>` +
      netArt(w / 2 - 10, gy, 66, 9) +
      slimeAt('pip', SLIME_FRAMES[8][1], 78, gy + 4, 0.5) + slimeAt('splash', { ...SLIME_FRAMES[5][1], flip: true }, 250, gy - 10, 0.5) +
      `<path d="M96 70Q140 18 186 30" fill="none" stroke="${C.cream50}" stroke-width="5" stroke-linecap="round" stroke-dasharray="1 12"/>` +
      ballAt({ spin: 6, tilt: 20 }, 196, 32, 30) + sparkle(120, 30, 7);
  }
  return clipR(0, 0, w, h, 18, body) + `<path d="${rrectD(1.5, 1.5, w - 3, h - 3, 17)}" fill="none" stroke="${C.ink}" stroke-width="3"/>`;
}

/** Player count chip (brand grape, not a team colour). */
function countChip(x, y, label, { fill = C.grape500, text = C.cream50, dashed = false } = {}) {
  const w = Math.ceil(textW(label, 13, 900) + label.length * 1 + 20);
  return { w, svg: `<path d="${rrectD(x, y, w, 24, 12)}" fill="${fill}" stroke="${dashed ? C.grape300 : C.ink}" stroke-width="2.5"${dashed ? ' stroke-dasharray="5 4"' : ''}/>` + uiText(label, { x: x + w / 2, y: y + 17, size: 13, weight: 900, fill: text, anchor: 'middle', ls: 1 }) };
}

export const GAMES = [
  { id: 'slime-volley', title: 'SLIME VOLLEY', description: 'Swipe, bounce and smash your way to victory.', players: '2–4 PHONES', art: 'slime-volley' },
  { id: 'ghost-chase', title: 'GHOST CHASE', description: 'Run, jump, slide and survive across every screen.', players: '2–4 PHONES', art: 'ghost-chase' },
  { id: 'coming-soon', title: 'COMING SOON', description: 'A brand-new game for your table.', players: 'SOON', comingSoon: true },
];
export const CARD = { w: 350, h: 232 };
/** One arcade game card. Built from a GAMES entry. */
export function gameCard(x, y, g, { pressed = false } = {}) {
  const { w, h } = CARD;
  if (g.comingSoon) {
    const lines = wrap(g.description, 15, 196);
    return `<path d="${rrectD(x, y, w, h, 28)}" fill="${C.grape700}" opacity="0.55" stroke="${C.grape300}" stroke-width="3" stroke-dasharray="10 8"/>` +
      `<path d="${rrectD(x + 12, y + 12, w - 24, 128, 18)}" fill="${C.grape900}" opacity="0.45"/>` +
      [-1, 0, 1].map((i) => `<path d="${circleD(x + w / 2 + i * 62, y + 76, i ? 22 : 30)}" fill="${C.grape500}" opacity="0.6"/>`).join('') +
      displayText('?', { x: x + w / 2, y: y + 94, size: 50, fill: C.lilac300, outline: 3, drop: 3 }) +
      displayText(g.title, { x: x + 16, y: y + 176, size: 26, anchor: 'start', fill: C.lilac300, outline: 2.5, drop: 2 }) +
      countChip(x + w - 16 - 66, y + 156, g.players, { fill: 'none', text: C.lilac300, dashed: true }).svg +
      lines.map((l, i) => uiText(l, { x: x + 16, y: y + 202 + i * 19, size: 15, weight: 800, fill: C.lilac300 })).join('');
  }
  const lines = wrap(g.description, 15, 214);
  const chip = countChip(x + 22, y + 22, g.players); // sits on the illustration, top-left
  return panel(x, y, w, h, { r: 28 }) +
    `<g transform="translate(${x + 12} ${y + 12})">${cardArt(g.art)}</g>` +
    displayText(g.title, { x: x + 16, y: y + 178, size: 26, anchor: 'start', fill: C.grape500, outline: 2.5, drop: 2 }) +
    chip.svg + lines.map((l, i) => uiText(l, { x: x + 16, y: y + 202 + i * 19, size: 15, weight: 800, opacity: 0.8 })).join('') +
    button(x + w - 14 - 98, y + 148, 98, 64, 'PLAY', { iconName: 'play', size: 22, state: pressed ? 'pressed' : 'default' });
}

/** HUD distance pill (190 x 56 box). text = null draws the empty pill for the engine to print digits on. */
export const PILL = { w: 168, h: 46 };
export function distancePill(x, y, text = '0123', unit = 'm') {
  const { w, h } = PILL;
  return `<path d="${rrectD(x, y + 4, w, h, h / 2)}" fill="${C.cream300}" stroke="${C.ink}" stroke-width="3"/>` +
    `<path d="${rrectD(x, y, w, h, h / 2)}" fill="${C.cream50}" stroke="${C.ink}" stroke-width="3"/>` +
    `<path d="${circleD(x + 23, y + h / 2, 17)}" fill="${C.grape500}" stroke="${C.ink}" stroke-width="2.5"/>` +
    ghostAt({ expr: 'grin', arms: 'run', lean: 0.1, lift: 2 }, x + 23, y + h / 2 + 15, 0.46) +
    (text != null ? displayText(text, { x: x + 50, y: y + h * 0.73, size: 28, anchor: 'start', fill: C.grape500, outline: 0, drop: 0, ls: 1 }) +
      uiText(unit, { x: x + w - 18, y: y + h * 0.7, size: 17, weight: 900, fill: C.grape500, anchor: 'end' }) : '');
}

/** "Active phone" lantern badge: the ghost glowing inside a sunny lantern (96 x 112 box). */
export function lanternBadge(cx = 48, top = 6, k = 1) {
  const X = (v) => r2(v * k);
  const cy = top + X(62);
  return `<g>` + [[46, 0.12], [38, 0.18], [31, 0.26]].map(([r, op]) => `<path d="${circleD(cx, cy, X(r))}" fill="${C.sunny300}" opacity="${op}"/>`).join('') +
    `<path d="M${cx - X(14)} ${top + X(26)}Q${cx} ${top - X(4)} ${cx + X(14)} ${top + X(26)}" fill="none" stroke="${C.ink}" stroke-width="${X(9)}" stroke-linecap="round"/><path d="M${cx - X(14)} ${top + X(26)}Q${cx} ${top - X(4)} ${cx + X(14)} ${top + X(26)}" fill="none" stroke="${C.sunny700}" stroke-width="${X(3.5)}" stroke-linecap="round"/>` +
    `<path d="${rrectD(cx - X(24), top + X(22), X(48), X(12), X(6))}" fill="${C.sunny700}" stroke="${C.ink}" stroke-width="${X(3)}"/>` +
    `<path d="${rrectD(cx - X(22), top + X(32), X(44), X(56), X(16))}" fill="${C.sunny300}" stroke="${C.ink}" stroke-width="${X(3)}"/>` +
    `<path d="${rrectD(cx - X(15), top + X(38), X(30), X(44), X(12))}" fill="${C.cream50}"/>` +
    ghostAt({ expr: 'grin', arms: 'none' }, cx + X(2), top + X(80), 0.6 * k) +
    `<path d="${rrectD(cx - X(24), top + X(86), X(48), X(12), X(6))}" fill="${C.sunny700}" stroke="${C.ink}" stroke-width="${X(3)}"/>` +
    `<path d="${ellipseD(cx - X(13), top + X(44), X(3.5), X(7), 15)}" fill="${C.cream50}" opacity="0.9"/>` +
    `<path d="${rrectD(cx - X(19), top + X(25), X(12), X(4), X(2))}" fill="${C.sunny300}"/></g>`;
}
/** Sunny edge glow around the screen of the phone that has the ghost (overlay, transparent centre). */
export function activeGlow(w = W, h = H) {
  const clip = uid('ag');
  return `<clipPath id="${clip}"><path d="${rrectD(0, 0, w, h, 40)}"/></clipPath><g clip-path="url(#${clip})">` +
    [[46, 0.1], [30, 0.16], [16, 0.3], [6, 0.9]].map(([sw, op]) => `<path d="${rrectD(0, 0, w, h, 40)}" fill="none" stroke="${C.sunny300}" stroke-width="${sw}" opacity="${op}"/>`).join('') + `</g>`;
}
/** Next-up pill (150 x 44). */
export const NEXT = { w: 150, h: 40 };
export function nextUpPill(x, y) {
  const { w, h } = NEXT;
  return `<path d="${rrectD(x, y + 4, w, h, h / 2)}" fill="${C.grape900}" stroke="${C.ink}" stroke-width="3"/>` +
    `<path d="${rrectD(x, y, w, h, h / 2)}" fill="${C.grape700}" stroke="${C.ink}" stroke-width="3"/>` +
    `<path d="${rrectD(x + 3, y + 3, w - 6, h - 6, h / 2 - 3)}" fill="none" stroke="${C.sunny300}" stroke-width="2.5" stroke-dasharray="7 6"/>` +
    `<path d="${circleD(x + 21, y + h / 2, 12)}" fill="${C.sunny500}" stroke="${C.ink}" stroke-width="2.5"/>` +
    icon('back', x + 21, y + h / 2, 16, { color: C.ink, weight: 4 }).replace('translate', `rotate(180 ${x + 21} ${y + h / 2}) translate`) +
    uiText('NEXT UP', { x: x + 42, y: y + h / 2 + 5.5, size: 15, weight: 900, fill: C.cream50, ls: 1.5 });
}
/** Dashed sunny glow on the left edge of the next phone: the ghost comes in from there. */
export function nextEdge(w = W, h = H) {
  return [[22, 0.12], [10, 0.25]].map(([sw, op]) => `<path d="${rrectD(0, 120, sw, h - 260, Math.min(sw / 2, 8))}" fill="${C.sunny300}" opacity="${op}"/>`).join('') +
    `<path d="M4 130L4 ${h - 150}" stroke="${C.sunny300}" stroke-width="5" stroke-linecap="round" stroke-dasharray="14 12"/>`;
}

/** Countdown graphic in the in-game countdown style (Lilita One 120, ink outline 10, drop 7). 260 x 180 box. */
export const COUNT = { w: 260, h: 180 };
export const countdown = (label) => displayText(label, { x: COUNT.w / 2, y: 140, size: 120, fill: label === 'GO!' ? C.lime300 : C.cream50, outline: 10, drop: 7 });

/** Game-over illustration: dazed ghost and the "best" star (no text). 300 x 240 box. */
export function gameOverArt() {
  const best = `<g transform="rotate(12 232 70)"><path d="${starD(232, 76, 48, 24, 5, -90)}" fill="${C.sunny700}" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round"/>` +
    `<path d="${starD(232, 70, 48, 24, 5, -90)}" fill="${C.sunny500}" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round"/>` +
    `<path d="${starD(232, 70, 30, 15, 5, -90)}" fill="${C.sunny300}"/><path d="${ellipseD(220, 54, 7, 4, -35)}" fill="${C.cream50}"/></g>`;
  return `<path d="${ellipseD(120, 226, 62, 9)}" fill="${C.ink}" opacity="0.18"/>` + best +
    ghostAt(ANIMS.hit.frames[3], 120, 224, 2.6) +
    [[70, 76, 9, C.sunny300], [168, 70, 7, C.cream50], [116, 52, 8, C.sunny300]].map(([x, y, r, f]) => `<path d="${starD(x, y, r, r * 0.42, 4)}" fill="${f}" stroke="${C.ink}" stroke-width="3" stroke-linejoin="round"/>`).join('');
}

// ======================= SCREENS =======================
export function arcadeHome({ scrolled = false } = {}) {
  const wm = wordmark();
  const off = scrolled ? -300 : 0, list = GAMES.map((g, i) => gameCard(20, 196 + i * 248 + off, g)).join('');
  const listClip = uid('al');
  const thumbY = scrolled ? 470 : 200;
  return menuBackground(W, H, { raysY: 120, hills: false }) +
    `<clipPath id="${listClip}"><rect x="0" y="${scrolled ? 120 : 186}" width="${W}" height="${H}"/></clipPath><g clip-path="url(#${listClip})">${list}</g>` +
    (scrolled ? `<rect width="${W}" height="120" fill="${C.grape500}"/>` + [0.6, 0.35].map((op, i) => `<rect y="${120 + i * 8}" width="${W}" height="8" fill="${C.grape500}" opacity="${op}"/>`).join('') : '') +
    statusBar() +
    (scrolled ? place(wm.body, wm.w, wm.h, W / 2 - 60, 52, 120) + iconButton(W - 44, 82, 'qr', { d: 52, kind: 'brand' })
      : place(wm.body, wm.w, wm.h, W / 2 - 92, 50, 184) +
        uiText('Put your phones together. Play as one.', { x: W / 2, y: 140, size: 16, weight: 900, fill: C.cream50, anchor: 'middle' }) +
        `<path d="${rrectD(W / 2 - 106, 154, 212, 26, 13)}" fill="${C.grape700}" stroke="${C.grape300}" stroke-width="2"/>` +
        `<path d="${circleD(W / 2 - 90, 167, 4.5)}" fill="${C.lime500}" stroke="${C.ink}" stroke-width="1.5"/>` +
        uiText('ROOM KZPW · 3 PHONES', { x: W / 2 + 8, y: 172, size: 13, weight: 900, fill: C.lilac300, anchor: 'middle', ls: 1 })) +
    // scroll fade + bottom bar (same buttons as the main menu)
    [0.3, 0.55, 0.8].map((op, i) => `<rect y="${724 + i * 8}" width="${W}" height="8" fill="${C.grape500}" opacity="${op}"/>`).join('') +
    `<rect y="748" width="${W}" height="${H - 748}" fill="${C.grape500}"/>` +
    `<path d="${rrectD(W - 9, thumbY, 5, 120, 2.5)}" fill="${C.cream50}" opacity="0.5"/>` +
    iconButton(64, 774, 'gear') + iconButton(W / 2, 774, 'sound') + iconButton(W - 64, 774, 'hand') +
    uiText('Settings', { x: 64, y: 822, size: 13, weight: 900, fill: C.lilac300, anchor: 'middle' }) +
    uiText('Sound', { x: W / 2, y: 822, size: 13, weight: 900, fill: C.lilac300, anchor: 'middle' }) +
    uiText('How to play', { x: W - 64, y: 822, size: 13, weight: 900, fill: C.lilac300, anchor: 'middle' }) +
    homeIndicator();
}

export function gameOverScreen() {
  return `<rect width="${W}" height="${H}" fill="${C.grape700}"/>` + rays(W / 2, 330, 1000, 20, C.grape500, 0.3) +
    `<path d="${circleD(W / 2, 320, 150)}" fill="${C.grape500}" opacity="0.35"/>` + statusBar() +
    banner(W / 2, 88, 290, 'GAME OVER', { ramp: RAMP.grape, size: 40 }) +
    uiText('The ghost tripped on phone 3', { x: W / 2, y: 182, size: 16, weight: 900, fill: C.cream50, anchor: 'middle' }) +
    place(gameOverArt(), 300, 240, W / 2 - 160, 200, 300) +
    panel(28, 470, W - 56, 140, { r: 28 }) +
    uiText('DISTANCE', { x: 52, y: 506, size: 14, weight: 900, fill: C.grape500, ls: 1.5 }) +
    displayText('1,284', { x: 50, y: 566, size: 56, anchor: 'start', fill: C.grape500, outline: 3, drop: 3 }) + uiText('m', { x: 50 + lilitaW('1,284', 56) + 8, y: 566, size: 22, weight: 900, fill: C.grape500 }) +
    `<path d="M${W - 150} 494L${W - 150} 590" stroke="${C.cream300}" stroke-width="3" stroke-linecap="round"/>` +
    `<path d="${starD(W - 104, 520, 15, 7, 5, -90)}" fill="${C.sunny500}" stroke="${C.ink}" stroke-width="3" stroke-linejoin="round"/>` +
    uiText('BEST', { x: W - 82, y: 526, size: 14, weight: 900, fill: C.grape500, ls: 1.5 }) +
    displayText('1,530', { x: W - 92, y: 572, size: 28, fill: C.grape500, outline: 2, drop: 2 }) +
    uiText('m', { x: W - 50, y: 572, size: 15, weight: 900, fill: C.grape500 }) +
    button(28, 640, W - 56, 64, 'PLAY AGAIN', { kind: 'primary', iconName: 'replay' }) +
    button(28, 726, W - 56, 56, 'BACK TO ARCADE', { kind: 'secondary', iconName: 'home', size: 22 }) +
    uiText('3 of 4 phones want to play again', { x: W / 2, y: 816, size: 14, weight: 900, fill: C.lilac300, anchor: 'middle' }) + homeIndicator();
}

/** Lobby / arrange hint: phones in a row, run direction 1 -> 2 -> 3 -> 4 -> back to 1. */
export function arrangeScreen(n = 2, total = 4) {
  const pw = 64, ph = 116, gap = 14, x0 = W / 2 - (total * pw + (total - 1) * gap) / 2, py = 330;
  const phones = Array.from({ length: total }, (_, i) => {
    const x = x0 + i * (pw + gap), on = i + 1 === n;
    return `<path d="${rrectD(x, py + 5, pw, ph, 14)}" fill="${C.grape900}" stroke="${C.ink}" stroke-width="3"/>` +
      `<path d="${rrectD(x, py, pw, ph, 14)}" fill="${on ? C.grape300 : C.grape700}" stroke="${on ? C.sunny300 : C.ink}" stroke-width="${on ? 4 : 3}"/>` +
      `<path d="${rrectD(x + 6, py + 8, pw - 12, ph - 16, 9)}" fill="${on ? C.lilac100 : C.grape500}"/>` +
      `<path d="${rrectD(x + 6, py + ph - 30, pw - 12, 22, 0)}" fill="${C.grape700}"/><path d="M${x + 6} ${py + ph - 30}L${x + pw - 6} ${py + ph - 30}" stroke="${C.ink}" stroke-width="2.5"/>` +
      displayText(String(i + 1), { x: x + pw / 2, y: py + 42, size: 26, fill: on ? C.sunny300 : C.lilac300, outline: 3, drop: 2 });
  }).join('');
  const gy = py + ph - 30, right = x0 + total * pw + (total - 1) * gap;
  const run = `M${x0 + 14} ${gy - 8}L${right - 12} ${gy - 8}`;
  const back = `M${right - 4} ${gy - 8}C${right + 22} ${gy + 10} ${right + 10} ${py + ph + 44} ${right - 30} ${py + ph + 44}L${x0 + 30} ${py + ph + 44}C${x0 - 10} ${py + ph + 44} ${x0 - 22} ${gy + 10} ${x0 - 2} ${gy - 4}`;
  const head = (x, y) => `M${x - 10} ${y - 10}L${x} ${y}L${x - 10} ${y + 10}`;
  const arrow = (d, col) => `<path d="${d}" fill="none" stroke="${C.ink}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${col}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`;
  return menuBackground(W, H, { raysY: 380, hills: false }) + statusBar() +
    displayText('Line up your phones', { x: W / 2, y: 104, size: 32 }) +
    uiText('One track runs across every screen.', { x: W / 2, y: 134, size: 15, weight: 800, fill: C.lilac300, anchor: 'middle' }) +
    place(lanternBadge(), 96, 112, W / 2 - 48, 168, 96) +
    phones + `<path d="${run}" fill="none" stroke="${C.cream50}" stroke-width="5" stroke-linecap="round" stroke-dasharray="2 12"/>` +
    arrow(back, C.sunny300) + arrow(head(x0 + 6, gy - 6), C.sunny300) +
    ghostAt({ ...ANIMS.run.frames[2] }, x0 + (n - 1) * (pw + gap) + pw / 2, gy, 0.62) +
    uiText('LOOPS BACK TO 1', { x: W / 2, y: py + ph + 78, size: 13, weight: 900, fill: C.sunny300, anchor: 'middle', ls: 1.5 }) +
    uiText('You are phone 2. Keep the screens touching,', { x: W / 2, y: 610, size: 15, weight: 800, fill: C.cream50, anchor: 'middle' }) +
    uiText('in this order, short edges facing you.', { x: W / 2, y: 630, size: 15, weight: 800, fill: C.cream50, anchor: 'middle' }) +
    button(36, 724, W - 72, 64, "I'M IN PLACE", { kind: 'primary', iconName: 'check' }) + homeIndicator();
}

/** The 4-phone gameplay concept: one continuous track over four portrait phones on a table. */
export function fourPhoneConcept() {
  const gap = 45, bez = 16, pw = W + bez * 2, ph = H + bez * 2 + 40, step = W + gap + bez * 2;
  const totalW = pw * 4 + gap * 3 + 120, totalH = ph + 280, ox = 60, oy = 130;
  const jump = { x0: 70, x1: 340, apexMm: 16 }; // phone 2 local px
  const arcY = (x) => { const u = (x - jump.x0) / (jump.x1 - jump.x0); return FLOOR_Y - 4 * u * (1 - u) * jump.apexMm * PXMM; };
  const ghostX = 205, gY = arcY(ghostX);
  const arcDots = Array.from({ length: 13 }, (_, i) => { const x = jump.x0 + ((jump.x1 - jump.x0) * i) / 12; return Math.abs(x - ghostX) < 34 ? '' : `<path d="${circleD(x, arcY(x) - 30, 4.5)}" fill="${C.cream50}" stroke="${C.lilac300}" stroke-width="2" opacity="0.9"/>`; }).join('');
  const hud = (i) => distancePill(W / 2 - PILL.w / 2, 48, '0123') +
    (i === 2 ? place(lanternBadge(), 96, 112, 6, 32, 80) : '') +
    (i === 3 ? nextUpPill(W / 2 - NEXT.w / 2, 106) : '');
  const scene = {
    1: `<g transform="translate(160 ${FLOOR_Y - 58})">${fence()}</g>` + `<g transform="translate(70 ${FLOOR_Y - 22})">${grassTuft()}</g>` + obsAt('crate', 120) + obsAt('mushroom', 320),
    2: ghostShadow(ghostX, jump.apexMm) + arcDots + obsAt('tombstone', 222) + ghostAt(ANIMS.jump.frames[3], ghostX, gY) + `<g transform="translate(330 ${FLOOR_Y - 22})">${grassTuft()}</g>`,
    3: obsAt('bat', 196, true, 1) + obsAt('pumpkin', 330) + `<g transform="translate(40 ${FLOOR_Y - 46})">${candles()}</g>`,
    4: obsAt('lantern-garland', 110, true) + obsAt('haunted-tree', 260) + `<g transform="translate(150 ${FLOOR_Y - 22})">${grassTuft()}</g>`,
  };
  const markers = (i) => (i < 4 ? `<g transform="translate(${W - 64} ${FLOOR_Y - 150})">${edgeMarker('right')}</g>` : `<g transform="translate(${W - 120} ${FLOOR_Y - 200})">${loopMarker('1')}</g>`) +
    (i === 1 ? `<g transform="translate(0 ${FLOOR_Y - 200})">${loopEntry()}</g>` : `<g opacity="0.5" transform="translate(0 ${FLOOR_Y - 150})">${edgeMarker('left')}</g>`);
  const phones = [1, 2, 3, 4].map((i) => {
    const px = ox + (i - 1) * (pw + gap);
    const view = chasePhone({ worldX: (i - 1) * step, moonAt: i === 3 ? [250, 200, 40] : null, items: markers(i) + scene[i], overlay: (i === 2 ? activeGlow() : '') + (i === 3 ? nextEdge() : '') + hud(i) });
    return `<g transform="translate(${px} ${oy})">` +
      `<path d="${rrectD(6, 14, pw, ph, 56)}" fill="${C.ink}" opacity="0.35"/><path d="${rrectD(0, 0, pw, ph, 56)}" fill="#1B0F2E" stroke="${C.ink}" stroke-width="4"/>` +
      `<path d="${rrectD(6, 6, pw - 12, ph - 12, 50)}" fill="none" stroke="#3B2A5C" stroke-width="3"/>` +
      `<g transform="translate(${bez} ${bez + 20})">${clipR(0, 0, W, H, 40, view)}<path d="${rrectD(W / 2 - 67, H - 13, 134, 5, 2.5)}" fill="${C.cream50}" opacity="0.85"/></g>` +
      `<path d="${rrectD(pw / 2 - 40, 14, 80, 18, 9)}" fill="#0E0718"/>` +
      uiText(['Mia', 'Leo', 'Sami', 'Ava'][i - 1] + (i === 2 ? ' · has the ghost' : i === 3 ? ' · next up' : ''), { x: pw / 2, y: ph + 52, size: 26, weight: 900, fill: C.cream50, anchor: 'middle' }) + `</g>`;
  }).join('');
  const table = `<rect width="${totalW}" height="${totalH}" fill="${C.sand700}"/>` +
    Array.from({ length: 9 }, (_, i) => `<path d="M0 ${60 + i * 150}C${totalW * 0.3} ${40 + i * 150} ${totalW * 0.6} ${90 + i * 150} ${totalW} ${60 + i * 150}" fill="none" stroke="${C.sand500}" stroke-width="5" opacity="0.35"/>`).join('');
  return {
    w: totalW, h: totalH,
    body: table + phones + displayText('4 phones = 1 track', { x: totalW / 2, y: 86, size: 52 }) +
      uiText('Tap to jump · swipe down to slide · the ghost runs from phone 1 to phone 4, then loops back to 1', { x: totalW / 2, y: totalH - 40, size: 26, weight: 900, fill: C.cream50, anchor: 'middle' }),
  };
}

export { GROUND };
