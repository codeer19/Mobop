// Reusable UI components. All sizes are 1x phone pixels (390 x 844 frame).
import { C, RAMP } from './tokens.mjs';
import { rrectD, circleD, ellipseD, r2, place, uid } from './lib.mjs';
import { displayText, uiText } from './text.mjs';
import { slime, FRIENDS } from './bloop.mjs';

const LIP = 6, LINE = 3;

// ---------------- icons (24-unit grid, stroke style) ----------------
const ICON_PATHS = {
  back: 'M15 4L7 12L15 20',
  close: 'M6 6L18 18M18 6L6 18',
  check: 'M5 12.5L10 17.5L19 7',
  plus: 'M12 5L12 19M5 12L19 12',
  play: 'M8 5L19 12L8 19Z',
  replay: 'M19 12A7 7 0 1 1 15.5 6M15 2L16 6.3L11.8 7.4',
  home: 'M4 11L12 4L20 11M6.5 9.5L6.5 19L17.5 19L17.5 9.5',
  qr: 'M4 4H10V10H4ZM14 4H20V10H14ZM4 14H10V20H4ZM14 14H16V16H14ZM18 18H20V20H18ZM14 19H15M19 14H20',
  gear: 'M10.3 3.5H13.7L14.3 6.1L16.6 7.4L19.1 6.6L20.8 9.5L18.9 11.3V12.7L20.8 14.5L19.1 17.4L16.6 16.6L14.3 17.9L13.7 20.5H10.3L9.7 17.9L7.4 16.6L4.9 17.4L3.2 14.5L5.1 12.7V11.3L3.2 9.5L4.9 6.6L7.4 7.4L9.7 6.1ZM12 9.2a2.8 2.8 0 1 0 0.01 0Z',
  sound: 'M4 9.5H8L13 5V19L8 14.5H4ZM16.5 9A4 4 0 0 1 16.5 15M19 6.5A7.5 7.5 0 0 1 19 17.5',
  crown: 'M4 17L5 7L9.5 11L12 5L14.5 11L19 7L20 17Z',
  share: 'M8.5 10.8L15.5 7.2M8.5 13.2L15.5 16.8M6 9.5a2.5 2.5 0 1 0 0.01 0ZM18 3.5a2.5 2.5 0 1 0 0.01 0ZM18 15.5a2.5 2.5 0 1 0 0.01 0Z',
  hand: 'M9 13V5.5A1.6 1.6 0 0 1 12.2 5.5V11M12.2 10V4A1.6 1.6 0 0 1 15.4 4V11M15.4 7.5A1.6 1.6 0 0 1 18.6 7.5V14C18.6 18 16 21 12.5 21C9.8 21 8.4 19.6 7 17.5L4.6 13.8A1.6 1.6 0 0 1 7.4 12.2L9 14.5',
  link: 'M10 14L14 10M8.5 11.5L6.5 13.5A3.2 3.2 0 0 0 11 18L13 16M11 8L13 6A3.2 3.2 0 0 1 17.5 10.5L15.5 12.5',
};
export const ICONS = Object.keys(ICON_PATHS);

/** Icon centred at (cx, cy) with size s. */
export function icon(name, cx, cy, s = 24, { color = C.ink, weight = 3, fill = 'none' } = {}) {
  const k = s / 24;
  const filled = name === 'play' || name === 'crown';
  return `<g transform="translate(${r2(cx - 12 * k)} ${r2(cy - 12 * k)}) scale(${r2(k)})"><path d="${ICON_PATHS[name]}" fill="${filled ? color : fill}" stroke="${color}" stroke-width="${weight}" stroke-linecap="round" stroke-linejoin="round"/></g>`;
}

