// Screen designs at 390 x 844 (1x). Each returns an SVG body string for a 390x844 box.
import QRCode from 'qrcode';
import { C, RAMP } from './tokens.mjs';
import { rrectD, circleD, ellipseD, place, uid, r2 } from './lib.mjs';
import { slime, bloop } from './bloop.mjs';
import { wordmark, slimeVolleyLogo } from './branding.mjs';
import {
  PHONE, FLOOR_Y, courtSky, courtFloor, edgeNet, hitSpark, splat, trail, flickStroke, confetti, sparkle, rays, menuBackground, puff,
} from './gameart.mjs';
import {
  button, iconButton, panel, banner, codeTiles, playerRow, emptySeat, scorePill, timerPill, touchPips, toast, positionBadge, qrCard, displayText, uiText, icon,
} from './ui.mjs';

const W = PHONE.w, H = PHONE.h;
export const ROOM = 'KZPW';

function statusBar(light = true) {
  const c = light ? C.cream50 : C.ink;
  return uiText('9:41', { x: 32, y: 32, size: 16, weight: 900, fill: c }) +
    `<path d="${rrectD(W - 58, 20, 28, 14, 4)}" fill="none" stroke="${c}" stroke-width="2"/><path d="${rrectD(W - 55, 23, 18, 8, 2)}" fill="${c}"/><path d="${rrectD(W - 28, 24, 3, 6, 1.5)}" fill="${c}"/>` +
    [0, 1, 2, 3].map((i) => `<path d="${rrectD(W - 100 + i * 6, 31 - i * 3, 4, 3 + i * 3, 1)}" fill="${c}"/>`).join('');
}
const homeIndicator = (light = true) => `<path d="${rrectD(W / 2 - 67, H - 13, 134, 5, 2.5)}" fill="${light ? C.cream50 : C.ink}" opacity="0.85"/>`;

export const qrMatrix = (() => {
  const q = QRCode.create(`https://mobop.app/j/${ROOM}`, { errorCorrectionLevel: 'H' });
  const n = q.modules.size, d = q.modules.data;
  return Array.from({ length: n }, (_, j) => Array.from({ length: n }, (_, i) => !!d[j * n + i]));
})();

// ---------------- A. Main menu ----------------
export function menuScreen() {
  const wm = wordmark(), lg = slimeVolleyLogo();
  const hero = place(bloop({ expr: 'happy', view: 'threequarter', arms: 'up', sx: 0.97, sy: 1.03 }), 200, 200, W / 2 - 105, 392, 210);
  const pip = place(slime({ ramp: 'coral', tuft: 'twin', expr: 'mischievous', view: 'threequarter', flip: true }), 200, 200, 8, 488, 112);
  const splashC = place(slime({ ramp: 'cyan', tuft: 'wave', expr: 'excited', view: 'threequarter', arms: 'up' }), 200, 200, W - 122, 478, 116);
  return menuBackground(W, H, { raysY: 330 }) +
    statusBar() +
    place(wm.body, wm.w, wm.h, W / 2 - 78, 58, 156) +
    place(lg.body, lg.w, lg.h, W / 2 - 172, 104, 344) +
    hero + pip + splashC +
    button(36, 650, W - 72, 72, 'PLAY', { kind: 'primary', iconName: 'play', size: 34 }) +
    iconButton(64, 774, 'gear') + iconButton(W / 2, 774, 'sound') + iconButton(W - 64, 774, 'hand', { kind: 'secondary' }) +
    uiText('Settings', { x: 64, y: 822, size: 13, weight: 900, fill: C.lilac300, anchor: 'middle' }) +
    uiText('Sound', { x: W / 2, y: 822, size: 13, weight: 900, fill: C.lilac300, anchor: 'middle' }) +
    uiText('How to play', { x: W - 64, y: 822, size: 13, weight: 900, fill: C.lilac300, anchor: 'middle' }) +
    homeIndicator();
}

