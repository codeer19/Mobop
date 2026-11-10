// Bumper Bash UI pieces, screen mocks (390 x 844 at 1x) and gameplay concepts.
import { C, RAMP } from './tokens.mjs';
import { uid, place, ellipseD, circleD, rrectD, starD, r2 } from './lib.mjs';
import { displayText, uiText, font } from './text.mjs';
import { button, iconButton, panel, banner, icon, codeTiles, qrCard, readyBadge } from './ui.mjs';
import { wordmark } from './branding.mjs';
import { menuBackground, rays, sparkle } from './gameart.mjs';
import { qrMatrix, ROOM } from './screens.mjs';
import { gameCard, GAMES, CARD, statusBar, countdown, COUNT } from './chase-ui.mjs';
import { CARS, CAR_ORDER, carRamp, chip } from './car.mjs';
import {
  carAt, carShadow, carCell, ANIMS, arenaWorld, worldLayout, arenaRect, impactBurst, koBurst, confettiTile, confettiBurst, dustPuff,
  skidStraight, floorTile, rimTop, spawnSparkle, ARENA, GAP, FLOOR_TILE, voidTile,
} from './bash-world.mjs';

const W = 390, H = 844;
const clipR = (x, y, w, h, r, body) => { const id = uid('bcr'); return `<clipPath id="${id}"><path d="${rrectD(x, y, w, h, r)}"/></clipPath><g clip-path="url(#${id})">${body}</g>`; };
const textW = (s, size, weight = 900) => { const f = font(`Nunito-${weight}.ttf`); return [...s].reduce((a, ch) => a + f.charToGlyph(ch).advanceWidth, 0) * (size / f.unitsPerEm); };
const homeIndicator = (light = true) => `<path d="${rrectD(W / 2 - 67, H - 13, 134, 5, 2.5)}" fill="${light ? C.cream50 : C.ink}" opacity="0.85"/>`;
/** A car animation frame placed by its centre (cx, cy) px at multiple s of the in-game size. */
export const frameAt = (anim, i, colour, cx, cy, s = 1, extra = {}) => place(carCell({ ...ANIMS[anim].frames[i], ...extra }, colour), 156, 156, cx - 78 * s, cy - 78 * s, 156 * s);

export const PLAYERS = [
  { name: 'Mia', colour: 'red', lives: 2, kos: 3, you: true, host: true, ready: true },
  { name: 'Leo', colour: 'blue', lives: 1, kos: 1, ready: true },
  { name: 'Sami', colour: 'green', lives: 2, kos: 0, ready: true },
  { name: 'Ava', colour: 'orange', lives: 0, kos: 1, ready: false, out: true },
];

// ======================= small pieces =======================
const heartD = (cx, cy, s) => `M${r2(cx)} ${r2(cy + 0.4 * s)}C${r2(cx - 0.12 * s)} ${r2(cy + 0.3 * s)} ${r2(cx - 0.52 * s)} ${r2(cy + 0.02 * s)} ${r2(cx - 0.52 * s)} ${r2(cy - 0.17 * s)}` +
  `C${r2(cx - 0.52 * s)} ${r2(cy - 0.44 * s)} ${r2(cx - 0.2 * s)} ${r2(cy - 0.52 * s)} ${r2(cx)} ${r2(cy - 0.26 * s)}C${r2(cx + 0.2 * s)} ${r2(cy - 0.52 * s)} ${r2(cx + 0.52 * s)} ${r2(cy - 0.44 * s)} ${r2(cx + 0.52 * s)} ${r2(cy - 0.17 * s)}` +
  `C${r2(cx + 0.52 * s)} ${r2(cy + 0.02 * s)} ${r2(cx + 0.12 * s)} ${r2(cy + 0.3 * s)} ${r2(cx)} ${r2(cy + 0.4 * s)}Z`;