// ---------------- buttons ----------------
/** Chunky tactile button. kind: primary (lime) | secondary (cream) | brand (grape) | coral | cyan. state: default | pressed | disabled */
export function button(x, y, w, h, label, { kind = 'primary', state = 'default', iconName, size } = {}) {
  const ramp = { primary: RAMP.lime, secondary: RAMP.cream, brand: RAMP.grape, coral: RAMP.coral, cyan: RAMP.cyan, sunny: RAMP.sunny }[kind];
  const disabled = state === 'disabled', pressed = state === 'pressed';
  const base = disabled ? '#D9D2EA' : ramp.base, light = disabled ? '#E8E3F3' : ramp.light, lip = disabled ? '#B3A9CC' : ramp.shadow;
  const dy = pressed ? LIP - 2 : 0, r = Math.min(22, h / 2);
  const clip = uid('bt');
  const fs = size ?? Math.min(28, h * 0.42);
  const txtFill = kind === 'secondary' ? C.grape500 : C.cream50;
  const tx = x + w / 2 + (iconName ? 16 : 0), ty = y + dy + h / 2 + fs * 0.35;
  return [
    `<path d="${rrectD(x, y + LIP, w, h, r)}" fill="${C.ink}" opacity="0.25" transform="translate(0 4)"/>`,
    `<path d="${rrectD(x, y + LIP, w, h, r)}" fill="${lip}" stroke="${C.ink}" stroke-width="${LINE}"/>`,
    `<clipPath id="${clip}"><path d="${rrectD(x, y + dy, w, h, r)}"/></clipPath>`,
    `<path d="${rrectD(x, y + dy, w, h, r)}" fill="${base}"/>`,
    `<g clip-path="url(#${clip})"><path d="${rrectD(x - 10, y + dy - 10, w + 20, h * 0.5 + 10, 0)}" fill="${light}"/></g>`,
    `<path d="${rrectD(x, y + dy, w, h, r)}" fill="none" stroke="${C.ink}" stroke-width="${LINE}"/>`,
    `<path d="${rrectD(x + 12, y + dy + 7, Math.min(46, w * 0.22), 9, 4.5)}" fill="${C.cream50}" opacity="${disabled ? 0.5 : 0.9}"/>`,
    iconName ? icon(iconName, tx - textWidthGuess(label, fs) / 2 - 22, y + dy + h / 2 + 1, fs * 0.95, { color: kind === 'secondary' ? C.grape500 : C.ink, weight: 3.4, fill: 'none' }) : '',
    displayText(label, { x: tx, y: ty, size: fs, fill: disabled ? '#F5F2FA' : txtFill, outline: kind === 'secondary' ? 0 : fs * 0.12, drop: kind === 'secondary' || disabled ? 0 : fs * 0.07, stroke: disabled ? '#9C92B8' : C.ink }),
  ].join('');
}
const textWidthGuess = (s, fs) => s.length * fs * 0.6;

/** Round icon button (56px default). */
export function iconButton(cx, cy, name, { d = 56, kind = 'secondary' } = {}) {
  const ramp = kind === 'secondary' ? RAMP.cream : kind === 'brand' ? RAMP.grape : RAMP.lime;
  const r = d / 2, clip = uid('ib');
  return `<path d="${circleD(cx, cy + 5, r)}" fill="${ramp.shadow}" stroke="${C.ink}" stroke-width="${LINE}"/>` +
    `<clipPath id="${clip}"><path d="${circleD(cx, cy, r)}"/></clipPath>` +
    `<path d="${circleD(cx, cy, r)}" fill="${ramp.base}"/>` +
    `<g clip-path="url(#${clip})"><rect x="${cx - r}" y="${cy - r}" width="${d}" height="${r * 0.95}" fill="${ramp.light}"/></g>` +
    `<path d="${circleD(cx, cy, r)}" fill="none" stroke="${C.ink}" stroke-width="${LINE}"/>` +
    `<path d="${ellipseD(cx - r * 0.42, cy - r * 0.5, r * 0.18, r * 0.1, -35)}" fill="${C.cream50}"/>` +
    icon(name, cx, cy + 1, d * 0.46, { color: kind === 'secondary' ? C.grape500 : C.cream50, weight: 3.4 });
}