// ---------------- A2. Play sheet (Create / Join) ----------------
export function playSheetScreen() {
  const top = 392;
  return menuScreen() +
    `<rect width="${W}" height="${H}" fill="${C.grape900}" opacity="0.62"/>` +
    place(bloop({ expr: 'mischievous', shadow: false, sx: 0.98, sy: 1.02 }), 200, 200, W - 150, top - 104, 120) +
    `<path d="${rrectD(0, top, W, H - top + 40, 36)}" fill="${C.cream50}" stroke="${C.ink}" stroke-width="3"/>` +
    `<path d="${rrectD(W / 2 - 28, top + 12, 56, 6, 3)}" fill="${C.cream300}"/>` +
    displayText('Play Slime Volley', { x: 28, y: top + 64, size: 30, anchor: 'start', fill: C.grape500, outline: 0, drop: 0 }) +
    uiText('Host a room, then friends join with the code.', { x: 28, y: top + 92, size: 15, weight: 800, opacity: 0.75 }) +
    button(28, top + 112, W - 56, 64, 'CREATE ROOM', { kind: 'primary', iconName: 'plus' }) +
    `<path d="M28 ${top + 222}L${W / 2 - 70} ${top + 222}M${W / 2 + 70} ${top + 222}L${W - 28} ${top + 222}" fill="none" stroke="${C.cream300}" stroke-width="3" stroke-linecap="round"/>` +
    uiText('or join a friend', { x: W / 2, y: top + 228, size: 15, weight: 900, anchor: 'middle', opacity: 0.6 }) +
    codeTiles(28, top + 252, 'KZ__', { w: 56, h: 70, gap: 10, focusIndex: 2 }) +
    iconButton(W - 28 - 33, top + 287, 'qr', { d: 64, kind: 'brand' }) +
    button(28, top + 346, W - 56, 64, 'JOIN ROOM', { kind: 'brand', iconName: 'link', state: 'disabled' }) +
    homeIndicator(false);
}

// ---------------- B. Lobby ----------------
export const PLAYERS = [
  { name: 'Mia', friend: 'pip', team: 'coral', ready: true, host: true, you: true },
  { name: 'Leo', friend: 'jam', team: 'coral', ready: true },
  { name: 'Sami', friend: 'splash', team: 'cyan', ready: true },
  { name: 'Ava', friend: 'zest', team: 'cyan', ready: false },
];
export function lobbyScreen() {
  const x = 20, w = W - 40;
  let rows = '';
  PLAYERS.forEach((p, i) => { rows += playerRow(x, 368 + i * 80, w, p); });
  return menuBackground(W, H, { raysY: 200, hills: false }) + statusBar() +
    iconButton(48, 82, 'back', { d: 52 }) +
    displayText('ROOM', { x: W / 2, y: 96, size: 34 }) +
    iconButton(W - 48, 82, 'share', { d: 52 }) +
    panel(x, 128, w, 196) +
    uiText('ROOM CODE', { x: x + 22, y: 162, size: 14, weight: 900, fill: C.grape500, ls: 1.5 }) +
    codeTiles(x + 20, 180, ROOM, { w: 40, h: 54, gap: 6 }) +
    uiText('Scan the code, or type', { x: x + 22, y: 270, size: 15, weight: 800, opacity: 0.75 }) +
    uiText('it in Join Room.', { x: x + 22, y: 290, size: 15, weight: 800, opacity: 0.75 }) +
    qrCard(x + w - 140, 146, 126, qrMatrix) +
    uiText('PLAYERS', { x: x + 4, y: 356, size: 14, weight: 900, fill: C.cream50, ls: 1.5 }) +
    uiText('4 / 4 · 3 ready', { x: x + w - 4, y: 356, size: 14, weight: 900, fill: C.lilac300, anchor: 'end' }) +
    rows +
    button(x, 704, w, 64, 'START GAME', { kind: 'primary', iconName: 'play' }) +
    uiText('Waiting for Ava to get ready…', { x: W / 2, y: 806, size: 15, weight: 800, fill: C.lilac300, anchor: 'middle' }) +
    homeIndicator();
}