/** Life heart. colour = car key (full) or null (lost). s = width in px. */
export function heart(cx, cy, s, colour) {
  if (!colour) return `<path d="${heartD(cx, cy, s)}" fill="${C.lilac100}" stroke="${C.grape300}" stroke-width="${r2(Math.max(2, s * 0.14))}" stroke-linejoin="round"/>`;
  const c = CARS[colour], id = uid('ht');
  return `<path d="${heartD(cx, cy + s * 0.08, s)}" fill="${C.ink}" stroke="${C.ink}" stroke-width="${r2(Math.max(2, s * 0.14))}" stroke-linejoin="round"/>` +
    `<path d="${heartD(cx, cy, s)}" fill="${c.shadow}" stroke="${C.ink}" stroke-width="${r2(Math.max(2, s * 0.14))}" stroke-linejoin="round"/>` +
    `<clipPath id="${id}"><path d="${heartD(cx, cy, s)}"/></clipPath><path clip-path="url(#${id})" d="${ellipseD(cx - s * 0.08, cy - s * 0.1, s * 0.5, s * 0.36)}" fill="${c.base}"/>` +
    `<path d="${heartD(cx, cy, s)}" fill="none" stroke="${C.ink}" stroke-width="${r2(Math.max(2, s * 0.14))}" stroke-linejoin="round"/>` +
    `<path d="${ellipseD(cx - s * 0.24, cy - s * 0.16, s * 0.1, s * 0.06, -35)}" fill="${C.cream50}"/>`;
}
/** Grape label chip (same treatment as the arcade player-count chip). */
function labelChip(x, y, label, { fill = C.grape700, text = C.cream50, dots = [] } = {}) {
  const tw = textW(label, 13) + label.length, w = Math.ceil(tw + 20 + dots.length * 14);
  return { w, svg: `<path d="${rrectD(x, y, w, 24, 12)}" fill="${fill}" stroke="${C.ink}" stroke-width="2.5"/>` +
    dots.map((k, i) => `<path d="${circleD(x + 14 + i * 14, y + 12, 4.6)}" fill="${CARS[k].base}" stroke="${C.ink}" stroke-width="2"/>`).join('') +
    uiText(label, { x: x + 10 + dots.length * 14 + tw / 2, y: y + 17, size: 13, weight: 900, fill: text, anchor: 'middle', ls: 1 }) };
}

/** HUD player tag (w x 44): chip, name, lives. */
export function playerTag(x, y, w, p) {
  const out = p.out || p.lives === 0;
  return `<g${out ? ' opacity="0.72"' : ''}>` + panel(x, y, w, 40, { r: 20, line: 3, fill: p.you ? C.lime100 : C.cream50, lip: p.you ? C.lime300 : C.cream300 }) +
    `<g transform="translate(${x + 2} ${y + 2})">${chip(p.colour, { cx: 18, cy: 17.5, d: 34, out })}</g>` +
    uiText(p.name, { x: x + 41, y: y + 18, size: 15, weight: 900 }) +
    (out ? uiText('OUT', { x: x + 42, y: y + 34, size: 13, weight: 900, fill: C.grape500, ls: 1 })
      : [0, 1].map((i) => heart(x + 48 + i * 16, y + 28, 13, i < p.lives ? p.colour : null)).join('')) + `</g>`;
}
/** Compact timer pill (84 x 30). overtime = sunny OVERTIME pill. */
export function timerPill(cx, y, text, { overtime = false } = {}) {
  const w = overtime ? 132 : 84, h = 30, x = cx - w / 2;
  if (overtime) return `<path d="${rrectD(x, y + 4, w, h, h / 2)}" fill="${C.sunny700}" stroke="${C.ink}" stroke-width="3"/>` +
    `<path d="${rrectD(x, y, w, h, h / 2)}" fill="${C.sunny500}" stroke="${C.ink}" stroke-width="3"/><path d="${rrectD(x + 10, y + 4, 34, 6, 3)}" fill="${C.sunny300}"/>` +
    displayText('OVERTIME', { x: cx, y: y + 22, size: 20, fill: C.cream50, outline: 2.5, drop: 2 });
  return `<path d="${rrectD(x, y + 4, w, h, h / 2)}" fill="${C.cream300}" stroke="${C.ink}" stroke-width="3"/>` +
    `<path d="${rrectD(x, y, w, h, h / 2)}" fill="${C.cream50}" stroke="${C.ink}" stroke-width="3"/>` +
    `<path d="${circleD(x + 17, y + h / 2, 7.5)}" fill="none" stroke="${C.grape500}" stroke-width="3"/><path d="M${x + 17} ${y + h / 2 - 4}L${x + 17} ${y + h / 2}L${x + 20} ${y + h / 2 + 1.6}" fill="none" stroke="${C.grape500}" stroke-width="2.6" stroke-linecap="round"/>` +
    displayText(text, { x: x + w / 2 + 9, y: y + 22.5, size: 22, fill: C.grape500, outline: 0, drop: 0 });
}
/** Whole HUD for one phone (top 130 px). players: list; opts: time, overtime. */
export function hud(players, { time = '1:30', overtime = false } = {}) {
  const n = players.length, tw = n === 4 ? 88 : n === 3 ? 112 : 132, gap = 4, total = n * tw + (n - 1) * gap, x0 = (W - total) / 2;
  const alive = players.filter((p) => !(p.out || p.lives === 0));
  const tags = players.map((p, i) => playerTag(x0 + i * (tw + gap), 50, tw, p)).join('');
  const left = labelChip(0, 0, `${alive.length} LEFT`, { dots: alive.map((p) => p.colour) });
  const tW = overtime ? 132 : 84, rowW = tW + 8 + left.w, rx = (W - rowW) / 2;
  return tags + timerPill(rx + tW / 2, 99, time, { overtime }) + `<g transform="translate(${r2(rx + tW + 8)} ${102})">${left.svg}</g>`;
}