// ---------------- surfaces ----------------
export function panel(x, y, w, h, { fill = C.cream50, r = 28, lip = C.cream300, line = LINE } = {}) {
  return `<path d="${rrectD(x, y + 6, w, h, r)}" fill="${lip}" stroke="${C.ink}" stroke-width="${line}"/>` +
    `<path d="${rrectD(x, y, w, h, r)}" fill="${fill}" stroke="${C.ink}" stroke-width="${line}"/>`;
}

/** Title ribbon / banner. */
export function banner(cx, y, w, label, { ramp = RAMP.sunny, size = 40 } = {}) {
  const h = size * 1.6, x = cx - w / 2;
  const tail = (s) => {
    const bx = s === -1 ? x + 14 : x + w - 14;
    return `<path d="M${bx} ${y + 16}L${bx + s * 46} ${y + 14}L${bx + s * 30} ${y + h / 2 + 12}L${bx + s * 46} ${y + h + 10}L${bx} ${y + h + 12}Z" fill="${ramp.shadow}" stroke="${C.ink}" stroke-width="${LINE + 1}" stroke-linejoin="round"/>`;
  };
  return tail(-1) + tail(1) +
    `<path d="M${x} ${y + 4}Q${cx} ${y - 14} ${x + w} ${y + 4}L${x + w} ${y + h}Q${cx} ${y + h - 18} ${x} ${y + h}Z" fill="${ramp.base}" stroke="${C.ink}" stroke-width="${LINE + 1}" stroke-linejoin="round"/>` +
    `<path d="M${x + 10} ${y + 12}Q${cx} ${y - 4} ${x + w - 10} ${y + 12}" fill="none" stroke="${ramp.light}" stroke-width="7" stroke-linecap="round"/>` +
    displayText(label, { x: cx, y: y + h / 2 + size * 0.3, size, outline: size * 0.12, drop: size * 0.08 });
}

// ---------------- room code ----------------
export function codeTile(x, y, ch, { w = 56, h = 66, state = 'filled' } = {}) {
  const focus = state === 'focus', empty = state === 'empty' || focus;
  return `<path d="${rrectD(x, y + 5, w, h, 16)}" fill="${focus ? C.lime700 : C.cream300}" stroke="${C.ink}" stroke-width="${LINE}"/>` +
    `<path d="${rrectD(x, y, w, h, 16)}" fill="${empty ? C.cream100 : C.cream50}" stroke="${focus ? C.lime700 : C.ink}" stroke-width="${focus ? 4 : LINE}"/>` +
    (ch ? displayText(ch, { x: x + w / 2, y: y + h * 0.7, size: h * 0.58, fill: C.grape500, outline: 0, drop: 0 })
      : focus ? `<path d="${rrectD(x + w / 2 - 2, y + 16, 4, h - 32, 2)}" fill="${C.lime700}"/>` : `<path d="${rrectD(x + 14, y + h - 18, w - 28, 5, 2.5)}" fill="${C.cream300}"/>`);
}
export const codeTiles = (x, y, code, o = {}) =>
  [...code].map((ch, i) => codeTile(x + i * ((o.w ?? 56) + (o.gap ?? 10)), y, ch === '_' ? '' : ch, { ...o, state: ch === '_' ? (o.focusIndex === i ? 'focus' : 'empty') : 'filled' })).join('');

// ---------------- players ----------------
/** Round avatar: friend head in a team-coloured ring. */
export function avatar(cx, cy, d, friendKey, team) {
  const f = FRIENDS[friendKey], clip = uid('av');
  const ring = team ? RAMP[team].base : C.cream300;
  return `<path d="${circleD(cx, cy + 3, d / 2)}" fill="${C.ink}"/>` +
    `<path d="${circleD(cx, cy, d / 2)}" fill="${ring}" stroke="${C.ink}" stroke-width="${LINE}"/>` +
    `<path d="${circleD(cx, cy, d / 2 - 6)}" fill="${C.cream50}" stroke="${C.ink}" stroke-width="2.5"/>` +
    `<clipPath id="${clip}"><path d="${circleD(cx, cy, d / 2 - 6)}"/></clipPath>` +
    `<g clip-path="url(#${clip})">${place(slime({ ...f, expr: 'happy', shadow: false }), 200, 200, cx - d * 0.5, cy - d * 0.42, d)}</g>`;
}