// ---------------- B2. Arrange phones ----------------
export function arrangeScreen(n = 2, total = 4) {
  const team = n <= total / 2 ? 'coral' : 'cyan';
  const leftTeam = n - 1 <= total / 2 ? 'coral' : 'cyan', rightTeam = n + 1 <= total / 2 ? 'coral' : 'cyan';
  const stripe = (x, t, dir) => `<path d="${rrectD(x, 150, 14, 560, 7)}" fill="${RAMP[t].base}" stroke="${C.ink}" stroke-width="3"/>` +
    [0, 1, 2].map((i) => icon('back', x + (dir === 'l' ? 34 : -20), 360 + i * 60, 22, { color: C.cream50, weight: 4 }).replace('translate', dir === 'r' ? 'rotate(180 ' + (x - 20) + ' ' + (360 + i * 60) + ') translate' : 'translate')).join('');
  const mini = [1, 2, 3, 4].map((i) => {
    const t = i <= total / 2 ? 'coral' : 'cyan', on = i === n;
    const mx = W / 2 - 100 + (i - 1) * 52;
    return `<path d="${rrectD(mx, 600, 44, 80, 10)}" fill="${on ? RAMP[t].base : C.grape700}" stroke="${on ? C.ink : C.grape300}" stroke-width="3"/>` +
      displayText(String(i), { x: mx + 22, y: 650, size: 22, fill: on ? C.cream50 : C.lilac300, outline: on ? 3 : 0, drop: 0 });
  }).join('') + `<path d="M${W / 2 + 2} 592L${W / 2 + 2} 688" fill="none" stroke="${C.cream50}" stroke-width="4" stroke-linecap="round" stroke-dasharray="2 10"/>`;
  return menuBackground(W, H, { raysY: 380, hills: false }) + statusBar() +
    displayText('Place your phone', { x: W / 2, y: 104, size: 32 }) +
    uiText('Line up the coloured edges with your neighbours.', { x: W / 2, y: 134, size: 15, weight: 800, fill: C.lilac300, anchor: 'middle' }) +
    (n > 1 ? stripe(0, leftTeam, 'l') : '') + (n < total ? stripe(W - 14, rightTeam, 'r') : '') +
    positionBadge(W / 2, 370, n, total, team) +
    uiText(team === 'coral' ? 'TEAM CORAL · LEFT SIDE' : 'TEAM CYAN · RIGHT SIDE', { x: W / 2, y: 540, size: 16, weight: 900, fill: C.cream50, anchor: 'middle', ls: 1.5 }) +
    uiText('Net', { x: W / 2 + 2, y: 584, size: 13, weight: 900, fill: C.cream50, anchor: 'middle' }) +
    mini +
    button(36, 724, W - 72, 64, "I'M IN PLACE", { kind: 'primary', iconName: 'check' }) +
    homeIndicator();
}

// ---------------- D. Gameplay ----------------
function hud({ coral = 4, cyan = 3, time = '1:42', touches = 2, team = 'coral', showTimer = true } = {}) {
  return scorePill(20, 40, 'coral', coral, { w: 84, h: 50 }) +
    scorePill(W - 104, 40, 'cyan', cyan, { w: 84, h: 50 }) +
    (showTimer ? timerPill(W / 2, 43, time) : '') +
    touchPips(W / 2, 108, touches, team);
}

/** Phone view at world x offset. index: 1..4 */
export function courtPhone(index, { total = 4, ball, fx = '', hudOpts = {}, label } = {}) {
  const team = index <= total / 2 ? 'coral' : 'cyan';
  const worldX = (index - 1) * (W + 45);
  const net = index === total / 2 ? edgeNet(W, 'right') : index === total / 2 + 1 ? edgeNet(W, 'left') : '';
  const clip = uid('ph');
  return `<clipPath id="${clip}"><rect width="${W}" height="${H}"/></clipPath><g clip-path="url(#${clip})">` +
    courtSky(W, H, worldX) + courtFloor(W, team, worldX) + net + fx + (ball ?? '') +
    hud({ team, ...hudOpts }) +
    (label ? `<path d="${rrectD(16, FLOOR_Y + 22, 112, 34, 17)}" fill="${C.cream50}" stroke="${C.ink}" stroke-width="3"/>` + uiText(label, { x: 72, y: FLOOR_Y + 45, size: 15, weight: 900, anchor: 'middle' }) : '') +
    `</g>` + homeIndicator(false);
}

const BALL_W = 116; // Bloop body ≈ 90 px (8 mm radius) inside a 116 px rig box
const ballAt = (cx, cy, o = {}) => place(bloop({ shadow: false, ...o }), 200, 200, cx - BALL_W / 2, cy - BALL_W * 0.58, BALL_W);
const groundShadow = (cx, height) => `<path d="${ellipseD(cx, FLOOR_Y + 4, Math.max(18, 44 - height / 14), 7)}" fill="${C.ink}" opacity="0.16"/>`;