/** Elimination banner in the player's colour. label null = blank ribbon for the engine. */
export const outBanner = (colour, label = `${CARS[colour].name} IS OUT!`, w = 300) => banner(w / 2 + 40, 18, w, label ?? '', { ramp: carRamp(colour), size: 34 });
export const BANNER = { w: 380, h: 100 };

// ======================= icon + card =======================
export function bashIcon() {
  const S = 512, clip = uid('bgi'), fclip = uid('bgf'), k = 1.4, c0 = 300, q = 0.5523;
  // bottom-right corner of the arena, rim scaled 1.4: P(d) = the rim path at distance d from the knockout line
  const P = (d) => { const r = r2((ARENA.R + d) * k); return `M${c0 + r} -20L${c0 + r} ${c0}C${c0 + r} ${r2(c0 + r * q)} ${r2(c0 + r * q)} ${c0 + r} ${c0} ${c0 + r}L-20 ${c0 + r}`; };
  const lineR = ARENA.R * k;
  const floorClip = `<clipPath id="${fclip}"><path d="M-20 -20L${c0 + lineR} -20L${c0 + lineR} ${c0}C${c0 + lineR} ${r2(c0 + lineR * q)} ${r2(c0 + lineR * q)} ${c0 + lineR} ${c0} ${c0 + lineR}L-20 ${c0 + lineR}Z"/></clipPath>`;
  const floor = `<g clip-path="url(#${fclip})"><g transform="scale(${k})">${[0, 1, 2].map((j) => [0, 1, 2].map((i) => `<g transform="translate(${i * FLOOR_TILE} ${j * FLOOR_TILE})">${floorTile()}</g>`).join('')).join('')}</g></g>`;
  const rimArt = [[-11, 22, C.grape700], [9, 18, C.grape500], [5.5, 3.5, C.grape300], [24, 12, C.grape700]].map(([d, w, col]) => `<path d="${P(d)}" fill="none" stroke="${col}" stroke-width="${r2(w * k)}"/>`).join('') +
    `<path d="${P(-11)}" fill="none" stroke="${C.sunny500}" stroke-width="${r2(22 * k)}" stroke-dasharray="${r2(19.5 * k)} ${r2(19.5 * k)}"/>` +
    [[-20.5, 3], [0, 4], [18, 2.5], [28.5, 3]].map(([d, w]) => `<path d="${P(d)}" fill="none" stroke="${C.ink}" stroke-width="${r2(w * k)}"/>`).join('');
  return {
    S,
    body: `<clipPath id="${clip}"><path d="${rrectD(0, 0, S, S, 96)}"/></clipPath><g clip-path="url(#${clip})">` +
      `<g transform="scale(${k})">${[0, 1, 2].map((j) => [0, 1, 2].map((i) => `<g transform="translate(${i * FLOOR_TILE} ${j * FLOOR_TILE})">${voidTile()}</g>`).join('')).join('')}</g>` +
      floorClip + floor + rimArt +
      carShadow(176, 222, 2.3) + carShadow(334, 302, 2.3) +
      frameAt('impact', 1, 'red', 176, 222, 2.3, { rot: 22, fx: null }) + frameAt('impact', 1, 'blue', 334, 302, 2.3, { rot: 202, fx: null }) +
      impactBurst(258, 262, 0.3, 'big') +
      sparkle(84, 84, 22) + sparkle(430, 96, 14, C.cream50) +
      `</g><path d="${rrectD(5, 5, S - 10, S - 10, 92)}" fill="none" stroke="${C.ink}" stroke-width="10"/>`,
  };
}
export const CARD_ART = { w: 326, h: 128 };
export function cardArt() {
  const { w, h } = CARD_ART, k = 0.5, gy = 100;
  const floor = `<g transform="scale(${k})">${[0, 1, 2, 3, 4].map((i) => [0, 1].map((j) => `<g transform="translate(${i * FLOOR_TILE} ${j * FLOOR_TILE})">${floorTile()}</g>`).join('')).join('')}</g>`;
  const kerb = `<g transform="translate(0 ${gy - ARENA.IN * k}) scale(${k})">${Array.from({ length: 18 }, (_, i) => `<g transform="translate(${i * ARENA.KERB + ARENA.KERB} ${52}) rotate(180)">${rimTop()}</g>`).join('')}</g>`;
  const voidA = `<rect y="${gy}" width="${w}" height="${h - gy}" fill="${C.grape900}"/>`;
  const s = 0.82;
  return clipR(0, 0, w, h, 18,
    floor + voidA + kerb +
    carShadow(78, 52, s) + frameAt('fast', 2, 'green', 78, 52, s, { rot: 0 }) +
    carShadow(166, 58, s) + carShadow(226, 50, s) +
    frameAt('impact', 1, 'red', 166, 58, s, { rot: 8, fx: null }) + frameAt('impact', 1, 'blue', 232, 48, s, { rot: 196, fx: null }) +
    impactBurst(199, 53, 0.35, 'medium') +
    frameAt('fall', 2, 'orange', 288, 98, s, { rot: 90 })) +
    `<path d="${rrectD(1.5, 1.5, w - 3, h - 3, 17)}" fill="none" stroke="${C.ink}" stroke-width="3"/>`;
}