export function readyBadge(cx, cy, ready = true) {
  if (ready) return `<path d="${circleD(cx, cy + 3, 17)}" fill="${C.lime900}" stroke="${C.ink}" stroke-width="${LINE}"/><path d="${circleD(cx, cy, 17)}" fill="${C.lime500}" stroke="${C.ink}" stroke-width="${LINE}"/>` + icon('check', cx, cy, 20, { color: C.ink, weight: 4 });
  return `<path d="${circleD(cx, cy, 17)}" fill="${C.cream100}" stroke="${C.ink}" stroke-width="${LINE}" stroke-dasharray="5 4"/>` +
    [-6, 0, 6].map((dx) => `<path d="${circleD(cx + dx, cy, 2.6)}" fill="${C.ink}" opacity="0.55"/>`).join('');
}

export function teamChip(x, y, team) {
  const R = RAMP[team], label = team === 'coral' ? 'CORAL' : 'CYAN';
  const w = 70;
  return `<path d="${rrectD(x, y, w, 24, 12)}" fill="${R.base}" stroke="${C.ink}" stroke-width="2.5"/>` +
    uiText(label, { x: x + w / 2, y: y + 17, size: 13, weight: 900, fill: C.cream50, anchor: 'middle', ls: 1 });
}

/** Player row in the lobby list. */
export function playerRow(x, y, w, { name, friend, team, ready, host, you } = {}) {
  const h = 68;
  return panel(x, y, w, h, { r: 22, fill: you ? C.lime100 : C.cream50, lip: you ? C.lime300 : C.cream300 }) +
    `<path d="${rrectD(x + 2, y + 2, 10, h - 4, 5)}" fill="${RAMP[team].base}"/>` +
    avatar(x + 48, y + h / 2, 48, friend, team) +
    uiText(name, { x: x + 84, y: y + 31, size: 19, weight: 900 }) +
    (you ? uiText('YOU', { x: x + 86 + name.length * 10.5 + 8, y: y + 31, size: 13, weight: 900, fill: C.lime900, ls: 1 }) : '') +
    (host ? icon('crown', x + 84 + name.length * 10.5 + (you ? 52 : 14), y + 24, 18, { color: C.sunny500, weight: 2.4 }) : '') +
    teamChip(x + 84, y + 38, team) +
    uiText(ready ? 'Ready' : 'Waiting', { x: x + w - 56, y: y + 40, size: 15, weight: 800, anchor: 'end', opacity: ready ? 1 : 0.6 }) +
    readyBadge(x + w - 30, y + h / 2 - 1, ready);
}

export function emptySeat(x, y, w) {
  const h = 68;
  return `<path d="${rrectD(x, y, w, h, 22)}" fill="${C.grape700}" opacity="0.5" stroke="${C.grape300}" stroke-width="3" stroke-dasharray="10 8"/>` +
    uiText('Waiting for a friend…', { x: x + w / 2, y: y + 40, size: 16, weight: 800, fill: C.lilac300, anchor: 'middle' });
}

// ---------------- HUD ----------------
export function scorePill(x, y, team, score, { w = 92, h = 54, label = true } = {}) {
  const R = RAMP[team];
  return `<path d="${rrectD(x, y + 5, w, h, h / 2)}" fill="${R.shadow}" stroke="${C.ink}" stroke-width="${LINE}"/>` +
    `<path d="${rrectD(x, y, w, h, h / 2)}" fill="${R.base}" stroke="${C.ink}" stroke-width="${LINE}"/>` +
    `<path d="${rrectD(x + 10, y + 6, w * 0.4, 8, 4)}" fill="${R.light}"/>` +
    displayText(String(score), { x: x + w / 2, y: y + h * 0.74, size: h * 0.7, outline: 4, drop: 3 }) +
    (label ? uiText(team === 'coral' ? 'CORAL' : 'CYAN', { x: x + w / 2, y: y + h + 22, size: 13, weight: 900, anchor: 'middle', fill: C.ink, ls: 1.5, opacity: 0.75 }) : '');
}

