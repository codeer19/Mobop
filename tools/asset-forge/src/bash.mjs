// Bumper Bash art proposal. Called from forge.mjs after forgeChase(). Writes ONLY to design-preview/bumper-bash/.
// Status: bumper-bash-pending-review. Nothing here may be imported by app code until the user approves it.
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { C } from './tokens.mjs';
import { svgDoc, place, emit, emitPngOnly, renderPng, written, OUT, FONTS_DIR, rrectD, circleD, ellipseD, r2, uid } from './lib.mjs';
import { displayText, uiText } from './text.mjs';
import { panel } from './ui.mjs';
import { encodeGif } from './gif.mjs';
import { CARS, CAR_ORDER, ALT_YELLOW, TANGERINE, EXPRESSIONS, head, chip, car, K } from './car.mjs';
import * as Bw from './bash-world.mjs';
import * as U from './bash-ui.mjs';
import { slimeAt, SLIME_FRAMES, SLIME_BODY } from './v2.mjs';
import { ghostAt, ANIMS as GHOST_ANIMS } from './chase-world.mjs';

const DIR = 'bumper-bash';
const doc = (w, h, body, bg) => svgDoc(w, h, body, bg ? { bg } : {});
const x2 = (w) => [{ suffix: '', width: w }, { suffix: '@2x', width: w * 2 }];
const img = (png, x, y, w, h, r = 0) => { const id = uid('bim'); return `<clipPath id="${id}"><rect x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" rx="${r2(r)}"/></clipPath><image clip-path="url(#${id})" x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" href="data:image/png;base64,${png.toString('base64')}"/>`; };
const FONT_FILES = ['LilitaOne-Regular.ttf', 'Nunito-700.ttf', 'Nunito-800.ttf', 'Nunito-900.ttf'].map((f) => path.join(FONTS_DIR, f));
const rgba = (svg, width) => new Resvg(svg, { fitTo: { mode: 'width', value: width }, font: { fontFiles: FONT_FILES, loadSystemFonts: false, defaultFontFamily: 'Nunito' }, shapeRendering: 2 }).render().pixels;
const clipR = (x, y, w, h, r, body) => { const id = uid('bcc'); return `<clipPath id="${id}"><path d="${rrectD(x, y, w, h, r)}"/></clipPath><g clip-path="url(#${id})">${body}</g>`; };
const strip = (n, cell, fn) => Array.from({ length: n }, (_, i) => `<g transform="translate(${i * cell} 0)">${fn(i, n)}</g>`).join('');