export const BASH_GAME = { id: 'bumper-bash', title: 'BUMPER BASH', description: "Crash into your friends. Don't get knocked out.", players: '2–4 PHONES' };
function wrap(str, size, maxW, weight = 800) {
  const words = str.split(' '), lines = []; let cur = '';
  for (const wd of words) { const t = cur ? `${cur} ${wd}` : wd; if (textW(t, size, weight) > maxW && cur) { lines.push(cur); cur = wd; } else cur = t; }
  if (cur) lines.push(cur);
  return lines;
}
/** The arcade game card for Bumper Bash (same layout as chase-ui gameCard). */
export function bashCard(x, y, { pressed = false } = {}) {
  const { w, h } = CARD, g = BASH_GAME;
  const lines = wrap(g.description, 15, 214);
  const cw = Math.ceil(textW(g.players, 13) + g.players.length + 20);
  return panel(x, y, w, h, { r: 28 }) + `<g transform="translate(${x + 12} ${y + 12})">${cardArt()}</g>` +
    displayText(g.title, { x: x + 16, y: y + 178, size: 26, anchor: 'start', fill: C.grape500, outline: 2.5, drop: 2 }) +
    `<path d="${rrectD(x + 22, y + 22, cw, 24, 12)}" fill="${C.grape500}" stroke="${C.ink}" stroke-width="2.5"/>` + uiText(g.players, { x: x + 22 + cw / 2, y: y + 39, size: 13, weight: 900, fill: C.cream50, anchor: 'middle', ls: 1 }) +
    lines.map((l, i) => uiText(l, { x: x + 16, y: y + 202 + i * 19, size: 15, weight: 800, opacity: 0.8 })).join('') +
    button(x + w - 14 - 98, y + 148, 98, 64, 'PLAY', { iconName: 'play', size: 22, state: pressed ? 'pressed' : 'default' });
}