export function timerPill(cx, y, text, { w = 104, h = 44 } = {}) {
  const x = cx - w / 2;
  return `<path d="${rrectD(x, y + 4, w, h, h / 2)}" fill="${C.cream300}" stroke="${C.ink}" stroke-width="${LINE}"/>` +
    `<path d="${rrectD(x, y, w, h, h / 2)}" fill="${C.cream50}" stroke="${C.ink}" stroke-width="${LINE}"/>` +
    `<path d="${circleD(x + 22, y + h / 2, 10)}" fill="none" stroke="${C.grape500}" stroke-width="3.5"/><path d="M${x + 22} ${y + h / 2 - 5}L${x + 22} ${y + h / 2}L${x + 26} ${y + h / 2 + 2}" fill="none" stroke="${C.grape500}" stroke-width="3" stroke-linecap="round"/>` +
    displayText(text, { x: x + w / 2 + 12, y: y + h * 0.72, size: 26, fill: C.grape500, outline: 0, drop: 0 });
}

/** Touch counter: 3 pips, filled = touches used this rally. */
export function touchPips(cx, y, used, team) {
  return [0, 1, 2].map((i) => {
    const x = cx + (i - 1) * 22, on = i < used;
    return `<path d="${circleD(x, y, 8)}" fill="${on ? RAMP[team].base : C.cream50}" stroke="${C.ink}" stroke-width="3" opacity="${on ? 1 : 0.8}"/>`;
  }).join('');
}

export function toast(cx, y, text, friend = 'pip', team = 'coral') {
  const w = 250, h = 52, x = cx - w / 2;
  return panel(x, y, w, h, { r: 26 }) + avatar(x + 28, y + h / 2, 36, friend, team) +
    uiText(text, { x: x + 54, y: y + 32, size: 16, weight: 900 });
}

/** Phone-position badge used while arranging phones. */
export function positionBadge(cx, cy, n, total, team) {
  const R = RAMP[team];
  return `<path d="${circleD(cx, cy + 8, 74)}" fill="${R.shadow}" stroke="${C.ink}" stroke-width="5"/>` +
    `<path d="${circleD(cx, cy, 74)}" fill="${R.base}" stroke="${C.ink}" stroke-width="5"/>` +
    `<path d="${ellipseD(cx - 34, cy - 40, 18, 9, -35)}" fill="${C.cream50}" opacity="0.9"/>` +
    displayText(String(n), { x: cx, y: cy + 36, size: 110, outline: 8, drop: 6 }) +
    uiText(`of ${total}`, { x: cx, y: cy + 108, size: 20, weight: 900, anchor: 'middle', fill: C.ink });
}

/** QR card (real QR modules passed in as a boolean matrix). */
export function qrCard(x, y, size, modules) {
  const n = modules.length, q = (size - 24) / n;
  let cells = '';
  modules.forEach((row, j) => row.forEach((on, i) => { if (on) cells += `M${r2(x + 12 + i * q)} ${r2(y + 12 + j * q)}h${r2(q + 0.3)}v${r2(q + 0.3)}h${r2(-q - 0.3)}Z`; }));
  const c = size / 2;
  return `<path d="${rrectD(x, y + 5, size, size, 20)}" fill="${C.cream300}" stroke="${C.ink}" stroke-width="${LINE}"/>` +
    `<path d="${rrectD(x, y, size, size, 20)}" fill="${C.cream50}" stroke="${C.ink}" stroke-width="${LINE}"/>` +
    `<path d="${cells}" fill="${C.ink}"/>` +
    // Bloop badge in the middle of the QR (QR uses high error correction)
    `<path d="${rrectD(x + c - 20, y + c - 20, 40, 40, 12)}" fill="${C.cream50}" stroke="${C.ink}" stroke-width="2.5"/>` +
    place(slime({ expr: 'happy', shadow: false }), 200, 200, x + c - 17, y + c - 19, 34);
}

export { displayText, uiText };