export function gameplayScreen() {
  const bx = 250, by = 300;
  const t = trail([[138, 548, 18], [160, 470, 24], [188, 404, 29], [218, 348, 33]]);
  return courtPhone(2, {
    fx: groundShadow(bx, FLOOR_Y - by) + flickStroke(96, 660, 160, 556) + t + hitSpark(126, 586, 'coral', 0.35, 0.9),
    ball: ballAt(bx, by, { expr: 'excited', sx: 0.86, sy: 1.16, axis: 52 }),
    hudOpts: { touches: 2 }, label: 'Mia · YOU',
  });
}

export function pointScreen() {
  return courtPhone(3, {
    fx: splat(210, FLOOR_Y + 6, 0.55, 'lime', 1.1) + puff(150, FLOOR_Y, 0.4) + puff(280, FLOOR_Y, 0.6),
    ball: place(bloop({ expr: 'sad', sx: 1.28, sy: 0.7, shadow: false, puddle: false }), 200, 200, 210 - 70, FLOOR_Y - 128, 140),
    hudOpts: { coral: 5, cyan: 3, touches: 0, team: 'cyan' }, label: 'Sami',
  }) + `<rect width="${W}" height="${H}" fill="${C.coral500}" opacity="0.12"/>` +
    banner(W / 2, 230, 270, 'POINT CORAL!', { ramp: RAMP.coral, size: 34 }) +
    place(slime({ ramp: 'coral', tuft: 'twin', expr: 'excited', arms: 'cheer', shadow: false }), 200, 200, W / 2 - 50, 120, 100) +
    displayText('+1', { x: 62, y: 172, size: 40, fill: C.sunny300, outline: 5, drop: 3 }) +
    sparkle(320, 330, 16) + sparkle(70, 320, 12, C.cream50);
}

/** The whole 4-phone board (returns {w,h,body}) – phones drawn as devices on a table. */
export function boardScreen() {
  const gap = 45, bez = 16, pw = W + bez * 2, ph = H + bez * 2 + 40;
  const totalW = pw * 4 + gap * 3 + 120, totalH = ph + 220;
  const ox = 60, oy = 120;
  // Bloop arc across phone 2 -> 3 (world coords: phone i starts at (i-1)*(W+gap+2*bez))
  const step = W + gap + bez * 2;
  const arc = (u) => { const x0 = step * 1 + 160, x1 = step * 2 + 230; const x = x0 + (x1 - x0) * u; const y = 560 - Math.sin(u * Math.PI) * 400; return [x, y]; };
  const phones = [1, 2, 3, 4].map((i) => {
    const px = ox + (i - 1) * (pw + gap), py = oy;
    // ball / fx belong to whichever phone they are on
    const pieces = [];
    for (let k = 1; k <= 13; k++) {
      const u = k / 20, [wx, wy] = arc(u);
      const lx = wx - (i - 1) * step;
      if (lx > -40 && lx < W + 40) pieces.push(`<path d="${circleD(lx, wy, 9)}" fill="${C.cream50}" stroke="${C.lilac300}" stroke-width="3"/>`);
    }
    const [bx, by] = arc(0.76), lx = bx - (i - 1) * step;
    const ball = lx > -80 && lx < W + 80 ? ballAt(lx, by, { expr: 'mischievous', rot: 10 }) + groundShadow(lx, FLOOR_Y - by) : '';
    const fx = i === 2 ? hitSpark(160, 560, 'coral', 0.5, 0.8) : '';
    const labels = ['Mia', 'Leo', 'Sami', 'Ava'];
    return `<g transform="translate(${px} ${py})">` +
      `<path d="${rrectD(6, 14, pw, ph, 56)}" fill="${C.ink}" opacity="0.35"/>` +
      `<path d="${rrectD(0, 0, pw, ph, 56)}" fill="#1B0F2E" stroke="${C.ink}" stroke-width="4"/>` +
      `<path d="${rrectD(6, 6, pw - 12, ph - 12, 50)}" fill="none" stroke="#3B2A5C" stroke-width="3"/>` +
      `<g transform="translate(${bez} ${bez + 20})"><clipPath id="pc${i}"><path d="${rrectD(0, 0, W, H, 40)}"/></clipPath><g clip-path="url(#pc${i})">` +
      courtPhone(i, { fx: fx + pieces.join(''), ball, hudOpts: { coral: 4, cyan: 3, touches: i <= 2 ? 1 : 0, team: i <= 2 ? 'coral' : 'cyan', showTimer: i === 2 || i === 3 }, label: labels[i - 1] }) +
      `</g></g>` +
      `<path d="${rrectD(pw / 2 - 40, 14, 80, 18, 9)}" fill="#0E0718"/>` +
      `</g>`;
  }).join('');
  const table = `<rect width="${totalW}" height="${totalH}" fill="${C.sand700}"/>` +
    Array.from({ length: 9 }, (_, i) => `<path d="M0 ${60 + i * 150}C${totalW * 0.3} ${40 + i * 150} ${totalW * 0.6} ${90 + i * 150} ${totalW} ${60 + i * 150}" fill="none" stroke="${C.sand500}" stroke-width="5" opacity="0.35"/>`).join('');
  const caption = displayText('4 phones = 1 court', { x: totalW / 2, y: 80, size: 52 }) +
    uiText('Bloop keeps flying through the gap between screens · the two middle phones form the net', { x: totalW / 2, y: totalH - 50, size: 26, weight: 900, fill: C.cream50, anchor: 'middle' });
  return { w: totalW, h: totalH, body: table + phones + caption };
}