// ======================= screens =======================
export function arcadeHome({ scrolled = false } = {}) {
  const wm = wordmark();
  const off = scrolled ? -330 : 0;
  const cards = [GAMES[0], GAMES[1], 'bash', GAMES[2]];
  const list = cards.map((g, i) => (g === 'bash' ? bashCard(20, 196 + i * 248 + off) : gameCard(20, 196 + i * 248 + off, g))).join('');
  const listClip = uid('bal'), thumbY = scrolled ? 430 : 200;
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
    [0.3, 0.55, 0.8].map((op, i) => `<rect y="${724 + i * 8}" width="${W}" height="8" fill="${C.grape500}" opacity="${op}"/>`).join('') +
    `<rect y="748" width="${W}" height="${H - 748}" fill="${C.grape500}"/>` +
    `<path d="${rrectD(W - 9, thumbY, 5, 96, 2.5)}" fill="${C.cream50}" opacity="0.5"/>` +
    iconButton(64, 774, 'gear') + iconButton(W / 2, 774, 'sound') + iconButton(W - 64, 774, 'hand') +
    uiText('Settings', { x: 64, y: 822, size: 13, weight: 900, fill: C.lilac300, anchor: 'middle' }) +
    uiText('Sound', { x: W / 2, y: 822, size: 13, weight: 900, fill: C.lilac300, anchor: 'middle' }) +
    uiText('How to play', { x: W - 64, y: 822, size: 13, weight: 900, fill: C.lilac300, anchor: 'middle' }) + homeIndicator();
}

function colourChip(x, y, colour) {
  const c = CARS[colour], w = 74;
  return `<path d="${rrectD(x, y, w, 24, 12)}" fill="${c.base}" stroke="${C.ink}" stroke-width="2.5"/>` + uiText(c.name, { x: x + w / 2, y: y + 17, size: 13, weight: 900, fill: C.cream50, anchor: 'middle', ls: 1 });
}
function lobbyRow(x, y, w, p) {
  const h = 68, nameW = textW(p.name, 19);
  return panel(x, y, w, h, { r: 22, fill: p.you ? C.lime100 : C.cream50, lip: p.you ? C.lime300 : C.cream300 }) +
    `<path d="${rrectD(x + 2, y + 2, 10, h - 4, 5)}" fill="${CARS[p.colour].base}"/>` +
    `<g transform="translate(${x + 22} ${y + 9})">${chip(p.colour, { cx: 25, cy: 24, d: 48 })}</g>` +
    uiText(p.name, { x: x + 84, y: y + 31, size: 19, weight: 900 }) +
    (p.you ? uiText('YOU', { x: x + 92 + nameW, y: y + 31, size: 13, weight: 900, fill: C.lime900, ls: 1 }) : '') +
    (p.host ? icon('crown', x + 92 + nameW + (p.you ? 46 : 8), y + 24, 18, { color: C.sunny500, weight: 2.4 }) : '') +
    colourChip(x + 84, y + 38, p.colour) +
    [0, 1].map((i) => heart(x + 172 + i * 18, y + 50, 15, p.colour)).join('') +
    uiText(p.ready ? 'Ready' : 'Waiting', { x: x + w - 56, y: y + 40, size: 15, weight: 800, anchor: 'end', opacity: p.ready ? 1 : 0.6 }) +
    readyBadge(x + w - 30, y + h / 2 - 1, p.ready);
}
export function lobbyScreen() {
  const x = 20, w = W - 40;
  const ps = PLAYERS.map((p) => ({ ...p, lives: 2, out: false }));
  return menuBackground(W, H, { raysY: 200, hills: false }) + statusBar() +
    iconButton(48, 82, 'back', { d: 52 }) + displayText('BUMPER BASH', { x: W / 2, y: 96, size: 30 }) + iconButton(W - 48, 82, 'share', { d: 52 }) +
    panel(x, 128, w, 196) +
    uiText('ROOM CODE', { x: x + 22, y: 162, size: 14, weight: 900, fill: C.grape500, ls: 1.5 }) +
    codeTiles(x + 20, 180, ROOM, { w: 40, h: 54, gap: 6 }) +
    uiText('Scan the code, or type', { x: x + 22, y: 270, size: 15, weight: 800, opacity: 0.75 }) +
    uiText('it in Join Room.', { x: x + 22, y: 290, size: 15, weight: 800, opacity: 0.75 }) +
    qrCard(x + w - 140, 146, 126, qrMatrix) +
    uiText('DRIVERS', { x: x + 4, y: 356, size: 14, weight: 900, fill: C.cream50, ls: 1.5 }) +
    uiText('4 / 4 · 2 lives each', { x: x + w - 4, y: 356, size: 14, weight: 900, fill: C.lilac300, anchor: 'end' }) +
    ps.map((p, i) => lobbyRow(x, 368 + i * 80, w, p)).join('') +
    button(x, 704, w, 64, 'START GAME', { kind: 'primary', iconName: 'play' }) +
    uiText('Waiting for Ava to get ready…', { x: W / 2, y: 806, size: 15, weight: 800, fill: C.lilac300, anchor: 'middle' }) + homeIndicator();
}

