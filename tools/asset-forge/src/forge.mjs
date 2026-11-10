// npm run forge  ->  regenerates everything in design-preview/ (proposed, NOT approved assets)
import { rm, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { C, RAMP } from './tokens.mjs';
import { svgDoc, place, emit, emitPngOnly, written, OUT, rrectD, circleD, ellipseD, r2, renderPng, uid } from './lib.mjs';

/** Embed a rendered PNG (boards use bitmaps of the screens: robust and fast). */
const img = (png, x, y, w, h, r = 0) => { const id = uid('im'); return `<clipPath id="${id}"><rect x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" rx="${r2(r)}"/></clipPath><image clip-path="url(#${id})" x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" href="data:image/png;base64,${png.toString('base64')}"/>`; };
import { slime, bloop, FRIENDS } from './bloop.mjs';
import { wordmark, slimeVolleyLogo, appIcon, gameIcon, paletteSheet, typeSheet } from './branding.mjs';
import { PHONE, courtSky, courtFloor, edgeNet, cloud, hitSpark, splat, puff, sparkle, confetti, flickStroke, menuBackground, rays } from './gameart.mjs';
import * as UI from './ui.mjs';
import * as S from './screens.mjs';
import { displayText, uiText } from './text.mjs';
import { forgeV2 } from './v2.mjs';
import { forgeChase } from './chase.mjs';
import { forgeBash } from './bash.mjs';

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

const doc = (w, h, body, bg) => svgDoc(w, h, body, bg ? { bg } : {});
const at = (w) => [{ suffix: '', width: w }, { suffix: '@2x', width: w * 2 }];

// ======================= MASCOT =======================
export const EXPRESSIONS = ['neutral', 'happy', 'excited', 'angry', 'shocked', 'sad', 'mischievous'];
export const POSES = {
  victory: { expr: 'excited', arms: 'cheer', sx: 0.94, sy: 1.08, lift: 18 },
  defeat: { expr: 'sad', arms: 'down', sx: 1.3, sy: 0.64, puddle: true, shadow: false },
  squash: { expr: 'closed', sx: 1.32, sy: 0.7 },
  stretch: { expr: 'excited', sx: 0.78, sy: 1.26, lift: 10 },
  jump: { expr: 'excited', arms: 'up', sx: 0.86, sy: 1.16, lift: 34 },
  hit: { expr: 'shocked', arms: 'brace', sx: 1.26, sy: 0.82, axis: 0 },
  'power-hit': { expr: 'angry', sx: 0.8, sy: 1.22, axis: -40, lift: 20 },
  dizzy: { expr: 'dizzy', sx: 1.08, sy: 0.94, rot: -8 },
};
const BOUNCE = [
  { lift: 34, expr: 'happy' }, { lift: 22, sx: 0.92, sy: 1.1, expr: 'happy' }, { lift: 6, sx: 0.85, sy: 1.2, expr: 'shocked' },
  { lift: 0, sx: 1.32, sy: 0.7, expr: 'closed' }, { lift: 0, sx: 1.12, sy: 0.88, expr: 'happy' }, { lift: 4, sx: 0.86, sy: 1.18, expr: 'excited' },
  { lift: 20, sx: 0.92, sy: 1.08, expr: 'excited' }, { lift: 30, expr: 'happy' },
];
const HIT = [
  { expr: 'happy', sx: 1.06, sy: 0.94 },
  { expr: 'shocked', sx: 1.3, sy: 0.78, axis: 0, fx: 'spark' },
  { expr: 'angry', sx: 0.8, sy: 1.22, axis: -40, lift: 14 },
  { expr: 'excited', sx: 0.94, sy: 1.06, lift: 24, rot: 10 },
];

/** A rig drawing placed in a square cell with the ground line near the bottom. */
const cell = (o, S = 512, fx = '') => {
  const s = S / 256, sc = 0.9 * s, x = (S - 200 * sc) / 2, y = S - 16 * s - 192 * sc;
  return fx + place(slime(o), 200, 200, x, y, 200 * sc);
};
const sheet = (frames, S = 256, fxFn) => frames.map((f, i) => `<g transform="translate(${i * S} 0)">${cell(f, S, fxFn ? fxFn(f, S) : '')}</g>`).join('');
const sparkFx = (f, S) => (f.fx === 'spark' ? hitSpark(S * 0.12, S * 0.55, 'coral', 0.4, S / 300) : '');

// main mascot illustration
const mainBody = sparkle(150, 210, 34) + sparkle(860, 300, 24, C.cream50) + sparkle(820, 150, 40) +
  place(bloop({ view: 'threequarter', expr: 'happy', arms: 'wave', sx: 0.98, sy: 1.02 }), 200, 200, 112, 70, 800);
await emit('mascot/bloop-main', doc(1024, 1024, mainBody), [{ suffix: '', width: 1024 }, { suffix: '@2x', width: 2048 }]);
for (const v of ['front', 'threequarter', 'side']) await emit(`mascot/views/bloop-${v}`, doc(512, 512, cell({ view: v, expr: 'happy' })), [{ suffix: '', width: 512 }]);
for (const e of EXPRESSIONS) await emit(`mascot/expressions/bloop-${e}`, doc(512, 512, cell({ expr: e })), [{ suffix: '', width: 512 }]);
for (const [k, p] of Object.entries(POSES)) await emit(`mascot/poses/bloop-${k}`, doc(512, 512, cell(p, 512, k === 'hit' ? hitSpark(70, 280, 'coral', 0.4, 1.4) : '')), [{ suffix: '', width: 512 }]);
await emit('mascot/sheets/bloop-expressions-256', doc(256 * EXPRESSIONS.length, 256, sheet(EXPRESSIONS.map((expr) => ({ expr })))), [{ suffix: '', width: 256 * EXPRESSIONS.length }]);
await emit('mascot/sheets/bloop-poses-256', doc(256 * 8, 256, sheet(Object.values(POSES))), [{ suffix: '', width: 2048 }]);
await emit('mascot/sheets/bloop-bounce-cycle-8x256', doc(256 * 8, 256, sheet(BOUNCE)), [{ suffix: '', width: 2048 }]);
await emit('mascot/sheets/bloop-hit-4x256', doc(256 * 4, 256, sheet(HIT, 256, sparkFx)), [{ suffix: '', width: 1024 }]);
for (const [i, f] of BOUNCE.entries()) await emitPngOnly(`mascot/frames/bounce/bloop-bounce-${String(i + 1).padStart(2, '0')}`, doc(256, 256, cell(f, 256)), 256);
for (const [i, f] of HIT.entries()) await emitPngOnly(`mascot/frames/hit/bloop-hit-${String(i + 1).padStart(2, '0')}`, doc(256, 256, cell(f, 256, sparkFx(f, 256))), 256);
// in-game face set for Bloop as the ball (front, 128 px) – the atlas the game will use
await emit('mascot/sheets/bloop-ball-faces-7x128', doc(128 * EXPRESSIONS.length, 128, sheet(EXPRESSIONS.map((expr) => ({ expr, shadow: false })), 128)), [{ suffix: '', width: 896 }, { suffix: '@2x', width: 1792 }]);

// ======================= CHARACTERS =======================
for (const [k, f] of Object.entries(FRIENDS)) {
  if (k !== 'bloop') await emit(`characters/${k}`, doc(512, 512, cell({ ...f, expr: 'happy' })), [{ suffix: '', width: 512 }]);
  await emit(`characters/avatars/avatar-${k}`, doc(128, 128, UI.avatar(64, 62, 120, k, null)), [{ suffix: '', width: 128 }, { suffix: '@2x', width: 256 }]);
}
const lineup = Object.values(FRIENDS).map((f, i) => place(slime({ ...f, expr: ['happy', 'mischievous', 'excited', 'neutral', 'happy'][i], view: i % 2 ? 'threequarter' : 'front', flip: i === 1 }), 200, 200, 40 + i * 300, 60, 280)).join('');
await emit('characters/friends-lineup', doc(1560, 380, lineup + Object.values(FRIENDS).map((f, i) => displayText(f.name, { x: 180 + i * 300, y: 365, size: 30, fill: RAMP[f.ramp].light })).join('')), [{ suffix: '', width: 1560 }]);

// ======================= BRANDING =======================
const wm = wordmark(), lg = slimeVolleyLogo(), ic = appIcon(), gi = gameIcon();
const icPng = renderPng(doc(ic.S, ic.S, ic.full), 1024);
const iconImg = (x, y, s) => img(icPng, x, y, s, s, s * 0.225);
await emit('branding/mobop-wordmark', doc(wm.w, wm.h, wm.body), at(wm.w));
await emit('branding/slime-volley-logo', doc(lg.w, lg.h, lg.body), at(lg.w));
await emit('branding/app-icon', doc(ic.S, ic.S, ic.full), [{ suffix: '-1024', width: 1024 }, { suffix: '-512', width: 512 }, { suffix: '-192', width: 192 }, { suffix: '-48', width: 48 }]);
await emit('branding/app-icon-adaptive-foreground', doc(ic.S, ic.S, ic.foreground), [{ suffix: '-432', width: 432 }]);
await emit('branding/app-icon-adaptive-background', doc(ic.S, ic.S, ic.background), [{ suffix: '-432', width: 432 }]);
await emit('branding/game-icon-slime-volley', doc(gi.S, gi.S, gi.body), [{ suffix: '-512', width: 512 }, { suffix: '-256', width: 256 }]);
const pal = paletteSheet(), typ = typeSheet();
await emit('branding/palette', doc(pal.w, pal.h, pal.body), [{ suffix: '', width: pal.w }]);
await emit('branding/typography', doc(typ.w, typ.h, typ.body), [{ suffix: '', width: typ.w }]);

// ======================= GAME ART =======================
const W = PHONE.w, H = PHONE.h;
for (let i = 1; i <= 4; i++) {
  const team = i <= 2 ? 'coral' : 'cyan', worldX = (i - 1) * (W + 45);
  await emit(`backgrounds/court-phone-${i}-of-4`, doc(W, H, courtSky(W, H, worldX) + courtFloor(W, team, worldX)), at(W));
}
await emit('backgrounds/menu', doc(W, H, menuBackground(W, H, { raysY: 330 })), at(W));
await emit('backgrounds/lobby', doc(W, H, menuBackground(W, H, { raysY: 200, hills: false })), at(W));
await emit('game-art/net-half-left-edge', doc(W, H, edgeNet(W, 'left')), at(W));
await emit('game-art/net-half-right-edge', doc(W, H, edgeNet(W, 'right')), at(W));
await emit('game-art/floor-coral', doc(W, 100, `<g transform="translate(0 ${-(H - 100)})">${courtFloor(W, 'coral')}</g>`), at(W));
await emit('game-art/floor-cyan', doc(W, 100, `<g transform="translate(0 ${-(H - 100)})">${courtFloor(W, 'cyan')}</g>`), at(W));
await emit('game-art/cloud', doc(220, 110, cloud(110, 96, 1)), at(220));
const fxSheet = (fn, n = 4, S = 256) => Array.from({ length: n }, (_, i) => `<g transform="translate(${i * S} 0)">${fn((i + 0.5) / n, S)}</g>`).join('');
await emit('game-art/fx/hit-spark-coral-4x256', doc(1024, 256, fxSheet((t, S) => hitSpark(S / 2, S / 2, 'coral', t, 1.25))), [{ suffix: '', width: 1024 }]);
await emit('game-art/fx/hit-spark-cyan-4x256', doc(1024, 256, fxSheet((t, S) => hitSpark(S / 2, S / 2, 'cyan', t, 1.25))), [{ suffix: '', width: 1024 }]);
await emit('game-art/fx/splat-lime-4x256', doc(1024, 256, fxSheet((t, S) => splat(S / 2, S * 0.78, t, 'lime', 1.05))), [{ suffix: '', width: 1024 }]);
await emit('game-art/fx/dust-puff-4x128', doc(512, 128, fxSheet((t, S) => puff(S / 2, S * 0.7, t, 0.9), 4, 128)), [{ suffix: '', width: 512 }]);
await emit('game-art/fx/sparkle', doc(96, 96, sparkle(48, 48, 40)), [{ suffix: '', width: 96 }, { suffix: '@2x', width: 192 }]);
await emit('game-art/fx/confetti-tile', doc(512, 512, confetti(512, 512, 'coral', 40, 3)), [{ suffix: '', width: 512 }]);
await emit('game-art/fx/flick-hint', doc(240, 240, flickStroke(50, 200, 190, 50)), [{ suffix: '', width: 240 }]);

// ======================= UI COMPONENTS =======================
const comp = async (name, w, h, body) => emit(`ui/components/${name}`, doc(w, h, body), at(w));
await comp('button-primary', 334, 76, UI.button(2, 2, 330, 64, 'PLAY', { iconName: 'play' }));
await comp('button-primary-pressed', 334, 76, UI.button(2, 2, 330, 64, 'PLAY', { iconName: 'play', state: 'pressed' }));
await comp('button-primary-disabled', 334, 76, UI.button(2, 2, 330, 64, 'START GAME', { iconName: 'play', state: 'disabled' }));
await comp('button-secondary', 334, 68, UI.button(2, 2, 330, 56, 'BACK TO LOBBY', { kind: 'secondary', iconName: 'home', size: 22 }));
await comp('button-brand', 334, 76, UI.button(2, 2, 330, 64, 'JOIN ROOM', { kind: 'brand', iconName: 'link' }));
for (const n of UI.ICONS) await emit(`ui/icons/${n}`, doc(24, 24, UI.icon(n, 12, 12, 24, { weight: 2.6 })), [{ suffix: '', width: 48 }]);
for (const n of ['back', 'gear', 'sound', 'qr', 'close', 'share', 'hand']) await comp(`icon-button-${n}`, 64, 68, UI.iconButton(32, 31, n));
await comp('code-tile-filled', 64, 76, UI.codeTile(2, 2, 'K', { w: 56, h: 66 }));
await comp('code-tile-empty', 64, 76, UI.codeTile(2, 2, '', { w: 56, h: 66, state: 'empty' }));
await comp('code-tile-focus', 64, 76, UI.codeTile(2, 2, '', { w: 56, h: 66, state: 'focus' }));
await comp('player-row-ready', 354, 80, UI.playerRow(2, 2, 350, S.PLAYERS[0]));
await comp('player-row-waiting', 354, 80, UI.playerRow(2, 2, 350, S.PLAYERS[3]));
await comp('player-row-empty', 354, 74, UI.emptySeat(2, 2, 350));
await comp('ready-badge-on', 40, 44, UI.readyBadge(20, 20, true));
await comp('ready-badge-off', 40, 44, UI.readyBadge(20, 20, false));
await comp('score-pill-coral', 96, 86, UI.scorePill(4, 4, 'coral', 4, { w: 88, h: 52 }));
await comp('score-pill-cyan', 96, 86, UI.scorePill(4, 4, 'cyan', 3, { w: 88, h: 52 }));
await comp('timer-pill', 112, 54, UI.timerPill(56, 3, '1:42'));
await comp('touch-pips', 80, 24, UI.touchPips(40, 12, 2, 'coral'));
await comp('toast-player-joined', 260, 64, UI.toast(130, 2, 'Pip joined the room!'));
await comp('banner-victory', 380, 100, UI.banner(190, 18, 280, 'VICTORY!', { size: 44 }));
await comp('banner-point', 380, 90, UI.banner(190, 16, 270, 'POINT CORAL!', { ramp: RAMP.coral, size: 34 }));
await comp('position-badge', 170, 230, UI.positionBadge(85, 80, 2, 4, 'coral'));
await comp('panel', 300, 180, UI.panel(4, 4, 292, 166));

// components overview sheet
const CS = { w: 1600, h: 1180 };
const label = (t, x, y) => uiText(t, { x, y, size: 18, weight: 900, fill: C.grape500 });
const compSheet = `<rect width="${CS.w}" height="${CS.h}" fill="${C.lilac100}"/>` +
  displayText('UI components', { x: 60, y: 90, size: 52, anchor: 'start', fill: C.grape500 }) +
  label('Buttons · default / pressed / disabled', 60, 150) +
  UI.button(60, 170, 330, 64, 'PLAY', { iconName: 'play' }) + UI.button(420, 170, 330, 64, 'PLAY', { iconName: 'play', state: 'pressed' }) + UI.button(780, 170, 330, 64, 'START GAME', { iconName: 'play', state: 'disabled' }) +
  UI.button(60, 270, 330, 64, 'JOIN ROOM', { kind: 'brand', iconName: 'link' }) + UI.button(420, 274, 330, 56, 'BACK TO LOBBY', { kind: 'secondary', iconName: 'home', size: 22 }) + UI.button(780, 270, 330, 64, 'REMATCH', { iconName: 'replay' }) +
  label('Icon buttons (56 px touch target)', 1170, 150) + ['back', 'gear', 'sound', 'qr', 'share', 'close', 'hand'].map((n, i) => UI.iconButton(1200 + (i % 4) * 92, 210 + Math.floor(i / 4) * 92, n, { kind: i === 3 ? 'brand' : 'secondary' })).join('') +
  label('Room code · filled / empty / focus', 60, 400) + UI.codeTiles(60, 420, 'KZPW', { w: 56, h: 66 }) + UI.codeTile(340, 420, '', { state: 'empty' }) + UI.codeTile(406, 420, '', { state: 'focus' }) +
  label('QR card', 520, 400) +
  label('Players · ready / waiting / empty seat', 60, 540) + `<path d="${rrectD(50, 712, 370, 86, 26)}" fill="${C.grape500}"/>` + UI.playerRow(60, 560, 350, S.PLAYERS[0]) + UI.playerRow(60, 640, 350, S.PLAYERS[3]) + UI.emptySeat(60, 720, 350) +
  label('HUD · scores, timer, touches', 470, 540) + UI.scorePill(470, 570, 'coral', 4, { w: 84, h: 50 }) + UI.timerPill(660, 573, '1:42') + UI.scorePill(760, 570, 'cyan', 3, { w: 84, h: 50 }) + UI.touchPips(658, 640, 2, 'coral') +
  label('Ready badges', 900, 540) + UI.readyBadge(920, 590, true) + UI.readyBadge(970, 590, false) + UI.teamChip(900, 630, 'coral') + UI.teamChip(980, 630, 'cyan') +
  label('Toast', 470, 700) + UI.toast(600, 716, 'Pip joined the room!') +
  label('Banners', 60, 830) + UI.banner(250, 860, 280, 'VICTORY!', { size: 44 }) + UI.banner(620, 864, 270, 'POINT CORAL!', { ramp: RAMP.coral, size: 34 }) + UI.banner(980, 860, 280, 'SO CLOSE!', { ramp: RAMP.grape, size: 44 }) +
  label('Phone position badge', 1170, 400) + UI.positionBadge(1262, 510, 2, 4, 'coral') + UI.positionBadge(1446, 510, 3, 4, 'cyan') +
  label('Avatars', 60, 1000) + Object.keys(FRIENDS).map((k, i) => UI.avatar(100 + i * 90, 1060, 72, k, i === 0 ? null : i < 3 ? 'coral' : 'cyan')).join('') +
  label('Panel', 560, 1000) + UI.panel(560, 1020, 260, 110) + uiText('Cream panel · 28 px radius · 6 px lip', { x: 580, y: 1080, size: 15, weight: 800 }) +
  label('Icons', 880, 1000) + UI.ICONS.map((n, i) => UI.icon(n, 900 + (i % 9) * 44, 1040 + Math.floor(i / 9) * 44, 28, { color: C.grape500, weight: 2.8 })).join('') +
  UI.qrCard(520, 420, 110, S.qrMatrix);
await emit('ui/components-sheet', doc(CS.w, CS.h, compSheet), [{ suffix: '', width: CS.w }]);
const compPng = renderPng(doc(CS.w, CS.h, compSheet), CS.w);

// ======================= SCREENS =======================
const screens = [
  ['01-main-menu', S.menuScreen], ['02-play-create-or-join', S.playSheetScreen], ['03-lobby', S.lobbyScreen], ['04-arrange-phones', () => S.arrangeScreen(2)],
  ['05-gameplay', S.gameplayScreen], ['06-point-scored', S.pointScreen], ['07-results-win', () => S.resultsScreen(true)], ['08-results-lose', () => S.resultsScreen(false)],
];
const screenBodies = {}, screenPng = {};
for (const [name, fn] of screens) {
  screenBodies[name] = fn();
  await emit(`screens/${name}`, doc(W, H, screenBodies[name]), at(W));
  screenPng[name] = renderPng(doc(W, H, screenBodies[name]), W * 2);
}
const board = S.boardScreen();
await emit('screens/09-four-phone-board', doc(board.w, board.h, board.body), [{ suffix: '', width: 1800 }, { suffix: '@2x', width: 3600 }]);
const boardPng = renderPng(doc(board.w, board.h, board.body), 1900);

// ======================= PREVIEW BOARDS =======================
const device = (name, x, y, w) => {
  const s = w / (W + 28), h = (H + 28) * s;
  return `<g transform="translate(${r2(x)} ${r2(y)}) scale(${r2(s)})">` +
    `<path d="${rrectD(8, 14, W + 28, H + 28, 58)}" fill="${C.ink}" opacity="0.3"/>` +
    `<path d="${rrectD(0, 0, W + 28, H + 28, 58)}" fill="#1B0F2E" stroke="${C.ink}" stroke-width="4"/>` +
    img(screenPng[name], 14, 14, W, H, 46) +
    `<path d="${rrectD((W + 28) / 2 - 50, 24, 100, 26, 13)}" fill="#0E0718"/></g>`;
};
// screens overview
const SO = { w: 3700, h: 1200 };
const titles = ['Main menu', 'Play: create or join', 'Lobby', 'Arrange phones', 'Gameplay (phone 2)', 'Point scored (phone 3)', 'Results: win', 'Results: lose'];
const so = `<rect width="${SO.w}" height="${SO.h}" fill="${C.grape900}"/>` + displayText('Slime Volley · screens (390 × 844)', { x: 80, y: 110, size: 64, anchor: 'start' }) +
  screens.map(([n], i) => device(n, 80 + i * 450, 170, 420) + uiText(`${String(i + 1).padStart(2, '0')}  ${titles[i]}`, { x: 80 + i * 450 + 210, y: 1150, size: 26, weight: 900, fill: C.cream50, anchor: 'middle' })).join('');
await emitPngOnly('previews/screens-overview', doc(SO.w, SO.h, so), SO.w);

// mascot model sheet
const MS = { w: 2600, h: 1720 };
const guide = (() => {
  const x = 120, y = 230, s = 2.2; // front view with proportion guides
  const L = (y1, t) => `<path d="M${x - 20} ${y + y1 * s}L${x + 200 * s + 20} ${y + y1 * s}" fill="none" stroke="${C.grape500}" stroke-width="3" stroke-dasharray="10 8"/>` + uiText(t, { x: x + 200 * s + 30, y: y + y1 * s + 6, size: 18, weight: 900, fill: C.grape500 });
  return place(slime({ expr: 'neutral' }), 200, 200, x, y, 200 * s) + L(40, 'top of dome') + L(112, 'eye line · 48%') + L(176, 'skirt notches') + L(192, 'ground') +
    `<path d="M${x + 23 * s} ${y + 200 * s + 30}L${x + 177 * s} ${y + 200 * s + 30}" fill="none" stroke="${C.grape500}" stroke-width="3"/>` + uiText('body width = body height', { x: x + 100 * s, y: y + 200 * s + 60, size: 18, weight: 900, fill: C.grape500, anchor: 'middle' });
})();
const swatch = (x, y, col, name) => `<path d="${rrectD(x, y, 70, 70, 16)}" fill="${col}" stroke="${C.ink}" stroke-width="4"/>` + uiText(name, { x: x + 35, y: y + 96, size: 15, weight: 900, anchor: 'middle' });
const ms = `<rect width="${MS.w}" height="${MS.h}" fill="${C.cream50}"/>` +
  displayText('Bloop · model sheet', { x: 80, y: 110, size: 64, anchor: 'start', fill: C.lime500 }) +
  uiText('One rig draws every pose, so proportions, palette and outline never drift.', { x: 80, y: 160, size: 24, weight: 800, opacity: 0.75 }) +
  guide +
  uiText('TURNAROUND', { x: 820, y: 230, size: 20, weight: 900, fill: C.grape500, ls: 2 }) +
  ['front', 'threequarter', 'side'].map((v, i) => place(slime({ view: v, expr: 'happy' }), 200, 200, 800 + i * 290, 250, 270) + uiText(['Front', 'Three-quarter', 'Side'][i], { x: 935 + i * 290, y: 545, size: 20, weight: 900, anchor: 'middle' })).join('') +
  uiText('PALETTE', { x: 1720, y: 230, size: 20, weight: 900, fill: C.grape500, ls: 2 }) +
  swatch(1720, 260, C.lime300, 'lime-300') + swatch(1810, 260, C.lime500, 'lime-500') + swatch(1900, 260, C.lime700, 'lime-700') + swatch(1990, 260, C.cream50, 'cream-50') + swatch(2080, 260, C.coral300, 'blush') + swatch(2170, 260, C.ink, 'ink') +
  uiText('• Light from the top-left: light rim, base, shadow crescent', { x: 1720, y: 420, size: 18, weight: 800 }) +
  uiText('• Ink outline is 2.7% of height, one stroke around the whole shape', { x: 1720, y: 450, size: 18, weight: 800 }) +
  uiText('• Curl always leans right · three skirt scallops', { x: 1720, y: 480, size: 18, weight: 800 }) +
  uiText('• Jelly bubbles sit in the shadow side', { x: 1720, y: 510, size: 18, weight: 800 }) +
  uiText('EXPRESSIONS', { x: 80, y: 820, size: 20, weight: 900, fill: C.grape500, ls: 2 }) +
  EXPRESSIONS.map((e, i) => place(slime({ expr: e }), 200, 200, 70 + i * 360, 840, 300) + uiText(e[0].toUpperCase() + e.slice(1), { x: 220 + i * 360, y: 1160, size: 22, weight: 900, anchor: 'middle' })).join('') +
  uiText('POSES', { x: 80, y: 1230, size: 20, weight: 900, fill: C.grape500, ls: 2 }) +
  Object.entries(POSES).map(([k, p], i) => place(slime(p), 200, 200, 70 + i * 310, 1260, 270) + uiText(k[0].toUpperCase() + k.slice(1), { x: 205 + i * 310, y: 1580, size: 22, weight: 900, anchor: 'middle' })).join('') +
  hitSpark(1640, 1450, 'coral', 0.4, 1);
await emitPngOnly('previews/bloop-model-sheet', doc(MS.w, MS.h, ms), MS.w);
const modelPng = renderPng(doc(MS.w, MS.h, ms), 1300);

// brand board
const BB = { w: 2400, h: 1350 };
const bb = menuBackground(BB.w, BB.h, { raysY: 520, hills: false }) +
  place(wm.body, wm.w, wm.h, 120, 90, 900) + place(lg.body, lg.w, lg.h, 1250, 40, 960) +
  iconImg(140, 520, 430) +
  `<g transform="translate(620 640) scale(0.6)">${gi.body}</g>` +
  [192, 96, 48].map((s, i) => iconImg(1000 + i * 230, 700 + (192 - s) / 2, s)).join('') +
  uiText('App icon · 1024 / 192 / 96 / 48', { x: 140, y: 1000, size: 24, weight: 900, fill: C.cream50 }) +
  uiText('Game tile', { x: 620, y: 1000, size: 24, weight: 900, fill: C.cream50 }) +
  place(lineup, 1560, 380, 1000, 960, 1300);
await emitPngOnly('previews/brand-board', doc(BB.w, BB.h, bb), BB.w);

// contact sheet: everything at a glance
const CT = { w: 4000, h: 4520 };
const sec = (t, x, y) => displayText(t, { x, y, size: 56, anchor: 'start', fill: C.cream50 });
const ct = `<rect width="${CT.w}" height="${CT.h}" fill="${C.grape900}"/>` +
  displayText('MOBOP · Slime Volley · visual direction v1 (proposal)', { x: 100, y: 130, size: 84, anchor: 'start' }) +
  uiText('Proposed assets for review — not approved for production.', { x: 100, y: 190, size: 32, weight: 900, fill: C.lilac300 }) +
  // branding row
  sec('Branding', 100, 300) +
  `<g transform="translate(100 330)">${place(wm.body, wm.w, wm.h, 0, 0, 900)}</g>` + place(lg.body, lg.w, lg.h, 1050, 260, 620) +
  iconImg(1760, 340, 368) + `<g transform="translate(2180 340) scale(0.72)">${gi.body}</g>` +
  `<g transform="translate(2620 330) scale(0.85)">${pal.body}</g>`.replace(`<rect width="${pal.w}" height="${pal.h}" fill="${C.cream50}"/>`, `<path d="${rrectD(0, 0, pal.w, pal.h, 40)}" fill="${C.cream50}"/>`) +
  // mascot row
  sec('Bloop · expressions & poses', 100, 1180) +
  place(mainBody, 1024, 1024, 60, 1200, 700) +
  EXPRESSIONS.map((e, i) => `<path d="${circleD(900 + i * 300 + 120, 1350, 128)}" fill="${C.grape700}"/>` + place(slime({ expr: e }), 200, 200, 900 + i * 300, 1220, 240)).join('') +
  Object.values(POSES).map((p, i) => place(slime(p), 200, 200, 900 + i * 380, 1560, 300)).join('') +
  // friends
  sec('Friends (lobby avatars)', 100, 1910) + place(lineup, 1560, 380, 100, 1930, 1700) +
  // fx
  sec('Game art & FX', 1950, 1910) +
  `<g transform="translate(1950 1960) scale(0.62)">${fxSheet((t, S) => hitSpark(S / 2, S / 2, 'coral', t, 1.25))}</g>` +
  `<g transform="translate(2620 1960) scale(0.62)">${fxSheet((t, S) => hitSpark(S / 2, S / 2, 'cyan', t, 1.25))}</g>` +
  `<g transform="translate(1950 2130) scale(0.62)">${fxSheet((t, S) => splat(S / 2, S * 0.78, t, 'lime', 1.05))}</g>` +
  `<g transform="translate(2620 2130) scale(0.62)">${sheet(BOUNCE.slice(0, 4), 256)}</g>` +
  // screens
  sec('Screens', 100, 2420) +
  screens.map(([n], i) => device(n, 100 + i * 475, 2460, 440)).join('') +
  uiText('01 Menu · 02 Create/Join · 03 Lobby · 04 Arrange · 05 Gameplay · 06 Point · 07 Win · 08 Lose', { x: 100, y: 3460, size: 32, weight: 900, fill: C.lilac300 }) +
  sec('Shared board · 4 phones', 100, 3580) + img(boardPng, 100, 3620, 1400, (1400 * board.h) / board.w, 24) +
  sec('UI components', 1620, 3580) + img(compPng, 1620, 3620, 1100, (1100 * CS.h) / CS.w, 24) +
  sec('Mascot model sheet', 2820, 3580) + img(modelPng, 2820, 3620, 1080, (1080 * MS.h) / MS.w, 24);
await emitPngOnly('previews/contact-sheet', doc(CT.w, CT.h, ct), CT.w);

// ======================= V2 (volleyball + slime players) =======================
// Generated last so the v1 output above stays byte-identical. Not covered by the v1 approval.
await forgeV2();

// ======================= GHOST CHASE (proposal) =======================
// Generated after v2 so everything above stays byte-identical. Writes only to design-preview/ghost-chase/.
const chaseMeta = await forgeChase();

// ======================= BUMPER BASH (proposal) =======================
// Generated after Ghost Chase so everything above stays byte-identical. Writes only to design-preview/bumper-bash/.
const bashMeta = await forgeBash();

// ======================= INDEX =======================
const V2_NOTE = '> **v2, requested by the user 2026-11-07, pending visual review.** Not covered by the v1 approval and not in `apps/client/src/assets/`.\n\n';
const isV2 = (f) => f.file.startsWith('v2/') || f.file.startsWith('previews/v2-');
const isChase = (f) => f.file.startsWith('ghost-chase/');
const isBash = (f) => f.file.startsWith('bumper-bash/');
const BASH_NOTE = '> **Bumper Bash art proposal, PENDING USER APPROVAL** (`bumper-bash-pending-review`). Not covered by any approval and not in `apps/client/src/assets/`. Includes a proposed palette exception (tangerine for the orange car). Details: `bumper-bash/README.md`.\n\n';
const CHASE_NOTE = '> **Ghost Chase art proposal, PENDING USER APPROVAL** (`ghost-chase-pending-review`). Not covered by any approval and not in `apps/client/src/assets/`. Details: `ghost-chase/README.md`.\n\n';
const groups = {};
for (const f of written) (groups[isV2(f) ? 'v2 (pending visual review)' : isChase(f) ? 'ghost-chase (pending user approval)' : isBash(f) ? 'bumper-bash (pending user approval)' : f.file.split('/')[0]] ??= []).push(f);
// Approval record. Visual direction v1 was approved by the user on 2026-11-07 (commit 8b7ab45).
// If you change the art, set APPROVED = false and get explicit user approval again.
const APPROVED = { approved: true, on: '2026-11-07', commit: '8b7ab45' };
let md = '# design-preview: MOBOP / Slime Volley assets\n\n' +
  (APPROVED.approved
    ? `> **Status: APPROVED by the user on ${APPROVED.on} (visual direction v1, commit ${APPROVED.commit}).** App code still imports only the copies in \`apps/client/src/assets/\`.\n`
    : '> **Status: PROPOSAL, awaiting user approval.** Nothing in this folder may be imported by application code.\n') +
  '> Regenerate with `npm run forge` in `tools/asset-forge`.\n\n';
for (const [g, files] of Object.entries(groups)) {
  md += `## ${g}\n\n` + (g.startsWith('v2') ? V2_NOTE : g.startsWith('ghost-chase') ? CHASE_NOTE : g.startsWith('bumper-bash') ? BASH_NOTE : '') + '| File | Format | Size |\n|---|---|---|\n';
  for (const f of files) md += `| \`${f.file}\` | ${f.format} | ${f.w ? `${f.w}×${f.h}` : 'vector'} |\n`;
  md += '\n';
}
await writeFile(path.join(OUT, 'README.md'), md);
await writeFile(path.join(OUT, 'manifest.json'), JSON.stringify({ status: APPROVED.approved ? 'approved' : 'proposed', approved: APPROVED.approved, approvedOn: APPROVED.on, approvedCommit: APPROVED.commit, generated: new Date().toISOString(), files: written.map((f) => (isV2(f) ? { ...f, status: 'v2-pending-review' } : isChase(f) ? { ...f, status: 'ghost-chase-pending-review' } : isBash(f) ? { ...f, status: 'bumper-bash-pending-review' } : f)), ghostChase: chaseMeta, bumperBash: bashMeta }, null, 2));
console.log(`forged ${written.length} files`);