// ---------------- E. Results ----------------
export function resultsScreen(win = true) {
  const team = 'coral';
  const bg = win
    ? `<rect width="${W}" height="${H}" fill="${C.grape500}"/>` + rays(W / 2, 330, 1000, 20, C.sunny300, 0.22) + `<path d="${circleD(W / 2, 330, 170)}" fill="${C.sunny300}" opacity="0.25"/>` + confetti(W, 560, team, 46, 11)
    : `<rect width="${W}" height="${H}" fill="${C.grape700}"/>` + rays(W / 2, 360, 1000, 20, C.grape500, 0.25) +
      Array.from({ length: 18 }, (_, i) => `<path d="${rrectD(30 + ((i * 71) % 340), 120 + ((i * 113) % 340), 4, 22, 2)}" fill="${C.grape300}" opacity="0.35"/>`).join('');
  const hero = win
    ? place(bloop({ expr: 'excited', arms: 'cheer', sx: 0.95, sy: 1.06, lift: 6 }), 200, 200, W / 2 - 106, 226, 212) +
      sparkle(80, 250, 20) + sparkle(318, 216, 14, C.cream50) + sparkle(326, 380, 18)
    : place(bloop({ expr: 'sad', arms: 'down', sx: 1.3, sy: 0.64, puddle: true, shadow: false }), 200, 200, W / 2 - 125, 236, 250);
  const scoreCard = panel(28, 482, W - 56, 128, { r: 28 }) +
    scorePill(56, 512, 'coral', 7, { w: 96, h: 60, label: false }) + scorePill(W - 152, 512, 'cyan', 5, { w: 96, h: 60, label: false }) +
    displayText('–', { x: W / 2, y: 560, size: 40, fill: C.grape500, outline: 0, drop: 0 }) +
    uiText('TEAM CORAL', { x: 104, y: 596, size: 13, weight: 900, anchor: 'middle', ls: 1.2 }) +
    uiText('TEAM CYAN', { x: W - 104, y: 596, size: 13, weight: 900, anchor: 'middle', ls: 1.2 }) +
    (win ? icon('crown', 104, 500, 30, { color: C.sunny500, weight: 2.6 }) : icon('crown', 104, 500, 30, { color: C.sunny500, weight: 2.6 }));
  return bg + statusBar() +
    (win ? banner(W / 2, 92, 280, 'VICTORY!', { size: 44 }) : banner(W / 2, 92, 280, 'SO CLOSE!', { ramp: RAMP.grape, size: 44 })) +
    uiText(win ? 'Team Coral wins the match' : 'Team Coral wins · you were on Cyan', { x: W / 2, y: 190, size: 16, weight: 900, fill: C.cream50, anchor: 'middle' }) +
    hero + scoreCard +
    button(28, 640, W - 56, 64, 'REMATCH', { kind: 'primary', iconName: 'replay' }) +
    button(28, 726, W - 56, 56, 'BACK TO LOBBY', { kind: 'secondary', iconName: 'home', size: 22 }) +
    uiText('2 of 4 want a rematch', { x: W / 2, y: 816, size: 14, weight: 900, fill: C.lilac300, anchor: 'middle' }) +
    homeIndicator();
}