/** Arrange: phones in a row, one arena across all of them. n = this phone. */
export function arrangeScreen(n = 2, total = 4) {
  const L = worldLayout(total), k = 76 / 390, pw = 390 * k, ph = 844 * k, gapK = GAP * k, x0 = W / 2 - (L.w * k) / 2, py = 250;
  const world = arenaWorld(L.w, 844) + [[300, 500, 'red', 10], [600, 360, 'blue', 160], [1000, 600, 'green', -30], [1420, 420, 'orange', 200]].map(([x, y, c, r]) => carAt({ colour: c, rot: r }, x, y)).join('');
  const wid = uid('aw');
  const phones = Array.from({ length: total }, (_, i) => {
    const x = x0 + i * (pw + gapK), on = i + 1 === n;
    return `<path d="${rrectD(x - 5, py - 5 + 5, pw + 10, ph + 10, 14)}" fill="${C.grape900}" stroke="${C.ink}" stroke-width="3"/>` +
      `<path d="${rrectD(x - 5, py - 5, pw + 10, ph + 10, 14)}" fill="${on ? C.grape300 : C.grape700}" stroke="${on ? C.sunny300 : C.ink}" stroke-width="${on ? 4 : 3}"/>` +
      clipR(x, py, pw, ph, 9, `<g transform="translate(${r2(x - i * (390 + GAP) * k)} ${py}) scale(${r2(k * 1000) / 1000})"><use href="#${wid}"/></g>`) +
      displayText(String(i + 1), { x: x + pw / 2, y: py + ph + 40, size: 26, fill: on ? C.sunny300 : C.lilac300, outline: 3, drop: 2 });
  }).join('');
  const me = PLAYERS[n - 1];
  return `<defs><g id="${wid}">${world}</g></defs>` + menuBackground(W, H, { raysY: 380, hills: false }) + statusBar() +
    displayText('Line up your phones', { x: W / 2, y: 104, size: 32 }) +
    uiText('One arena across every screen.', { x: W / 2, y: 134, size: 15, weight: 800, fill: C.lilac300, anchor: 'middle' }) +
    `<g transform="translate(${W / 2 - 32} 160)">${chip(me.colour, { cx: 32, cy: 31, d: 60 })}</g>` +
    `<path d="M${x0 + (n - 1) * (pw + gapK) + pw / 2} 236L${x0 + (n - 1) * (pw + gapK) + pw / 2 - 8} 226L${x0 + (n - 1) * (pw + gapK) + pw / 2 + 8} 226Z" fill="${C.sunny300}" stroke="${C.ink}" stroke-width="2.5" stroke-linejoin="round"/>` +
    phones +
    uiText(`You are phone ${n} · ${CARS[me.colour].name}`, { x: W / 2, y: 490, size: 16, weight: 900, fill: C.cream50, anchor: 'middle', ls: 1 }) +
    panel(36, 512, W - 72, 148, { r: 24 }) +
    uiText('THE EDGE IS ONLY ON THE OUTSIDE', { x: W / 2, y: 544, size: 13, weight: 900, fill: C.grape500, anchor: 'middle', ls: 1 }) +
    uiText('Cars drive across the gaps between', { x: W / 2, y: 574, size: 15, weight: 800, anchor: 'middle' }) +
    uiText('phones. Keep the screens touching,', { x: W / 2, y: 596, size: 15, weight: 800, anchor: 'middle' }) +
    uiText('in this order, short edges facing you.', { x: W / 2, y: 618, size: 15, weight: 800, anchor: 'middle' }) +
    [0, 1, 2, 3].map((i) => `<rect x="${W / 2 - 46 + i * 23}" y="632" width="11.5" height="10" fill="${i % 2 ? C.grape700 : C.sunny500}"/>`).join('') + `<path d="${rrectD(W / 2 - 46, 632, 92, 10, 0)}" fill="none" stroke="${C.ink}" stroke-width="2"/>` +
    button(36, 724, W - 72, 64, "I'M IN PLACE", { kind: 'primary', iconName: 'check' }) + homeIndicator();
}