export async function forgeBash() {
  const { CELL, ANCHOR, COLS, ANIMS, ANIM_ORDER, ATLAS_FRAMES, PXMM, ARENA, RIM_T, CORNER, FLOOR_TILE } = Bw;
  const rows = ANIM_ORDER.length;
  const meta = { status: 'bumper-bash-pending-review', pxPerMm1x: r2(PXMM * 1000) / 1000, note: '1x = CSS px on a 390 px wide (70 mm) phone; @2x files are exactly twice that. One scale for the whole set.' };

  // ======================= CARS =======================
  const hero = (k) => Bw.carShadow(256, 256, 3.1) + Bw.carAt({ colour: k, expr: 'happy', rot: -30 }, 256, 256, 3.1);
  for (const k of CAR_ORDER) {
    await emit(`${DIR}/cars/car-${k}-main-512`, doc(512, 512, hero(k)), x2(512));
    await emit(`${DIR}/cars/car-${k}`, doc(CELL, CELL, Bw.carCell(ANIMS.idle.frames[0], k)), x2(CELL));
    const atlas = ANIM_ORDER.map((a, r) => ANIMS[a].frames.map((f, i) => `<g transform="translate(${i * CELL} ${r * CELL})">${Bw.carCell(f, k)}</g>`).join('')).join('');
    await emit(`${DIR}/cars/car-${k}-atlas-${COLS}x${rows}`, doc(CELL * COLS, CELL * rows, atlas), x2(CELL * COLS));
  }
  await emit(`${DIR}/cars/car-shadow`, doc(96, 96, Bw.carShadow(45, 43)), x2(96));
  const exprSheet = EXPRESSIONS.map((e, i) => `<g transform="translate(${i * 128 + 64} 66) scale(2.6)">${head(CARS.red, e)}</g>`).join('');
  await emit(`${DIR}/cars/driver-expressions-${EXPRESSIONS.length}x128`, doc(128 * EXPRESSIONS.length, 128, exprSheet), x2(128 * EXPRESSIONS.length));
  for (const k of CAR_ORDER) {
    await emit(`${DIR}/ui/chips/chip-${k}`, doc(64, 64, chip(k)), x2(64));
    await emit(`${DIR}/ui/chips/chip-${k}-out`, doc(64, 64, chip(k, { out: true })), x2(64));
  }
  meta.car = {
    collisionDiameterMm: Bw.CAR_MM, collisionRadiusMm: Bw.CAR_MM / 2,
    collisionDiameterPx1x: r2(Bw.CAR_MM * PXMM), collisionDiameterPx2x: r2(Bw.CAR_MM * PXMM * 2),
    collisionCircle: 'outer edge of the ink outline of the cream bumper ring; nothing of the car body, wheels or driver reaches past it (FX and the high-speed scarf tail may)',
    facing: '+x (right) in every sprite; rotate the sprite by the sim facing angle',
    outlineMm: r2(K.ow * 0.14), outlinePx1x: r2(K.ow * Bw.UNIT_PX),
    cell: { width: CELL, height: CELL, anchorX: ANCHOR.x, anchorY: ANCHOR.y, note: 'anchor = car centre = collision centre; @2x: cell 312, anchor (156, 156). 1 cell = 28 mm' },
    floorShadow: { file: `${DIR}/cars/car-shadow@2x.png`, note: 'ink 18%, draw under the car, NOT rotated with it (offset +0.54 mm x, +0.9 mm y: light from the top-left). Centre at (45, 43) in the 96 px box = car centre at (42, 38)' },
    colours: Object.fromEntries(CAR_ORDER.map((k) => [k, { name: CARS[k].name, light: CARS[k].light, base: CARS[k].base, shadow: CARS[k].shadow, hoodDecoration: CARS[k].deco, tokens: CARS[k].tokens, paletteException: !!CARS[k].exception }])),
    atlas: Object.fromEntries(CAR_ORDER.map((k) => [k, `${DIR}/cars/car-${k}-atlas-${COLS}x${rows}@2x.png`])),
    atlasGrid: { columns: COLS, rows, frameIndex: 'row-major, one animation per row' },
    anims: Object.fromEntries(ANIM_ORDER.map((a) => [a, { frames: ANIMS[a].frames.length, fps: ANIMS[a].fps, loop: ANIMS[a].loop, atlasFrames: ATLAS_FRAMES[a], note: Bw.ANIM_NOTES[a] }])),
    chips: { size1x: 64, files: Object.fromEntries(CAR_ORDER.map((k) => [k, { normal: `${DIR}/ui/chips/chip-${k}@2x.png`, out: `${DIR}/ui/chips/chip-${k}-out@2x.png` }])) },
  };

  // ======================= ARENA =======================
  for (const p of ['top', 'right', 'bottom', 'left', 'tl', 'tr', 'br', 'bl']) {
    const pc = Bw.rimPiece(p), name = p.length === 2 ? `rim-corner-${p}` : `rim-${p}`;
    await emit(`${DIR}/arena/${name}`, doc(pc.w, pc.h, pc.body), x2(pc.w));
  }
  await emit(`${DIR}/arena/floor-tile-156`, doc(FLOOR_TILE, FLOOR_TILE, Bw.floorTile()), x2(FLOOR_TILE));
  await emit(`${DIR}/arena/void-tile-156`, doc(FLOOR_TILE, FLOOR_TILE, Bw.voidTile()), x2(FLOOR_TILE));
  await emit(`${DIR}/arena/rim-light-on`, doc(24, 24, Bw.rimLight(true)), x2(24));
  await emit(`${DIR}/arena/rim-light-off`, doc(24, 24, Bw.rimLight(false)), x2(24));
  await emit(`${DIR}/arena/rim-pad`, doc(44, 26, Bw.rimPad()), x2(44));
  await emit(`${DIR}/arena/centre-logo-312`, doc(312, 312, Bw.centreLogo()), x2(312));
  await emit(`${DIR}/arena/spawn-spot-96`, doc(96, 96, Bw.spawnSpot()), x2(96));
  await emit(`${DIR}/arena/shrink-chevron-2x48`, doc(96, 44, Bw.shrinkChevron(true) + `<g transform="translate(48 0)">${Bw.shrinkChevron(false)}</g>`), x2(96));
  await emit(`${DIR}/arena/shrink-line-tile`, doc(39, 12, Bw.shrinkLineTile()), x2(39));
  const arenaPng = {};
  for (const n of [2, 3, 4]) {
    const L = Bw.worldLayout(n);
    const seams = L.phones.slice(1).map((x) => `<rect x="${x - Bw.GAP}" y="0" width="${Bw.GAP}" height="844" fill="${C.ink}" opacity="0.55"/>`).join('');
    const body = Bw.arenaWorld(L.w) + seams;
    await emitPngOnly(`${DIR}/arena/previews/arena-${n}-phones-${L.w}x844`, doc(L.w, 844, body), L.w);
    arenaPng[n] = renderPng(doc(L.w, 844, body), L.w);
  }
  { const L = Bw.worldLayout(4), body = Bw.arenaWorld(L.w, 844, { shrink: 0, next: 28, lightsOn: false }) + L.phones.slice(1).map((x) => `<rect x="${x - Bw.GAP}" y="0" width="${Bw.GAP}" height="844" fill="${C.ink}" opacity="0.55"/>`).join('');
    await emitPngOnly(`${DIR}/arena/previews/arena-overtime-shrink-4-phones`, doc(L.w, 844, body), L.w); arenaPng.ot = renderPng(doc(L.w, 844, body), L.w); }
  { // fall over the rim, 2x close-up of the right rim of phone 4
    const L = Bw.worldLayout(4), rc = Bw.arenaRect(L.w), cw = 300, ch = 360, x0 = L.w - cw, y0 = 230;
    const fr = [[0, rc.x1 - 34, 300], [2, rc.x1 + 6, 410], [4, rc.x1 + 24, 500]];
    // the arena goes in as a bitmap: resvg 2.6.2 panics on rim clip groups that end up fully outside a cropped view
    const arenaBmp = renderPng(doc(L.w, 844, Bw.arenaWorld(L.w)), L.w * 2);
    const world = `<image x="0" y="0" width="${L.w}" height="844" href="data:image/png;base64,${arenaBmp.toString('base64')}"/>` + Bw.carShadow(rc.x1 - 120, 360) + U.frameAt('drive', 0, 'blue', rc.x1 - 120, 360, 1, { rot: 30 }) +
      fr.map(([i, x, y]) => U.frameAt('fall', i, 'orange', x, y, 1)).join('') + `<g transform="translate(${rc.x1 + 24} 590)">${Bw.fallPoof(0, 0, 0.3)}</g>`;
    const body = `<path d="${rrectD(0, 0, cw * 2, ch * 2, 24)}" fill="${C.grape900}"/><g transform="scale(2) translate(${-x0} ${-y0})">${world}</g>` +
      `<path d="M${(rc.x1 - x0) * 2} 20L${(rc.x1 - x0) * 2} 60" stroke="${C.cream50}" stroke-width="4" stroke-linecap="round"/>` + uiText('knockout line', { x: (rc.x1 - x0) * 2 - 10, y: 46, size: 22, weight: 900, fill: C.cream50, anchor: 'end' }) +
      uiText('phone edge', { x: cw * 2 - 70, y: ch * 2 - 16, size: 22, weight: 900, fill: C.lilac300, anchor: 'end' });
    await emitPngOnly(`${DIR}/arena/previews/fall-over-rim-closeup`, doc(cw * 2, ch * 2, body), cw * 2);
    arenaPng.fall = renderPng(doc(cw * 2, ch * 2, body), cw * 2);
  }
  const IX = ARENA.inset.left + ARENA.inset.right, IY = ARENA.inset.top + ARENA.inset.bottom;
  meta.arena = {
    floorTile: { file: `${DIR}/arena/floor-tile-156@2x.png`, sizeMm: 28, size1x: FLOOR_TILE, note: 'tile by WORLD position (u = worldX_mm mod 28, v = worldY_mm mod 28): seamless at every phone edge and across gaps. One panel = 14 mm = one car' },
    voidTile: { file: `${DIR}/arena/void-tile-156@2x.png`, sizeMm: 28, note: 'fill the whole screen behind the floor, world-aligned' },
    knockoutLine: 'a rounded rectangle, corner radius 21 mm (117 px at 1x); every rim piece is placed relative to it',
    crossSectionPx1x: { kerbInside: ARENA.IN, rimOutside: ARENA.OUT, total: RIM_T, kerbBlock: ARENA.KERB / 2, note: 'from the line inward: 22 px (3.9 mm) danger kerb; outward: 18 px lip + 12 px side (5.4 mm), then the void' },
    straights: { top: [ARENA.KERB, RIM_T, 'line at y = 30'], bottom: [ARENA.KERB, RIM_T, 'line at y = 22'], left: [RIM_T, ARENA.KERB, 'line at x = 30'], right: [RIM_T, ARENA.KERB, 'line at x = 22'], tileLengthMm: 7, note: 'repeat along each straight run (length = rect side - 2 x 117 px), tiled by world position; crop the last tile at the corner' },
    corners: { size1x: CORNER, note: 'tl: sprite origin = (line rect left - 30, line rect top - 30); tr/br/bl are the same art rotated 90/180/270 deg: place each so its outer corner is 30 px outside the matching line-rect corner' },
    lights: { on: `${DIR}/arena/rim-light-on@2x.png`, off: `${DIR}/arena/rim-light-off@2x.png`, size1x: 24, placement: 'centre on the lip, 9 px (1.6 mm) outside the line, every ~14 mm (78 px) along straights plus one per corner at 45 deg', anim: 'alternate on/off at 4 fps (chase), all on during the countdown' },
    pads: { file: `${DIR}/arena/rim-pad@2x.png`, size1x: [44, 26], placement: 'on the lip centre, long axis along the rim, middle of each side. Decorative only: outside the knockout line, cars never touch them' },
    centreLogo: { file: `${DIR}/arena/centre-logo-312@2x.png`, sizeMm: 56, note: 'centre of the arena rect, under the cars' },
    spawnSpot: { file: `${DIR}/arena/spawn-spot-96@2x.png`, note: 'optional marker at the respawn point (dashed ring = car size)' },
    overtime: { chevron: `${DIR}/arena/shrink-chevron-2x48@2x.png`, chevronFrames: 2, chevronFps: 4, chevronPointsInward: 'down in the sprite (top edge); rotate per edge', nextLineTile: `${DIR}/arena/shrink-line-tile@2x.png`, note: 'draw the dashed tile along the NEXT knockout line, darken the floor between (grape-900 35%), then move every rim piece to the new rect' },
    suggestedInsetMm: { left: r2(ARENA.inset.left / PXMM), right: r2(ARENA.inset.right / PXMM), top: r2(ARENA.inset.top / PXMM), bottom: r2(ARENA.inset.bottom / PXMM), px1x: ARENA.inset, note: 'line rect inset from the outer screen edges of the row; the top inset keeps the 130 px HUD off the floor, the others leave a 20 px strip of void visible beyond the rim' },
    fits: {
      '2': `${Bw.worldLayout(2).w} x 844 px world (148 x 150 mm): line rect ${r2((Bw.worldLayout(2).w - IX) / PXMM)} x ${r2((844 - IY) / PXMM)} mm`,
      '3': `${Bw.worldLayout(3).w} x 844 px world (226 x 150 mm): line rect ${r2((Bw.worldLayout(3).w - IX) / PXMM)} x ${r2((844 - IY) / PXMM)} mm`,
      '4': `${Bw.worldLayout(4).w} x 844 px world (304 x 150 mm): line rect ${r2((Bw.worldLayout(4).w - IX) / PXMM)} x ${r2((844 - IY) / PXMM)} mm`,
    },
  };

  // ======================= FX =======================
  meta.fx = {};
  const fxStrip = async (name, n, cell, fps, loop, fn) => {
    await emit(`${DIR}/fx/${name}-${n}x${cell}`, doc(n * cell, cell, strip(n, cell, (i) => fn(cell / 2, cell / 2, n === 1 ? 0.5 : i / (n - 1)))), x2(n * cell));
    meta.fx[name] = { file: `${DIR}/fx/${name}-${n}x${cell}@2x.png`, frames: n, cell1x: cell, fps, loop, anchor: 'cell centre' };
  };
  for (const st of ['small', 'medium', 'big']) await fxStrip(`impact-${st}`, 5, Bw.IMPACT[st].cell, 20, false, (cx, cy, t) => Bw.impactBurst(cx, cy, 0.08 + t * 0.9, st));
  await fxStrip('dust-puff', 5, 96, 15, false, (cx, cy, t) => Bw.dustPuff(cx, cy, t));
  await fxStrip('ko-burst', 6, 192, 15, false, (cx, cy, t) => Bw.koBurst(cx, cy, t * 0.95));
  await fxStrip('fall-poof', 5, 128, 12, false, (cx, cy, t) => Bw.fallPoof(cx, cy, t));
  await fxStrip('spawn-sparkle', 6, 156, 12, false, (cx, cy, t) => Bw.spawnSparkle(cx, cy, t));
  await fxStrip('confetti-burst', 6, 192, 12, false, (cx, cy, t) => Bw.confettiBurst(cx, cy, 0.1 + t * 0.9));
  await emit(`${DIR}/fx/spawn-bubble-4x156`, doc(4 * CELL, CELL, strip(4, CELL, (i) => place(Bw.bubble(1, i / 4), 200, 200, 0, 0, CELL))), x2(4 * CELL));
  meta.fx['spawn-bubble'] = { file: `${DIR}/fx/spawn-bubble-4x156@2x.png`, frames: 4, cell1x: CELL, fps: 8, loop: true, anchor: 'cell centre = car centre', note: 'over the car for the 1.5 s spawn protection; blink the car alpha 1 / 0.45 at 8 Hz in the last 0.5 s' };
  await emit(`${DIR}/fx/skid-straight`, doc(78, 60, Bw.skidStraight()), x2(78));
  await emit(`${DIR}/fx/skid-curve`, doc(78, 78, Bw.skidCurve()), x2(78));
  meta.fx.skid = { straight: `${DIR}/fx/skid-straight@2x.png`, curve: `${DIR}/fx/skid-curve@2x.png`, note: 'floor decals, ink 18% baked in; two streaks 48 px (8.6 mm) apart = the wheel track; fade out over ~1 s' };
  await emit(`${DIR}/fx/ko-burst-with-text-mock`, doc(192, 192, Bw.koBurst(96, 96, 0.4) + displayText('KO!', { x: 96, y: 112, size: 48, fill: C.cream50, outline: 5, drop: 4 })), x2(192));
  await emit(`${DIR}/fx/confetti-tile-512`, doc(512, 512, Bw.confettiTile()), [{ suffix: '', width: 512 }]);
  meta.fx.notes = { impactStrength: 'pick by the collision impulse the sim reports: small < 35%, medium 35–75%, big > 75% of the max', koText: 'KO! is live text (Lilita One 48, ink outline 5, drop 4) over the ko-burst frames; the burst art has no text' };

  // ======================= UI =======================
  const ic = U.bashIcon();
  await emit(`${DIR}/ui/game-icon-bumper-bash`, doc(ic.S, ic.S, ic.body), [{ suffix: '-512', width: 512 }, { suffix: '-256', width: 256 }]);
  await emit(`${DIR}/ui/cards/card-art-bumper-bash`, doc(U.CARD_ART.w, U.CARD_ART.h, U.cardArt()), x2(U.CARD_ART.w));
  await emit(`${DIR}/ui/cards/game-card-bumper-bash`, doc(354, 242, U.bashCard(2, 2)), x2(354));
  for (const k of CAR_ORDER) await emit(`${DIR}/ui/hud/heart-${k}`, doc(28, 28, U.heart(14, 13, 24, k)), x2(28));
  await emit(`${DIR}/ui/hud/heart-lost`, doc(28, 28, U.heart(14, 13, 24, null)), x2(28));
  await emit(`${DIR}/ui/hud/player-tag-blank-88`, doc(92, 50, panel(2, 2, 88, 40, { r: 20, line: 3 })), x2(92));
  for (const [i, p] of U.PLAYERS.entries()) await emit(`${DIR}/ui/hud/player-tag-${p.colour}-mock`, doc(92, 50, U.playerTag(2, 2, 88, i === 3 ? { ...p, lives: 0, out: true } : p)), x2(92));
  await emit(`${DIR}/ui/hud/timer-pill-blank`, doc(90, 40, U.timerPill(45, 3, '')), x2(90));
  await emit(`${DIR}/ui/hud/timer-pill-mock`, doc(90, 40, U.timerPill(45, 3, '1:30')), x2(90));
  await emit(`${DIR}/ui/hud/overtime-pill`, doc(138, 40, U.timerPill(69, 3, '', { overtime: true })), x2(138));
  const hudBg = `<rect width="390" height="140" fill="${C.grape900}"/>`;
  const hudSets = { '4-players': [U.PLAYERS.map((p, i) => (i === 3 ? { ...p, lives: 0, out: true } : p)), {}], '3-players': [U.PLAYERS.slice(0, 3), { time: '1:30' }], '2-players': [U.PLAYERS.slice(0, 2), { time: '0:41' }], '2-players-overtime': [[{ ...U.PLAYERS[0], lives: 1 }, { ...U.PLAYERS[1], lives: 1 }], { overtime: true }] };
  const hudPng = {};
  for (const [k, [ps, o]] of Object.entries(hudSets)) { const b = hudBg + U.hud(ps, o); await emit(`${DIR}/ui/hud/hud-${k}-mock-390x140`, doc(390, 140, b), x2(390)); hudPng[k] = renderPng(doc(390, 140, b), 780); }
  for (const k of CAR_ORDER) {
    await emit(`${DIR}/ui/banners/banner-out-${k}-mock`, doc(U.BANNER.w, U.BANNER.h, U.outBanner(k)), x2(U.BANNER.w));
    await emit(`${DIR}/ui/banners/banner-blank-${k}`, doc(U.BANNER.w, U.BANNER.h, U.outBanner(k, null)), x2(U.BANNER.w));
  }
  for (const [k, l] of [['3', '3'], ['2', '2'], ['1', '1'], ['go', 'GO!']]) await emit(`${DIR}/ui/countdown/countdown-${k}`, doc(U.COUNT.w, U.COUNT.h, U.countdown(l)), x2(U.COUNT.w));
  meta.ui = {
    gameIcon: `${DIR}/ui/game-icon-bumper-bash-512.png`, cardArt: { file: `${DIR}/ui/cards/card-art-bumper-bash@2x.png`, size1x: [U.CARD_ART.w, U.CARD_ART.h] },
    card: { title: U.BASH_GAME.title, description: U.BASH_GAME.description, players: U.BASH_GAME.players },
    hud: { layout: 'row 1 (y 50–94): one tag per player (88 px wide for 4, 112 for 3, 132 for 2); row 2 (y 99–133): timer pill + "N LEFT" chip with one dot per car still in. Overtime: the timer pill becomes the sunny OVERTIME pill', heart: 'heart-<colour> = life left, heart-lost = life gone (22 px at 1x)', tagBlank: `${DIR}/ui/hud/player-tag-blank-88@2x.png` },
    banners: 'banner-blank-<colour> + live text "<COLOUR> IS OUT!" (Lilita One 34, ink outline, centre at x 190, baseline y 63 in the 380 x 100 box)',
    countdown: 'same style as Ghost Chase (Lilita One 120, ink outline 10, drop 7); GO! in lime-300',
  };

  // ======================= SCREENS =======================
  const screens = [['arcade-home', () => U.arcadeHome()], ['arcade-home-scrolled', () => U.arcadeHome({ scrolled: true })], ['bumper-bash-lobby', U.lobbyScreen], ['bumper-bash-arrange', () => U.arrangeScreen(2)], ['bumper-bash-results', U.resultsScreen]];
  const shot = {};
  for (const [n, fn] of screens) { const b = fn(); await emit(`${DIR}/screens/${n}`, doc(390, 844, b), x2(390)); shot[n] = renderPng(doc(390, 844, b), 780); }
  const c4 = U.fourPhoneConcept(), c2 = U.twoPhoneConcept();
  await emit(`${DIR}/screens/bumper-bash-four-phone-concept`, doc(c4.w, c4.h, c4.body), [{ suffix: '', width: c4.w }, { suffix: '@2x', width: c4.w * 2 }]);
  await emit(`${DIR}/screens/bumper-bash-two-phone-concept`, doc(c2.w, c2.h, c2.body), [{ suffix: '', width: c2.w }, { suffix: '@2x', width: c2.w * 2 }]);
  const c4Png = renderPng(doc(c4.w, c4.h, c4.body), 2400), c2Png = renderPng(doc(c2.w, c2.h, c2.body), 1300);

  // ======================= PREVIEWS: GIFs (all four colours side by side) =======================
  await mkdir(path.join(OUT, DIR, 'previews', 'anims'), { recursive: true });
  const gc = 240, gw = gc * 4;
  const floorBg = `<rect width="${gw}" height="${gc}" fill="${C.lilac300}"/>` + Array.from({ length: 4 }, (_, i) => `<path d="${rrectD(i * gc + 8, 8, gc - 16, gc - 16, 24)}" fill="${C.lilac100}" opacity="0.35"/>`).join('');
  const sk = gc / CELL;
  for (const a of ANIM_ORDER) {
    const noShadow = a === 'fall' || a === 'respawn';
    const frames = ANIMS[a].frames.map((f) => rgba(doc(gw, gc, floorBg + CAR_ORDER.map((k, i) => (noShadow ? '' : Bw.carShadow(i * gc + gc / 2, gc / 2, sk)) + place(Bw.carCell(f, k), CELL, CELL, i * gc, 0, gc)).join('')), gw));
    const seq = ANIMS[a].loop ? frames : [...frames, frames[frames.length - 1], frames[frames.length - 1], frames[frames.length - 1], frames[frames.length - 1]];
    const rel = `${DIR}/previews/anims/car-${a}.gif`;
    await writeFile(path.join(OUT, rel), encodeGif(seq, gw, gc, Math.round(100 / ANIMS[a].fps)));
    written.push({ file: rel, format: 'GIF', w: gw, h: gc });
    meta.car.anims[a].gif = rel;
  }

  // ======================= PREVIEWS: colour options + scale check =======================
  const CO = { w: 1700, h: 700 };
  const opt = (x, col, label, sub, col2) => `<path d="${rrectD(x, 120, 300, 470, 28)}" fill="${C.lilac300}" stroke="${C.ink}" stroke-width="4"/>` +
    Bw.carShadow(x + 150, 260, 2) + place(car({ colour: col, expr: 'happy' }), 200, 200, x + 150 - 156, 260 - 156, 312) +
    `<g transform="translate(${x + 118} 400)">${chip(col)}</g>` +
    [col.light, col.base, col.shadow].map((h, i) => `<path d="${rrectD(x + 30 + i * 84, 484, 72, 40, 12)}" fill="${h}" stroke="${C.ink}" stroke-width="3"/>` + uiText(h, { x: x + 66 + i * 84, y: 546, size: 15, weight: 900, anchor: 'middle', fill: C.ink })).join('') +
    displayText(label, { x: x + 150, y: 630, size: 30, fill: col2 ?? C.cream50 }) + uiText(sub, { x: x + 150, y: 668, size: 17, weight: 900, anchor: 'middle', fill: C.lilac300 });
  const co = `<rect width="${CO.w}" height="${CO.h}" fill="${C.grape900}"/>` + displayText('Car colours · the fourth car needs a decision', { x: 60, y: 80, size: 44, anchor: 'start' }) +
    opt(60, CARS.red, 'RED', 'coral-700 base (team token)') + opt(380, CARS.blue, 'BLUE', 'cyan ramp (team token)') + opt(700, CARS.green, 'GREEN', 'lime ramp (Bloop token)') +
    opt(1020, CARS.orange, 'ORANGE', 'NEW tangerine ramp', C.sunny300) + opt(1340, ALT_YELLOW, 'YELLOW', 'token-only alternative');
  await emitPngOnly(`${DIR}/previews/colour-options`, doc(CO.w, CO.h, co), CO.w);
  const coPng = renderPng(doc(CO.w, CO.h, co), CO.w);

  const SC = { w: 1500, h: 760 }, z = 3, GY = 470;
  const slimeK = (2 * 8 * PXMM) / SLIME_BODY.width;
  const L2 = Bw.worldLayout(2);
  const dens = Bw.arenaWorld(L2.w) + [[230, 330, 'red', 20], [520, 300, 'blue', 160], [300, 620, 'green', -60], [600, 600, 'orange', 210]].map(([x, y, c, r]) => Bw.carShadow(x, y) + Bw.carAt({ colour: c, rot: r }, x, y)).join('') +
    `<rect x="390" y="0" width="45" height="844" fill="${C.ink}" opacity="0.55"/>`;
  const sc = `<rect width="${SC.w}" height="${SC.h}" fill="${C.cream50}"/>` + displayText('Scale check · 3x in-game size', { x: 40, y: 64, size: 36, anchor: 'start', fill: C.grape500, outline: 0, drop: 3 }) +
    `<rect y="${GY}" width="760" height="${SC.h - GY}" fill="${C.lilac300}"/><path d="M0 ${GY}L760 ${GY}" stroke="${C.ink}" stroke-width="4"/>` +
    Bw.carShadow(170, GY - 140, z) + Bw.carAt({ colour: 'red' }, 170, GY - 140, z) +
    `<path d="${circleD(170, GY - 140, 39 * z)}" fill="none" stroke="${C.sunny700}" stroke-width="4" stroke-dasharray="12 9"/>` +
    uiText('collision circle = ring edge · 14 mm', { x: 170, y: GY + 40, size: 20, weight: 900, anchor: 'middle', fill: C.grape700 }) +
    slimeAt('pip', SLIME_FRAMES[0][1], 470, GY, slimeK * z) + uiText('Slime 16 mm', { x: 470, y: GY + 40, size: 20, weight: 900, anchor: 'middle', fill: C.grape700 }) +
    ghostAt(GHOST_ANIMS.run.frames[0], 660, GY, z) + uiText('Ghost 11 mm', { x: 660, y: GY + 40, size: 20, weight: 900, anchor: 'middle', fill: C.grape700 }) +
    uiText('1x in game:', { x: 40, y: GY + 110, size: 20, weight: 900, fill: C.grape700 }) + Bw.carAt({ colour: 'blue' }, 220, GY + 160) + Bw.carAt({ colour: 'green' }, 310, GY + 160) +
    uiText('78 px · 14 mm', { x: 370, y: GY + 168, size: 20, weight: 900, fill: C.grape700 }) +
    `<g transform="translate(800 110)">${clipR(0, 0, L2.w * 0.78, 844 * 0.78, 20, `<g transform="scale(0.78)">${dens}</g>`)}</g>` +
    uiText('4 cars in the 2-phone arena (148 × 150 mm), 1x scaled to 78%', { x: 800, y: 96, size: 18, weight: 900, fill: C.grape700 });
  await emitPngOnly(`${DIR}/previews/scale-check`, doc(SC.w, SC.h, sc), SC.w);
  const scPng = renderPng(doc(SC.w, SC.h, sc), SC.w);

  // ======================= CONTACT SHEET =======================
  const CW = 4000;
  const sec = (t, x, y) => displayText(t, { x, y, size: 56, anchor: 'start', fill: C.cream50 });
  const cap = (t, x, y, a = 'start', col = C.lilac300, size = 24) => uiText(t, { x, y, size, weight: 900, fill: col, anchor: a });
  const card = (x, y, w, h, fill = C.lilac100) => `<path d="${rrectD(x, y, w, h, 28)}" fill="${fill}" stroke="${C.ink}" stroke-width="4"/>`;
  let ct = `<rect width="${CW}" height="__CH__" fill="${C.grape900}"/>` +
    displayText('MOBOP · Bumper Bash · art proposal', { x: 100, y: 130, size: 84, anchor: 'start' }) +
    uiText('PENDING USER APPROVAL — proposal only, not in apps/client/src/assets. The ORANGE car uses a proposed new tangerine ramp.', { x: 100, y: 190, size: 32, weight: 900, fill: C.sunny300 });
  // cars
  ct += sec('The cars (one rig, four colours)', 100, 300) + card(100, 330, 2560, 760, C.lilac300) +
    CAR_ORDER.map((k, i) => place(hero(k), 512, 512, 140 + i * 630, 350, 560) + displayText(CARS[k].name, { x: 420 + i * 630, y: 950, size: 40, fill: CARS[k].light }) +
      cap(`${CARS[k].light} · ${CARS[k].base} · ${CARS[k].shadow}${CARS[k].exception ? ' (new tokens)' : ''}`, 420 + i * 630, 990, 'middle', C.grape700, 20) + `<g transform="translate(${388 + i * 630} 1004)">${chip(k)}</g>` + `<g transform="translate(${470 + i * 630} 1004)">${chip(k, { out: true })}</g>`).join('');
  ct += img(scPng, 2700, 330, 1200, (1200 * SC.h) / SC.w, 24) + img(coPng, 2700, 970, 1200, (1200 * CO.h) / CO.w, 24);
  ct += sec('Driver faces', 100, 1240) + card(100, 1270, 2560, 300) + EXPRESSIONS.map((e, i) => `<g transform="translate(${220 + i * 222} 1400) scale(4.4)">${head(CARS[CAR_ORDER[i % 4]], e)}</g>` + cap(e.toUpperCase(), 220 + i * 222, 1540, 'middle', C.grape500, 20)).join('');
  // animations
  ct += sec('Animations · 156 px cells (28 mm), anchor = car centre, front = +x', 100, 1700) + card(100, 1730, 3800, 10 * 168 + 40, C.lilac300);
  ANIM_ORDER.forEach((a, r) => {
    const y = 1750 + r * 168;
    ct += cap(`${a.toUpperCase()} · ${ANIMS[a].frames.length} f · ${ANIMS[a].fps} fps · ${ANIMS[a].loop ? 'loop' : 'once'}`, 130, y + 90, 'start', C.grape700, 26) +
      ANIMS[a].frames.map((f, i) => `<g transform="translate(${640 + i * 170} ${y})">${Bw.carCell(f, CAR_ORDER[r % 4])}</g>`).join('') +
      `<g transform="translate(2040 ${y})">${CAR_ORDER.map((k, i) => `<g transform="translate(${i * 170} 0)">${Bw.carCell(ANIMS[a].frames[Math.min(1, ANIMS[a].frames.length - 1)], k)}</g>`).join('')}</g>`;
  });
  ct += cap('same frame, all four colours →', 2040, 1745, 'start', C.grape700, 22) + cap('GIFs: previews/anims/car-*.gif', 2760, 1745, 'start', C.grape700, 22) +
    `<g transform="translate(2760 1780)">${place(ANIM_ORDER.map((a, r) => ANIMS[a].frames.map((f, i) => `<g transform="translate(${i * CELL} ${r * CELL})">${Bw.carCell(f, 'green')}</g>`).join('')).join(''), CELL * COLS, CELL * rows, 0, 0, 1100)}</g>` +
    `<path d="${rrectD(2760, 1780, 1100, (1100 * rows) / COLS, 8)}" fill="none" stroke="${C.grape500}" stroke-width="3"/>`;
  // arena
  const ay = 3600;
  ct += sec('Arena · one floor across every phone', 100, ay) +
    img(arenaPng[4], 100, ay + 30, 1695, 844, 24) + cap('4 phones · 1695 × 844 px world · gaps darkened', 100, ay + 910) +
    img(arenaPng[3], 1860, ay + 30, 1260 * 0.75, 844 * 0.75, 20) + cap('3 phones', 1860, ay + 690) +
    img(arenaPng[2], 2860, ay + 30, 825 * 0.75, 844 * 0.75, 20) + cap('2 phones', 2860, ay + 690) +
    img(arenaPng.fall, 3500, ay + 30, 400, 480, 20) + cap('falling over the rim (2x)', 3500, ay + 545) +
    img(arenaPng.ot, 1860, ay + 730, 1695 * 0.6, 844 * 0.6, 20) + cap('overtime: next edge dashed, floor outside darkened, chevrons inward', 1860, ay + 1270);
  const py2 = ay + 1340;
  const pieces = card(100, py2, 3800, 480, C.cream50) +
    `<g transform="translate(140 ${py2 + 40}) scale(2)">${Bw.rimPiece('tl').body}</g>` + cap('corner (tl) 147 px', 140, py2 + 350, 'start', C.grape700) +
    ['top', 'right', 'bottom', 'left'].map((p, i) => { const pc = Bw.rimPiece(p); return `<g transform="translate(${480 + i * 150} ${py2 + 60}) scale(2)">${pc.body}</g>` + cap(p, 480 + i * 150, py2 + 330, 'start', C.grape700, 20); }).join('') +
    `<g transform="translate(1100 ${py2 + 40}) scale(1.6)">${Bw.floorTile()}</g>` + `<g transform="translate(1350 ${py2 + 40}) scale(1.6)">${Bw.floorTile()}</g>` + cap('floor tile ×2 (28 mm)', 1100, py2 + 330, 'start', C.grape700) +
    `<g transform="translate(1620 ${py2 + 40}) scale(1.6)">${Bw.voidTile()}</g>` + cap('void tile', 1620, py2 + 330, 'start', C.grape700) +
    `<g transform="translate(1900 ${py2 + 40}) scale(2)">${Bw.rimLight(true)}</g><g transform="translate(1960 ${py2 + 40}) scale(2)">${Bw.rimLight(false)}</g>` + cap('lights', 1900, py2 + 120, 'start', C.grape700, 20) +
    `<g transform="translate(1900 ${py2 + 150}) scale(2)">${Bw.rimPad()}</g>` + cap('pad', 1900, py2 + 230, 'start', C.grape700, 20) +
    `<g transform="translate(2060 ${py2 + 20})"><rect width="312" height="312" fill="${C.lilac300}"/>${Bw.centreLogo()}</g>` + cap('centre logo (56 mm)', 2060, py2 + 370, 'start', C.grape700) +
    `<g transform="translate(2420 ${py2 + 40})"><rect width="96" height="96" fill="${C.lilac300}"/>${Bw.spawnSpot()}</g>` + cap('spawn spot', 2420, py2 + 170, 'start', C.grape700, 20) +
    `<g transform="translate(2420 ${py2 + 200})"><rect width="96" height="44" fill="${C.lilac300}"/>${Bw.shrinkChevron(true)}<g transform="translate(48 0)">${Bw.shrinkChevron(false)}</g></g>` +
    `<g transform="translate(2420 ${py2 + 260}) scale(2)"><rect width="39" height="12" fill="${C.lilac300}"/>${Bw.shrinkLineTile()}</g>` + cap('overtime chevrons + next-edge tile', 2420, py2 + 330, 'start', C.grape700, 20) +
    uiText('Cross-section from the knockout line: 22 px danger kerb inside · 4 px ink knockout line · 18 px lip · 12 px side · void.', { x: 2700, y: py2 + 80, size: 22, weight: 900, fill: C.grape700 }) +
    uiText('Corners: radius 117 px (21 mm). Straights: 7 mm tiles by world position.', { x: 2700, y: py2 + 116, size: 22, weight: 900, fill: C.grape700 }) +
    uiText('Every arena (2/3/4 phones, overtime) = 4 corners + 4 cropped', { x: 2700, y: py2 + 152, size: 22, weight: 900, fill: C.grape700 }) +
    uiText('straight runs, all placed from the line rect.', { x: 2700, y: py2 + 182, size: 22, weight: 900, fill: C.grape700 });
  ct += pieces;
  // FX
  const fy = py2 + 600;
  ct += sec('FX', 100, fy) + card(100, fy + 30, 3800, 700, C.lilac300);
  let fx = 0;
  const fxRow = (label, n, cell, fn, y, x0 = 140) => cap(label, x0, y - 8, 'start', C.grape700, 22) + `<g transform="translate(${x0} ${y})">${strip(n, cell, (i) => fn(cell / 2, cell / 2, i / (n - 1)))}</g>`;
  ct += fxRow('IMPACT SMALL · 5 f · 20 fps', 5, 72, (x, y, t) => Bw.impactBurst(x, y, 0.08 + t * 0.9, 'small'), fy + 90) +
    fxRow('IMPACT MEDIUM', 5, 104, (x, y, t) => Bw.impactBurst(x, y, 0.08 + t * 0.9, 'medium'), fy + 210) +
    fxRow('IMPACT BIG', 5, 144, (x, y, t) => Bw.impactBurst(x, y, 0.08 + t * 0.9, 'big'), fy + 360) +
    fxRow('DUST PUFF · 15 fps', 5, 96, Bw.dustPuff, fy + 560) +
    fxRow('KO BURST (no text) · 15 fps', 6, 192, (x, y, t) => Bw.koBurst(x, y, t * 0.95), fy + 90, 900) +
    `<g transform="translate(2100 ${fy + 90})">${Bw.koBurst(96, 96, 0.4)}${displayText('KO!', { x: 96, y: 112, size: 48, fill: C.cream50, outline: 5, drop: 4 })}</g>` + cap('+ live text', 2140, fy + 300, 'start', C.grape700, 20) +
    fxRow('FALL POOF · 12 fps', 5, 128, Bw.fallPoof, fy + 340, 900) +
    fxRow('SPAWN SPARKLE · 12 fps', 6, 156, Bw.spawnSparkle, fy + 510, 900) +
    cap('SPAWN BUBBLE · 4 f · 8 fps loop', 2350, fy + 82, 'start', C.grape700, 22) + `<g transform="translate(2350 ${fy + 90})">${strip(4, CELL, (i) => place(car({ colour: 'blue' }) + Bw.bubble(1, i / 4), 200, 200, 0, 0, CELL))}</g>` +
    fxRow('CONFETTI BURST · 12 fps', 6, 192, (x, y, t) => Bw.confettiBurst(x, y, 0.1 + t * 0.9), fy + 290, 2350) +
    cap('SKID MARKS', 2350, fy + 520, 'start', C.grape700, 22) + `<g transform="translate(2350 ${fy + 530}) scale(1.5)">${Bw.skidStraight()}<g transform="translate(90 0)">${Bw.skidCurve()}</g></g>`;
  // UI
  const uy = fy + 820;
  ct += sec('UI', 100, uy) + card(100, uy + 30, 3800, 900, C.grape700) +
    `<g transform="translate(140 ${uy + 70})">${ic.body}</g>` +
    place(U.bashCard(0, 0), 354, 242, 700, uy + 70, 600) +
    place(U.cardArt(), 326, 128, 700, uy + 520, 652) +
    img(hudPng['4-players'], 1400, uy + 70, 780, 280, 16) + img(hudPng['3-players'], 1400, uy + 370, 780, 280, 16) + img(hudPng['2-players'], 2200, uy + 70, 780, 280, 16) + img(hudPng['2-players-overtime'], 2200, uy + 370, 780, 280, 16) +
    CAR_ORDER.map((k, i) => `<g transform="translate(${3020 + (i % 2) * 420} ${uy + 70 + Math.floor(i / 2) * 120})">${U.outBanner(k)}</g>`).join('') +
    ['3', '2', '1', 'GO!'].map((l, i) => place(U.countdown(l), U.COUNT.w, U.COUNT.h, 3020 + i * 210, uy + 330, 200)).join('') +
    CAR_ORDER.map((k, i) => `<g transform="translate(${1400 + i * 70} ${uy + 700}) scale(2)">${U.heart(14, 13, 24, k)}</g>`).join('') + `<g transform="translate(1680 ${uy + 700}) scale(2)">${U.heart(14, 13, 24, null)}</g>` +
    cap('lives: full in car colour · lost', 1400, uy + 800, 'start', C.lilac300, 22) +
    CAR_ORDER.map((k, i) => `<g transform="translate(${1820 + i * 140} ${uy + 690})">${chip(k, { d: 120, cx: 64, cy: 62 })}</g>`).join('') +
    cap('player chips (HUD / lobby / results)', 1820, uy + 860, 'start', C.lilac300, 22) +
    `<g transform="translate(2420 ${uy + 690})">${chip('orange', { d: 120, cx: 64, cy: 62, out: true })}</g>` + cap('out', 2470, uy + 860, 'middle', C.lilac300, 22);
  // screens
  const sy = uy + 1050;
  ct += sec('Screens (390 × 844)', 100, sy) +
    screens.map(([n], i) => img(shot[n], 100 + i * 520, sy + 40, 480, 1039, 40) + cap(n, 340 + i * 520, sy + 1120, 'middle')).join('');
  const gy2 = sy + 1220;
  ct += sec('Gameplay concepts', 100, gy2) + img(c4Png, 100, gy2 + 30, 2560, (2560 * c4.h) / c4.w, 24) + img(c2Png, 2700, gy2 + 30, 1200, (1200 * c2.h) / c2.w, 24);
  const CH = Math.ceil(gy2 + 60 + (2560 * c4.h) / c4.w + 60);
  ct = ct.replace('__CH__', String(CH));
  await emitPngOnly(`${DIR}/previews/contact-sheet`, doc(CW, CH, ct), CW);

  // ======================= README =======================
  const mine = written.filter((f) => f.file.startsWith(`${DIR}/`));
  const an = ANIM_ORDER.map((a) => `| ${a} | ${ANIMS[a].frames.length} | ${ANIMS[a].fps} | ${ANIMS[a].loop ? 'loop' : 'once'} | ${ATLAS_FRAMES[a][0]}–${ATLAS_FRAMES[a][ATLAS_FRAMES[a].length - 1]} | ${Bw.ANIM_NOTES[a]} |`).join('\n');
  const fxr = Object.entries(meta.fx).filter(([, v]) => v.frames).map(([k, v]) => `| ${k} | ${v.frames} | ${v.fps} | ${v.loop ? 'loop' : 'once'} | ${v.cell1x} px |`).join('\n');
  const md = `# Bumper Bash · art proposal\n\n> **PENDING USER APPROVAL.** Status \`bumper-bash-pending-review\` in \`design-preview/manifest.json\` (block \`bumperBash\`).\n> Nothing here is in \`apps/client/src/assets/\`. After explicit approval in chat: \`npm run promote:bumper-bash -- --user-approved\` (in \`tools/asset-forge\`).\n> Generated by \`tools/asset-forge/src/bash.mjs\` (+ \`car.mjs\`, \`bash-world.mjs\`, \`bash-ui.mjs\`, \`gif.mjs\`). Do not edit the files by hand.\n\n` +
    `## Decisions for the user\n\n1. **Orange car = palette exception.** The palette has no orange. Proposed new tokens: **tangerine-300 \`${TANGERINE.t300}\`, tangerine-500 \`${TANGERINE.t500}\`, tangerine-700 \`${TANGERINE.t700}\`**. Token-only alternative: a **YELLOW** car from sunny-300/500/700 (see \`previews/colour-options.png\`); it reads yellow, not orange, and sunny is also the reward colour.\n` +
    `2. **Team and Bloop tokens on cars.** RED uses coral-500/coral-700 and the existing coral deep tone \`#A8302E\`, BLUE uses the cyan ramp, GREEN the lime ramp. Coral and cyan are Slime Volley team colours and lime is Bloop/Go. Bumper Bash has no teams, and each colour stands for one player, so the proposal reuses them inside Bumper Bash only. The red car is built on coral-700 (darker than Team Coral's coral-500) so it reads red, not salmon, next to the orange car.\n` +
    `3. **Bumper pads** sit on the rim lip, outside the knockout line, and are decorative. If they suggest a bounce that the game never does, drop them.\n\n` +
    `## Scale (one scale for the whole set)\n\n- 1x = ${meta.pxPerMm1x} px per mm (390 CSS px = 70 mm phone). @2x = twice that.\n- **Car: collision diameter 14 mm = 78 px at 1x (156 px @2x), radius 7 mm.** The collision circle is the outer edge of the ink outline of the cream rubber bumper ring. The body, wheels and driver all sit inside it. Only FX and the high-speed scarf tail go past it.\n- 14 mm confirmed: four cars in the 2-phone arena (line rect ${meta.arena.fits['2'].split(': line rect ')[1]}) leave about ${r2((Bw.worldLayout(2).w - IX) / PXMM / Bw.CAR_MM)} car diameters across and ${r2((844 - IY) / PXMM / Bw.CAR_MM)} down (\`previews/scale-check.png\`). The driver's face still reads at 78 px. A smaller car would shrink the face further (it is already the smallest detail); a 16 mm car would leave only about 8 car diameters across the 2-phone arena. Neither alternative was rendered; this is a judgement to confirm in the phone test.\n- Car outline ${meta.car.outlinePx1x} px at 1x (2.7% of the 14 mm car). UI outlines 3 px.\n- Car cell: 156 × 156 px at 1x (28 mm), anchor = car centre (78, 78); @2x 312 × 312, anchor (156, 156). Front points +x (right); the game rotates the sprite. No floor shadow is baked in (\`cars/car-shadow\`, not rotated).\n\n` +
    `## Car colours\n\n| Car | light | base | shadow | hood decoration | tokens |\n|---|---|---|---|---|---|\n` + CAR_ORDER.map((k) => `| ${CARS[k].name} | \`${CARS[k].light}\` | \`${CARS[k].base}\` | \`${CARS[k].shadow}\` | ${CARS[k].deco} | ${CARS[k].tokens} |`).join('\n') +
    `\n\nShared by every car: cream-50/100/300 bumper ring, grape-700 deck, ink wheels, grape-900 steering wheel, cream-100 face, lilac-100 goggles, coral-300 blush. The four cars have identical size and silhouette; the hood decoration (stripes, star, bolt, dots) tells them apart without colour.\n\n` +
    `## Animations (atlas \`cars/car-<colour>-atlas-${COLS}x${rows}\`, ${COLS} columns, one animation per row)\n\n| Anim | Frames | fps | Play | Atlas frames | Notes |\n|---|---|---|---|---|---|\n${an}\n\nGIF previews (all four colours side by side): \`previews/anims/car-*.gif\`. Driver expressions: ${EXPRESSIONS.join(', ')} (\`cars/driver-expressions-*\`).\n\n` +
    `## Arena\n\n- Layers, back to front: void tile (whole screen) → floor tile clipped to the line rect (rounded, r 117 px) → centre logo → rim pieces → lights and pads → skid decals → cars → FX → HUD.\n- **Floor tile** 156 px = 28 mm, four 14 mm panels. Tile it by world position, so it is seamless at every phone edge.\n- **Rim**, measured from the knockout line: 22 px (3.9 mm) sunny/grape danger kerb inside, a 4 px ink knockout line, then an 18 px lip and a 12 px side outside (5.4 mm), then the void. Piece thickness 52 px.\n- **Pieces:** 4 corners (147 × 147 px; the tl art rotated for tr/br/bl) and 4 straights (39 px = 7 mm long, tiled by world position, the last tile cropped at the corner). The same 8 pieces build every arena:\n  - 2 phones: ${meta.arena.fits['2']}\n  - 3 phones: ${meta.arena.fits['3']}\n  - 4 phones: ${meta.arena.fits['4']}\n  - overtime: the line rect shrinks; move the pieces to the new rect.\n- Suggested line-rect insets from the outer screen edges of the row: 9 mm left/right/bottom (50 px), 25 mm top (139 px). The top inset keeps the 130 px HUD off the floor; the others leave a 20 px strip of void visible beyond the rim, so a falling car reads.\n- **Lights** sit on the lip about every 14 mm and alternate at 4 fps. **Pads** are decorative and sit outside the line.\n- **Overtime:** \`shrink-line-tile\` dashes along the next line, the floor between the lines darkens, and \`shrink-chevron\` arrows point inward.\n\n` +
    `## FX\n\n| FX | Frames | fps | Play | Cell (1x) |\n|---|---|---|---|---|\n${fxr}\n| spawn-bubble | 4 | 8 | loop | 156 px |\n\nPick the impact size from the collision impulse: small below 35% of the max, medium 35–75%, big above 75%. Skid decals have ink at 18% baked in. **KO!** is live text over the burst art, which itself has no text.\n\n` +
    `## UI\n\n- Game icon 512 (same tile, radius and 10 px ink frame as the Slime Volley and Ghost Chase icons). Card art 326 × 128 (same format as Ghost Chase). Full card: BUMPER BASH, "${U.BASH_GAME.description}", PLAY, ${U.BASH_GAME.players}.\n- HUD: ${meta.ui.hud.layout}.\n- Elimination banner: blank ribbon per colour, plus live text. Countdown 3/2/1/GO! in the established style.\n- Screens: arcade home (the Bumper Bash card is third, before Coming Soon), lobby, arrange, results, plus the 4-phone and 2-phone gameplay concepts.\n\n` +
    `## Files\n\n| File | Format | Size |\n|---|---|---|\n` + mine.map((f) => `| \`${f.file.slice(DIR.length + 1)}\` | ${f.format} | ${f.w ? `${f.w}×${f.h}` : 'vector'} |`).join('\n') + '\n';
  await writeFile(path.join(OUT, DIR, 'README.md'), md);
  written.push({ file: `${DIR}/README.md`, format: 'Markdown' });
  return meta;
}