export function resultsScreen() {
  const win = PLAYERS[0];
  const rank = [PLAYERS[0], PLAYERS[2], PLAYERS[1], PLAYERS[3]].map((p, i) => ({ ...p, place: i + 1, lives: [2, 1, 0, 0][i], kos: [3, 1, 1, 0][i] }));
  const bg = `<rect width="${W}" height="${H}" fill="${C.grape500}"/>` + rays(W / 2, 300, 1000, 20, C.sunny300, 0.22) + `<path d="${circleD(W / 2, 300, 150)}" fill="${C.sunny300}" opacity="0.25"/>` +
    `<g opacity="0.9">${confettiTile(W, 400, 30, 9)}</g>`;
  const hero = `<path d="${circleD(W / 2 + 6, 302, 96)}" fill="${C.ink}" opacity="0.18"/>` + frameAt('victory', 1, win.colour, W / 2, 294, 2.3, { rot: -90 }) +
    sparkle(78, 250, 18) + sparkle(318, 220, 13, C.cream50) + sparkle(322, 360, 16);
  const px = 24, pw = W - 48, py = 410, rowH = 44;
  const rows = rank.map((p, i) => {
    const y = py + 44 + i * rowH, first = i === 0;
    return (first ? `<path d="${rrectD(px + 8, y - 4, pw - 16, rowH - 4, 16)}" fill="${C.sunny300}" opacity="0.55"/>` : '') +
      `<path d="${circleD(px + 30, y + 18, 13)}" fill="${first ? C.sunny500 : C.cream100}" stroke="${C.ink}" stroke-width="2.5"/>` +
      displayText(String(p.place), { x: px + 30, y: y + 25, size: 19, fill: first ? C.cream50 : C.grape500, outline: first ? 2 : 0, drop: 0 }) +
      `<g transform="translate(${px + 50} ${y + 1})">${chip(p.colour, { cx: 17, cy: 17, d: 34, out: false, expr: first ? 'cheer' : 'smile' })}</g>` +
      uiText(p.name, { x: px + 96, y: y + 24, size: 17, weight: 900 }) +
      displayText(String(p.kos), { x: px + pw - 112, y: y + 26, size: 22, fill: C.grape500, outline: 0, drop: 0 }) +
      [0, 1].map((j) => heart(px + pw - 54 + j * 18, y + 18, 14, j < p.lives ? p.colour : null)).join('');
  }).join('');
  return bg + statusBar() + banner(W / 2, 88, 280, `${CARS[win.colour].name} WINS!`, { ramp: carRamp(win.colour), size: 40 }) +
    uiText(`${win.name} is the last car on the floor`, { x: W / 2, y: 180, size: 16, weight: 900, fill: C.cream50, anchor: 'middle' }) +
    hero + panel(px, py, pw, 222, { r: 28 }) +
    uiText('RANK', { x: px + 18, y: py + 30, size: 13, weight: 900, fill: C.grape500, ls: 1.2 }) +
    uiText('MATCH 1:12', { x: px + 96, y: py + 30, size: 13, weight: 900, fill: C.grape500, ls: 1.2 }) +
    uiText('KOs', { x: px + pw - 112, y: py + 30, size: 13, weight: 900, fill: C.grape500, anchor: 'middle', ls: 1.2 }) +
    uiText('LIVES', { x: px + pw - 45, y: py + 30, size: 13, weight: 900, fill: C.grape500, anchor: 'middle', ls: 1.2 }) +
    rows +
    button(28, 652, W - 56, 64, 'PLAY AGAIN', { kind: 'primary', iconName: 'replay' }) +
    button(28, 734, W - 56, 56, 'BACK TO ARCADE', { kind: 'secondary', iconName: 'home', size: 22 }) +
    uiText('2 of 4 want to play again', { x: W / 2, y: 820, size: 14, weight: 900, fill: C.lilac300, anchor: 'middle' }) + homeIndicator();
}

// ======================= gameplay concepts =======================
/** Phones on a table showing ONE world. scene(w) returns world-space content drawn over the arena. */
function phonesOnTable(n, sceneFn, { hudFor, labels, title, caption, arenaOpts = {} }) {
  const L = worldLayout(n), bez = 14, pw = W + bez * 2, ph = H + bez * 2 + 40, devGap = GAP - bez * 2;
  const ox = 60, oy = 130, totalW = ox * 2 + n * pw + (n - 1) * devGap, totalH = oy + ph + 150;
  const wid = uid('pw');
  const world = arenaWorld(L.w, H, arenaOpts) + sceneFn(L);
  const phones = L.phones.map((wx, i) => {
    const px = ox + i * (pw + devGap);
    return `<g transform="translate(${px} ${oy})">` +
      `<path d="${rrectD(6, 14, pw, ph, 56)}" fill="${C.ink}" opacity="0.35"/><path d="${rrectD(0, 0, pw, ph, 56)}" fill="#1B0F2E" stroke="${C.ink}" stroke-width="4"/>` +
      `<path d="${rrectD(6, 6, pw - 12, ph - 12, 50)}" fill="none" stroke="#3B2A5C" stroke-width="3"/>` +
      `<g transform="translate(${bez} ${bez + 20})">${clipR(0, 0, W, H, 40, `<g transform="translate(${-wx} 0)"><use href="#${wid}"/></g>` + hudFor(i))}${homeIndicator()}</g>` +
      `<path d="${rrectD(pw / 2 - 40, 14, 80, 18, 9)}" fill="#0E0718"/>` +
      uiText(labels[i], { x: pw / 2, y: ph + 52, size: 26, weight: 900, fill: C.cream50, anchor: 'middle' }) + `</g>`;
  }).join('');
  const table = `<rect width="${totalW}" height="${totalH}" fill="${C.sand700}"/>` +
    Array.from({ length: 9 }, (_, i) => `<path d="M0 ${60 + i * 150}C${totalW * 0.3} ${40 + i * 150} ${totalW * 0.6} ${90 + i * 150} ${totalW} ${60 + i * 150}" fill="none" stroke="${C.sand500}" stroke-width="5" opacity="0.35"/>`).join('');
  return { w: totalW, h: totalH, body: `<defs><g id="${wid}">${world}</g></defs>` + table + phones + displayText(title, { x: totalW / 2, y: 86, size: 52 }) +
    uiText(caption, { x: totalW / 2, y: totalH - 40, size: 26, weight: 900, fill: C.cream50, anchor: 'middle' }) };
}
const kText = (x, y) => koBurst(x, y, 0.4) + displayText('KO!', { x, y: y + 14, size: 44, fill: C.cream50, outline: 5, drop: 4 });

export function fourPhoneConcept() {
  const ps = PLAYERS.map((p, i) => (i === 3 ? { ...p, lives: 0, out: true } : p));
  return phonesOnTable(4, (L) => {
    const rc = arenaRect(L.w);
    const skid = `<g transform="translate(205 532) rotate(10)">${skidStraight()}</g><g transform="translate(130 520) rotate(4)">${skidStraight()}</g>`;
    return skid +
      carShadow(412, 560) + frameAt('drive', 1, 'red', 412, 560, 1, { rot: 10 }) +                 // crossing the 1|2 seam
      `<g transform="translate(330 540) scale(0.9)">${dustPuff(0, 0, 0.5)}</g>` +
      carShadow(1004, 402) + carShadow(1080, 384) +
      frameAt('impact', 1, 'blue', 1004, 402, 1, { rot: -12, fx: null }) + frameAt('impact', 1, 'green', 1080, 384, 1, { rot: 168, fx: null }) +
      impactBurst(1042, 393, 0.35, 'big') +
      frameAt('fall', 2, 'orange', rc.x1 + 6, 300, 1, { rot: 0 }) +                             // tipping over the right rim
      kText(1560, 270);
  }, {
    hudFor: () => hud(ps, { time: '0:48' }), labels: ['Mia · RED', 'Leo · BLUE', 'Sami · GREEN', 'Ava · ORANGE · out'],
    title: '4 phones = 1 arena', caption: 'Swipe to bash · cars drive across the gaps between phones · only the outer rim is the edge',
  });
}
export function twoPhoneConcept() {
  const ps = [{ ...PLAYERS[0], lives: 1 }, { ...PLAYERS[1], lives: 2, you: false }];
  return phonesOnTable(2, () =>
    carShadow(300, 520) + frameAt('fast', 3, 'red', 300, 520, 1, { rot: -20 }) +
    frameAt('respawn', 6, 'blue', 560, 380, 1) +
    `<g transform="translate(560 380) scale(0.9) translate(-78 -78)">${place(spawnSparkle(78, 78, 0.5), 156, 156, 0, 0, 156)}</g>`,
  { hudFor: () => hud(ps, { overtime: true }), labels: ['Mia · RED', 'Leo · BLUE'], title: '2 phones · overtime', caption: 'Overtime: the rim moves in · Leo respawned inside the bubble', arenaOpts: { next: 28 } });
}
export { countdown, COUNT };
