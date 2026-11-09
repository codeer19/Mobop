// Ghost Chase art proposal. Called from forge.mjs after forgeV2(). Writes ONLY to design-preview/ghost-chase/.
// Status: ghost-chase-pending-review. Nothing here may be imported by app code until the user approves it.
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { C, RAMP } from './tokens.mjs';
import { svgDoc, place, emit, emitPngOnly, renderPng, written, OUT, FONTS_DIR, rrectD, circleD, ellipseD, r2, uid } from './lib.mjs';
import { displayText, uiText } from './text.mjs';
import { encodeGif } from './gif.mjs';
import { ghost, G, GHOST_SIL } from './ghost.mjs';
import { slimeAt, SLIME_FRAMES, SLIME_BODY } from './v2.mjs';
import { slime, FRIENDS } from './bloop.mjs';
import { PHONE } from './gameart.mjs';
import * as Wd from './chase-world.mjs';
import * as U from './chase-ui.mjs';

const DIR = 'ghost-chase';
const doc = (w, h, body, bg) => svgDoc(w, h, body, bg ? { bg } : {});
const x2 = (w) => [{ suffix: '', width: w }, { suffix: '@2x', width: w * 2 }];
const img = (png, x, y, w, h, r = 0) => { const id = uid('gim'); return `<clipPath id="${id}"><rect x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" rx="${r2(r)}"/></clipPath><image clip-path="url(#${id})" x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" href="data:image/png;base64,${png.toString('base64')}"/>`; };
const FONT_FILES = ['LilitaOne-Regular.ttf', 'Nunito-700.ttf', 'Nunito-800.ttf', 'Nunito-900.ttf'].map((f) => path.join(FONTS_DIR, f));
const rgba = (svg, width) => {
  const r = new Resvg(svg, { fitTo: { mode: 'width', value: width }, font: { fontFiles: FONT_FILES, loadSystemFonts: false, defaultFontFamily: 'Nunito' }, shapeRendering: 2 }).render();
  return { px: r.pixels, w: r.width, h: r.height };
};
const mm = (v) => r2(v);
const px = (v) => r2(v * Wd.PXMM);

export async function forgeChase() {
  const { CELL, ANCHOR, COLS, ANIMS, ANIM_ORDER, ATLAS_FRAMES, ghostCell, ghostAt, PXMM } = Wd;
  const meta = { status: 'ghost-chase-pending-review', pxPerMm1x: r2(PXMM * 1000) / 1000, note: '1x = CSS px on a 390 px wide (70 mm) phone; @2x files are exactly twice that.' };

  // ======================= GHOST =======================
  const main = `<path d="${ellipseD(256, 470, 120, 16)}" fill="${C.ink}" opacity="0.18"/>` + ghostAt({ expr: 'mischief', arms: 'cheer', lean: 0.04, phase: 0.8, wave: 2.4, tail: 1 }, 256, 450, 6.6);
  await emit(`${DIR}/characters/ghost-main-512`, doc(512, 512, main), x2(512));
  const EXPRS = ['grin', 'mischief', 'neutral', 'happy', 'joy', 'whee', 'oops', 'squint', 'cheeky', 'shock', 'dazed', 'ko'];
  const exprSheet = EXPRS.map((e, i) => `<g transform="translate(${i * CELL} 0)">${ghostAt({ expr: e }, ANCHOR.x, ANCHOR.y)}</g>`).join('');
  await emit(`${DIR}/characters/ghost-expressions-${EXPRS.length}x128`, doc(CELL * EXPRS.length, CELL, exprSheet), x2(CELL * EXPRS.length));
  // atlas: one animation per row, 8 columns, row-major frame index
  const rows = ANIM_ORDER.length;
  const atlas = (k) => ANIM_ORDER.map((a, r) => ANIMS[a].frames.map((f, i) => `<g transform="translate(${i * CELL * k} ${r * CELL * k})">${ghostCell(f, k)}</g>`).join('')).join('');
  await emit(`${DIR}/characters/ghost-atlas-8x${rows}`, doc(CELL * COLS, CELL * rows, atlas(1)), x2(CELL * COLS));
  for (const a of ANIM_ORDER) {
    const fr = ANIMS[a].frames;
    await emit(`${DIR}/characters/strips/ghost-${a}-${fr.length}x128`, doc(CELL * fr.length, CELL, fr.map((f, i) => `<g transform="translate(${i * CELL} 0)">${ghostCell(f)}</g>`).join('')), x2(CELL * fr.length));
  }
  await emit(`${DIR}/characters/ghost-floor-shadow`, doc(48, 12, `<path d="${ellipseD(24, 6, 22, 5)}" fill="${C.ink}" opacity="0.18"/>`), x2(48));
  const restW = 102.4 * Wd.UNIT_MM; // rest silhouette width incl. tail and outline
  meta.ghost = {
    nameSuggestion: 'Wisp',
    inGameHeightMm: Wd.GHOST_H_MM, inGameHeightPx1x: r2(Wd.GHOST_H_MM * PXMM), inGameHeightPx2x: r2(Wd.GHOST_H_MM * PXMM * 2),
    inGameWidthMm: mm(restW), slideHeightMm: Wd.SLIDE_H_MM,
    cell: { width: CELL, height: CELL, scale: 1, anchorX: ANCHOR.x, anchorY: ANCHOR.y, note: 'anchor = ground point under the body (feet centre); @2x: cell 256, anchor (128, 240)' },
    atlas: { file: `${DIR}/characters/ghost-atlas-8x${rows}@2x.png`, columns: COLS, rows, frames: ATLAS_FRAMES },
    anims: Object.fromEntries(ANIM_ORDER.map((a) => [a, { frames: ANIMS[a].frames.length, fps: ANIMS[a].fps, loop: ANIMS[a].loop, atlasFrames: ATLAS_FRAMES[a], strip: `${DIR}/characters/strips/ghost-${a}-${ANIMS[a].frames.length}x128.png` }])),
    hitboxMm: {
      run: { x0: -3.0, x1: 4.8, y0: 0.4, y1: 11.7, note: 'x relative to the anchor (+ = running direction), y above the ground; run bob lifts the art up to 0.7 mm' },
      slide: { x0: -4.6, x1: 7.5, y0: 0, y1: Wd.SLIDE_H_MM },
      tailExcluded: 'the tail tip reaches -5.9 mm behind the anchor; leave it out of the hitbox',
    },
    noFloorShadowBaked: true,
  };

  // ======================= OBSTACLES =======================
  meta.obstacles = {};
  for (const [name, def] of Object.entries(Wd.OBSTACLES)) {
    const o = def.fn(), b = Wd.spriteBox(o.bbox);
    const body = (k) => Wd.obstacleAt(o, b.ax * k, b.ay * k, k);
    await emit(`${DIR}/obstacles/${name}`, doc(b.w, b.h, body(1)), x2(b.w));
    meta.obstacles[name] = { label: def.label, kind: o.kind, file: `${DIR}/obstacles/${name}@2x.png`, size1x: [b.w, b.h], anchor1x: [b.ax, b.ay],
      heightMm: o.heightMm, bottomMm: o.kind === 'overhead' ? Wd.OVERHEAD_BOTTOM_MM : 0, hitboxMm: o.hit, hangLinesXmm: o.hang ?? [], hangLine: o.hangLine ?? null };
  }
  { // bat flap
    const o0 = Wd.bat(0), b = Wd.spriteBox(o0.bbox);
    const strip = [0, 1, 2].map((f) => Wd.obstacleAt(Wd.bat(f), b.ax + f * b.w, b.ay)).join('');
    await emit(`${DIR}/obstacles/bat-flap-3x${b.w}`, doc(b.w * 3, b.h, strip), x2(b.w * 3));
    meta.obstacles.bat.flap = { file: `${DIR}/obstacles/bat-flap-3x${b.w}@2x.png`, frames: 3, fps: 10, loop: 'ping-pong 0-1-2-1', frameWidth1x: b.w };
  }
  // seamless hang-line tiles (7 mm tall) to continue ropes/vines up to the top of the screen
  const T = Wd.HANG_TILE_MM, tw = Math.ceil(2.2 * PXMM) * 2 / 2, th = Math.round(T * PXMM * 2) / 2;
  const tile = (fn) => `<g transform="translate(${tw / 2} 0) scale(${PXMM})">${fn}</g>`;
  await emit(`${DIR}/obstacles/hang-rope-tile`, doc(tw, th, tile(Wd.rope(0, -T, T * 2))), x2(tw));
  await emit(`${DIR}/obstacles/hang-thread-tile`, doc(tw, th, tile(Wd.rope(0, -T, T * 2, Wd.THREAD_W))), x2(tw));
  await emit(`${DIR}/obstacles/hang-vine-tile`, doc(tw, th, tile(Wd.vine(0, -T, T * 2))), x2(tw));
  meta.hangTiles = { heightMm: T, height1x: th, width1x: tw, note: 'tile vertically above the obstacle sprite top, centred on hangLinesXmm' };

  // ======================= ENVIRONMENT =======================
  await emit(`${DIR}/environment/sky-390x844`, doc(390, 844, Wd.sky()), x2(390));
  await emit(`${DIR}/environment/moon`, doc(120, 120, Wd.moon(60, 60, 34)), x2(120));
  await emit(`${DIR}/environment/parallax-far-${Wd.FAR.w}x${Wd.FAR.h}`, doc(Wd.FAR.w, Wd.FAR.h, Wd.farLayer()), x2(Wd.FAR.w));
  await emit(`${DIR}/environment/parallax-near-${Wd.NEAR.w}x${Wd.NEAR.h}`, doc(Wd.NEAR.w, Wd.NEAR.h, Wd.nearLayer()), x2(Wd.NEAR.w));
  await emit(`${DIR}/environment/ground-tile-${Wd.GROUND.w}x${Wd.GROUND.h}`, doc(Wd.GROUND.w, Wd.GROUND.h, Wd.groundTile()), x2(Wd.GROUND.w));
  await emit(`${DIR}/environment/props/fence`, doc(120, 62, Wd.fence()), x2(120));
  await emit(`${DIR}/environment/props/grass-tuft`, doc(34, 26, Wd.grassTuft()), x2(34));
  await emit(`${DIR}/environment/props/candles`, doc(48, 48, Wd.candles()), x2(48));
  await emit(`${DIR}/environment/markers/edge-exit-right`, doc(64, 160, Wd.edgeMarker('right')), x2(64));
  await emit(`${DIR}/environment/markers/edge-enter-left`, doc(64, 160, Wd.edgeMarker('left')), x2(64));
  await emit(`${DIR}/environment/markers/loop-exit-last-phone`, doc(120, 210, Wd.loopMarker('1')), x2(120));
  await emit(`${DIR}/environment/markers/loop-entry-first-phone`, doc(120, 210, Wd.loopEntry()), x2(120));
  meta.environment = {
    floorMm: Wd.FLOOR_MM, floorPx1x: Wd.PH.floorH, groundTile: { widthMm: 70, heightMm: r2(Wd.GROUND.h / PXMM), seamless: 'horizontal, at any multiple of 390 px (1x)' },
    parallax: { far: { tileWidth1x: Wd.FAR.w, bottomAt: 'ground line + 8 px', suggestedFactor: 0.35 }, near: { tileWidth1x: Wd.NEAR.w, bottomAt: 'ground line + 6 px', suggestedFactor: 0.7 }, sky: 'static per phone' },
    markers: { edgeExit: 'right edge of phones 1..n-1, bottom = ground line (y 150 in the 64x160 box)', edgeEnter: 'left edge of phones 2..n (50% opacity)', loopExit: 'right edge of the last phone, ground at y 200', loopEntry: 'left edge of phone 1, ground at y 200' },
    props: 'background layer (outlined in their own darker tone, never ink) so they never read as obstacles',
  };

  // ======================= UI =======================
  const ic = U.chaseIcon();
  await emit(`${DIR}/ui/game-icon-ghost-chase`, doc(ic.S, ic.S, ic.body), [{ suffix: '-512', width: 512 }, { suffix: '-256', width: 256 }]);
  for (const k of ['ghost-chase', 'slime-volley']) await emit(`${DIR}/ui/cards/card-art-${k}`, doc(U.CARD_ART.w, U.CARD_ART.h, U.cardArt(k)), x2(U.CARD_ART.w));
  for (const g of U.GAMES) await emit(`${DIR}/ui/cards/game-card-${g.id}`, doc(U.CARD.w + 4, U.CARD.h + 10, U.gameCard(2, 2, g)), x2(U.CARD.w + 4));
  await emit(`${DIR}/ui/hud/distance-pill`, doc(U.PILL.w + 4, U.PILL.h + 10, U.distancePill(2, 2, null)), x2(U.PILL.w + 4));
  await emit(`${DIR}/ui/hud/distance-pill-mock`, doc(U.PILL.w + 4, U.PILL.h + 10, U.distancePill(2, 2, '0123')), x2(U.PILL.w + 4));
  await emit(`${DIR}/ui/hud/active-lantern-badge`, doc(96, 112, U.lanternBadge()), x2(96));
  await emit(`${DIR}/ui/hud/active-phone-glow-390x844`, doc(390, 844, U.activeGlow()), x2(390));
  await emit(`${DIR}/ui/hud/next-up-pill`, doc(U.NEXT.w + 4, U.NEXT.h + 10, U.nextUpPill(2, 2)), x2(U.NEXT.w + 4));
  await emit(`${DIR}/ui/hud/next-up-edge-390x844`, doc(390, 844, U.nextEdge()), x2(390));
  for (const [k, l] of [['3', '3'], ['2', '2'], ['1', '1'], ['go', 'GO!']]) await emit(`${DIR}/ui/countdown/countdown-${k}`, doc(U.COUNT.w, U.COUNT.h, U.countdown(l)), x2(U.COUNT.w));
  await emit(`${DIR}/ui/game-over-illustration`, doc(300, 240, U.gameOverArt()), x2(300));

  // ======================= SCREENS =======================
  const screens = [['arcade-home', () => U.arcadeHome()], ['arcade-home-scrolled', () => U.arcadeHome({ scrolled: true })], ['ghost-chase-arrange', () => U.arrangeScreen(2)], ['ghost-chase-game-over', U.gameOverScreen]];
  const shot = {};
  for (const [n, fn] of screens) { const b = fn(); await emit(`${DIR}/screens/${n}`, doc(390, 844, b), x2(390)); shot[n] = renderPng(doc(390, 844, b), 780); }
  const board = U.fourPhoneConcept();
  await emit(`${DIR}/screens/ghost-chase-four-phone-concept`, doc(board.w, board.h, board.body), [{ suffix: '', width: board.w }, { suffix: '@2x', width: board.w * 2 }]);
  const boardPng = renderPng(doc(board.w, board.h, board.body), 2000);

  // ======================= PREVIEWS: GIFs =======================
  await mkdir(path.join(OUT, DIR, 'previews', 'anims'), { recursive: true });
  const gifCell = 256, bgAnim = (k) => `<rect width="${gifCell}" height="${gifCell}" fill="${C.lilac300}"/><rect y="${ANCHOR.y * 2}" width="${gifCell}" height="${gifCell - ANCHOR.y * 2}" fill="${C.grape700}"/><path d="M0 ${ANCHOR.y * 2}L${gifCell} ${ANCHOR.y * 2}" stroke="${C.ink}" stroke-width="3"/>`;
  for (const a of ANIM_ORDER) {
    const frames = ANIMS[a].frames.map((f) => rgba(doc(gifCell, gifCell, bgAnim() + `<path d="${ellipseD(ANCHOR.x * 2, ANCHOR.y * 2 + 2, 30, 6)}" fill="${C.ink}" opacity="${f.hidden ? 0 : 0.18}"/>` + ghostCell(f, 2)), gifCell).px);
    const seq = ANIMS[a].loop ? frames : [...frames, frames[frames.length - 1], frames[frames.length - 1], frames[frames.length - 1]];
    const gif = encodeGif(seq, gifCell, gifCell, Math.round(100 / ANIMS[a].fps));
    const rel = `${DIR}/previews/anims/ghost-${a}.gif`;
    await writeFile(path.join(OUT, rel), gif);
    written.push({ file: rel, format: 'GIF', w: gifCell, h: gifCell });
  }
  { const b = Wd.spriteBox(Wd.bat(0).bbox), k = 2, Wg = b.w * k + 40, Hg = b.h * k + 40;
    const fr = [0, 1, 2, 1].map((f) => rgba(doc(Wg, Hg, `<rect width="${Wg}" height="${Hg}" fill="${C.lilac300}"/>` + Wd.obstacleAt(Wd.bat(f), Wg / 2, 20 + b.ay * k, k)), Wg).px);
    const rel = `${DIR}/previews/anims/bat-flap.gif`;
    await writeFile(path.join(OUT, rel), encodeGif(fr, Wg, Hg, 10));
    written.push({ file: rel, format: 'GIF', w: Wg, h: Hg }); }

  // ======================= PREVIEWS: clearance guide =======================
  const Z = 9; // px per mm in the guide
  const Zg = 12, gw = 2900, gh = 700, gy0 = 590;
  const hl = (mmv, label, col, below = false, lx = 40) => `<path d="M30 ${gy0 - mmv * Zg}L${gw - 30} ${gy0 - mmv * Zg}" stroke="${col}" stroke-width="3" stroke-dasharray="12 8"/>` + uiText(label, { x: lx, y: gy0 - mmv * Zg + (below ? 22 : -7), size: 19, weight: 900, fill: col });
  const zk = Zg / PXMM;
  let objs = ghostAt(ANIMS.run.frames[0], 520, gy0, zk) + ghostAt(ANIMS.slide.frames[1], 680, gy0, zk) +
    uiText('RUN', { x: 520, y: gy0 + 40, size: 19, weight: 900, fill: C.cream50, anchor: 'middle' }) + uiText('SLIDE', { x: 680, y: gy0 + 40, size: 19, weight: 900, fill: C.cream50, anchor: 'middle' });
  ['tombstone', 'crate', 'pumpkin', 'haunted-tree', 'mushroom'].forEach((n, i) => { objs += Wd.obstacleAt(Wd.OBSTACLES[n].fn(), 820 + i * 130, gy0, zk) + uiText(`${Wd.OBSTACLES[n].fn().heightMm}`, { x: 820 + i * 130, y: gy0 + 40, size: 19, weight: 900, fill: C.sunny300, anchor: 'middle' }); });
  let gx = 1450;
  ['hanging-branch', 'bat', 'spider-web', 'beam', 'lantern-garland'].forEach((n) => { const o = Wd.OBSTACLES[n].fn(), wpx = (o.bbox[2] - o.bbox[0]) * Zg; gx += wpx / 2 + 16; objs += Wd.obstacleAt(o, gx, gy0 - Wd.OVERHEAD_BOTTOM_MM * Zg, zk); gx += wpx / 2 + 16; });
  let guide = `<rect width="${gw}" height="${gh}" fill="${C.cream50}"/><rect y="${gy0}" width="${gw}" height="${gh - gy0}" fill="${C.grape700}"/><path d="M0 ${gy0}L${gw} ${gy0}" stroke="${C.ink}" stroke-width="4"/>` +
    displayText('Clearances · mm above the ground line · art to scale (12 px per mm)', { x: 40, y: 60, size: 36, anchor: 'start', fill: C.grape500, outline: 0, drop: 3 }) +
    hl(16, 'jump apex (ghost bottom) 16 mm', C.lime900) + hl(12, 'tallest ground obstacle 12 mm', RAMP.sunny.deep) + hl(Wd.GHOST_H_MM, 'run height 11 mm', C.grape500, false, 300) +
    hl(Wd.OVERHEAD_BOTTOM_MM, 'overhead bottom edge 8 mm', C.grape700) + hl(Wd.SLIDE_H_MM, 'slide height 6.05 mm', C.sunny700, true) +
    clipR(0, 90, gw, gh - 90, 0, objs);
  await emitPngOnly(`${DIR}/previews/clearance-guide`, doc(gw, gh, guide), gw);
  const guidePng = renderPng(doc(gw, gh, guide), gw);

  // ======================= CONTACT SHEET =======================
  const CW = 4000, CH = 6150;
  const sec = (t, x, y) => displayText(t, { x, y, size: 56, anchor: 'start', fill: C.cream50 });
  const cap = (t, x, y, a = 'start', col = C.lilac300) => uiText(t, { x, y, size: 26, weight: 900, fill: col, anchor: a });
  const card = (x, y, w, h, fill = C.lilac100) => `<path d="${rrectD(x, y, w, h, 28)}" fill="${fill}" stroke="${C.ink}" stroke-width="4"/>`;
  let ct = `<rect width="${CW}" height="${CH}" fill="${C.grape900}"/>` +
    displayText('MOBOP · Ghost Chase · art proposal', { x: 100, y: 130, size: 84, anchor: 'start' }) +
    uiText('PENDING USER APPROVAL — proposal only, not in apps/client/src/assets.', { x: 100, y: 190, size: 32, weight: 900, fill: C.sunny300 });
  // ghost design: big + in-game scale next to a Slime Volley slime
  ct += sec('The ghost (name suggestion: Wisp)', 100, 300) + card(100, 330, 1180, 1000, C.lilac100) + place(main, 512, 512, 140, 360, 940);
  const scale = 3; // 3 x in-game 1x size
  const slimeK = (2 * 8 * PXMM) / SLIME_BODY.width; // PLAYER_RADIUS_MM 8 -> 16 mm wide body
  const GY = 1130;
  ct += card(1320, 330, 900, 1000, C.cream50) + uiText('IN-GAME SCALE (shown 3x)', { x: 1360, y: 390, size: 24, weight: 900, fill: C.grape500, ls: 2 }) +
    `<rect x="1322" y="${GY}" width="896" height="196" fill="${C.grape700}"/><path d="M1322 ${GY}L2218 ${GY}" stroke="${C.ink}" stroke-width="5"/>` +
    ghostAt(ANIMS.run.frames[0], 1600, GY, scale) + slimeAt('pip', SLIME_FRAMES[0][1], 1980, GY, slimeK * scale) +
    uiText('Ghost 11 mm · 61 px at 1x', { x: 1600, y: GY + 40, size: 22, weight: 900, fill: C.cream50, anchor: 'middle' }) + uiText('Slime 16 mm wide', { x: 1980, y: GY + 40, size: 22, weight: 900, fill: C.cream50, anchor: 'middle' }) +
    `<path d="M1470 ${GY - 11 * PXMM * scale}L1470 ${GY}M1456 ${GY - 11 * PXMM * scale}L1484 ${GY - 11 * PXMM * scale}" stroke="${C.grape500}" stroke-width="4"/>` +
    uiText('11 mm', { x: 1456, y: GY - 5.5 * PXMM * scale, size: 22, weight: 900, fill: C.grape500, anchor: 'end' }) +
    uiText('1x:', { x: 1360, y: GY + 130, size: 22, weight: 900, fill: C.cream50 }) +
    ghostAt(ANIMS.run.frames[0], 1450, GY + 150, 1) + ghostAt(ANIMS.run.frames[0], 1540, GY + 150, 48 / 61.3) + ghostAt(ANIMS.run.frames[0], 1610, GY + 150, 32 / 61.3) +
    uiText('61 · 48 · 32 px', { x: 1660, y: GY + 130, size: 22, weight: 900, fill: C.lilac300 }) +
    uiText('• cream-50/100/300 cel tones, ink outline 3% of height', { x: 1360, y: 450, size: 22, weight: 800 }) +
    uiText('• one smooth wavy tail, no scallops, no droplet', { x: 1360, y: 486, size: 22, weight: 800 }) +
    uiText('• eyes high on the head, tiny fang, coral blush', { x: 1360, y: 522, size: 22, weight: 800 }) +
    uiText('• light from the top-left, faces right', { x: 1360, y: 558, size: 22, weight: 800 }) +
    uiText('Bloop vs. the ghost: different silhouette, colour, face', { x: 1360, y: 610, size: 22, weight: 900, fill: C.grape500 }) +
    place(slime({ ...FRIENDS.bloop, expr: 'happy' }), 200, 200, 1370, 630, 200) + ghostAt({ expr: 'mischief' }, 1700, 820, 2.8);
  // expressions
  ct += sec('Expressions', 2280, 300) + card(2280, 330, 1620, 1000) +
    EXPRS.map((e, i) => ghostAt({ expr: e }, 2440 + (i % 4) * 390, 600 + Math.floor(i / 4) * 300, 3.4) + uiText(e.toUpperCase(), { x: 2440 + (i % 4) * 390, y: 640 + Math.floor(i / 4) * 300, size: 22, weight: 900, fill: C.grape500, anchor: 'middle', ls: 1.5 })).join('');
  // animation sheet rows
  ct += sec('Animations (128 px cells, anchor = feet centre)', 100, 1440) + card(100, 1470, 3800, 1060, C.lilac300);
  ANIM_ORDER.forEach((a, r) => {
    const y = 1490 + r * 128;
    ct += uiText(`${a.toUpperCase()} · ${ANIMS[a].frames.length} f · ${ANIMS[a].fps} fps`, { x: 130, y: y + 76, size: 26, weight: 900, fill: C.grape700 }) +
      `<path d="M600 ${y + 120}L${600 + 8 * 160} ${y + 120}" stroke="${C.grape500}" stroke-width="2" stroke-dasharray="8 6"/>` +
      ANIMS[a].frames.map((f, i) => `<g transform="translate(${600 + i * 160} ${y})">${ghostCell(f)}</g>`).join('');
  });
  ct += `<g transform="translate(2000 1490)">${place(atlas(1), CELL * COLS, CELL * rows, 0, 0, 1020)}</g>` + `<path d="${rrectD(2000, 1490, 1020, 1020, 8)}" fill="none" stroke="${C.grape500}" stroke-width="3"/>` +
    uiText('ATLAS 8 × 8 (1024 / @2x 2048)', { x: 3060, y: 1540, size: 24, weight: 900, fill: C.grape700 }) +
    uiText('Previews: previews/anims/*.gif', { x: 3060, y: 1580, size: 22, weight: 800, fill: C.grape700 }) +
    ghostAt(ANIMS.celebrate.frames[3], 3460, 2400, 3) + ghostAt(ANIMS.slide.frames[1], 3460, 2050, 3);
  // obstacles
  ct += sec('Obstacles (same scale, shown 3x)', 100, 2640) + card(100, 2670, 3800, 760, C.lilac100) +
    `<rect x="102" y="3230" width="3796" height="196" fill="${C.grape700}"/><path d="M102 3230L3898 3230" stroke="${C.ink}" stroke-width="5"/>`;
  const groundN = ['tombstone', 'crate', 'pumpkin', 'haunted-tree', 'mushroom'], overN = ['hanging-branch', 'bat', 'spider-web', 'beam', 'lantern-garland'];
  groundN.forEach((n, i) => { const o = Wd.OBSTACLES[n].fn(); ct += Wd.obstacleAt(o, 260 + i * 300, 3230, 3) + cap(`${Wd.OBSTACLES[n].label}`, 260 + i * 300, 3290, 'middle', C.cream50) + cap(`JUMP · ${o.heightMm} mm`, 260 + i * 300, 3330, 'middle', C.sunny300); });
  let ox = 1820, over = '';
  overN.forEach((n) => { const o = Wd.OBSTACLES[n].fn(), wpx = (o.bbox[2] - o.bbox[0]) * PXMM * 3; ox += wpx / 2 + 20; over += Wd.obstacleAt(o, ox, 3230 - Wd.OVERHEAD_BOTTOM_MM * PXMM * 3, 3); ct += cap(Wd.OBSTACLES[n].label, ox, 3290, 'middle', C.cream50) + cap('SLIDE · bottom 8 mm', ox, 3330, 'middle', C.lilac300); ox += wpx / 2 + 20; });
  ct += clipR(102, 2672, 3796, 756, 26, over);
  ct += `<path d="M1790 2700L1790 3226" stroke="${C.grape300}" stroke-width="4" stroke-dasharray="14 10"/>` + uiText('GROUND · warm sand / sunny · tap to jump', { x: 140, y: 3400, size: 24, weight: 900, fill: C.sunny300 }) +
    uiText('OVERHEAD · grape, hangs from a rope / thread / vine (bat flies) · swipe down to slide', { x: 1830, y: 3400, size: 24, weight: 900, fill: C.lilac300 });
  // environment + clearance
  ct += sec('Environment & clearances', 100, 3540) + img(guidePng, 100, 3570, 1500, 362, 24) +
    `<g transform="translate(1660 3570)">${clipR(0, 0, 780, 520, 24, `<g transform="scale(2) translate(0 -582)">${U.chasePhone({ moonAt: [300, 640, 30], items: `<g transform="translate(${390 - 64} ${Wd.FLOOR_Y - 150})">${Wd.edgeMarker('right')}</g>` + Wd.obstacleAt(Wd.OBSTACLES.crate.fn(), 120, Wd.FLOOR_Y + 2) + `<g transform="translate(200 ${Wd.FLOOR_Y - 46})">${Wd.candles()}</g>` })}</g>`)}</g>` +
    `<g transform="translate(2500 3570)">${clipR(0, 0, 1400, 520, 24, `<rect width="1400" height="520" fill="${C.lilac100}"/><g transform="translate(20 20)">${Wd.groundTile()}</g><g transform="translate(410 20)">${Wd.groundTile()}</g>` +
      `<path d="M410 14L410 126" stroke="${C.sunny500}" stroke-width="3" stroke-dasharray="6 6"/>` + uiText('ground tile ×2 · seamless join', { x: 830, y: 80, size: 22, weight: 900, fill: C.grape700 }) +
      `<g transform="translate(20 160)">${Wd.fence()}</g><g transform="translate(170 196)">${Wd.grassTuft()}</g><g transform="translate(230 172)">${Wd.candles()}</g>` + `<g transform="translate(300 140)">${Wd.moon(60, 60, 34)}</g>` +
      `<g transform="translate(470 120)">${Wd.edgeMarker('right')}</g><g transform="translate(560 120)">${Wd.edgeMarker('left')}</g><g transform="translate(660 90)">${Wd.loopMarker('1')}</g><g transform="translate(800 90)">${Wd.loopEntry()}</g>` +
      `<g transform="translate(960 160) scale(0.5)">${Wd.farLayer()}</g>` + uiText('props · edge markers · loop exit / entry · far parallax', { x: 40, y: 500, size: 22, weight: 900, fill: C.grape700 }))}</g>`;
  // UI row
  ct += sec('UI', 100, 4200) + card(100, 4230, 3800, 560, C.grape700) +
    `<g transform="translate(140 4270) scale(0.94)">${ic.body}</g>` +
    place(U.gameCard(0, 0, U.GAMES[1]), U.CARD.w, U.CARD.h + 8, 660, 4270, 525) +
    place(U.gameCard(0, 0, U.GAMES[0]), U.CARD.w, U.CARD.h + 8, 1220, 4270, 525) +
    place(U.distancePill(0, 0, '0123'), U.PILL.w, U.PILL.h + 6, 1790, 4280, 336) + place(U.nextUpPill(0, 0), U.NEXT.w, U.NEXT.h + 6, 1790, 4400, 300) +
    place(U.lanternBadge(), 96, 112, 2160, 4270, 192) +
    ['3', '2', '1', 'GO!'].map((l, i) => place(U.countdown(l), U.COUNT.w, U.COUNT.h, 1790 + i * 160, 4560, 160)).join('') +
    place(U.gameOverArt(), 300, 240, 2440, 4290, 420) +
    img(shot['arcade-home'], 2900, 4250, 250, 541, 20) + img(shot['ghost-chase-game-over'], 3180, 4250, 250, 541, 20) + img(shot['ghost-chase-arrange'], 3460, 4250, 250, 541, 20);
  // gameplay concept
  ct += sec('Gameplay concept · 4 phones', 100, 4900) + img(boardPng, 100, 4930, 2000 * 0.95, (2000 * 0.95 * board.h) / board.w, 24) +
    img(shot['arcade-home-scrolled'], 2100, 4930, 200, 433, 16);
  await emitPngOnly(`${DIR}/previews/contact-sheet`, doc(CW, CH, ct), CW);

  // ======================= README =======================
  const mine = written.filter((f) => f.file.startsWith(`${DIR}/`));
  const ob = Object.entries(meta.obstacles).map(([k, o]) => `| ${o.label} | ${o.kind} | ${o.kind === 'ground' ? `${o.heightMm} mm tall` : `${o.heightMm} mm tall, bottom edge ${o.bottomMm} mm`} | ${o.hitboxMm.x0}…${o.hitboxMm.x1} × ${o.hitboxMm.y0}…${o.hitboxMm.y1}${o.hitboxMm.note ? ` (${o.hitboxMm.note})` : ''} | ${o.hangLinesXmm.length ? o.hangLinesXmm.join(', ') + ' mm · ' + o.hangLine : '–'} |`).join('\n');
  const an = ANIM_ORDER.map((a) => `| ${a} | ${ANIMS[a].frames.length} | ${ANIMS[a].fps} | ${ANIMS[a].loop ? 'loop' : 'once'} | ${ATLAS_FRAMES[a].join(', ')} |`).join('\n');
  const md = `# Ghost Chase · art proposal\n\n> **PENDING USER APPROVAL.** Status \`ghost-chase-pending-review\` in \`design-preview/manifest.json\`.\n> Nothing here is in \`apps/client/src/assets/\`. After explicit approval in chat: \`npm run promote:ghost-chase -- --user-approved\` (in \`tools/asset-forge\`).\n> Generated by \`tools/asset-forge/src/chase.mjs\` (+ \`ghost.mjs\`, \`chase-world.mjs\`, \`chase-ui.mjs\`, \`gif.mjs\`). Do not edit the files by hand.\n\n` +
    `## Proposal\n\n- Ghost name suggestion: **Wisp** (suggestion only).\n- Arcade tagline suggestion: **"Put your phones together. Play as one."**\n- Card copy: Slime Volley "Swipe, bounce and smash your way to victory." · Ghost Chase "Run, jump, slide and survive across every screen."\n\n` +
    `## Scale (one scale for the whole set)\n\n- 1x = ${meta.pxPerMm1x} px per mm (390 CSS px = 70 mm phone). @2x = twice that.\n- Ghost: **${Wd.GHOST_H_MM} mm tall** (outline included) = **${meta.ghost.inGameHeightPx1x} px at 1x**, ${meta.ghost.inGameHeightPx2x} px at @2x; ${meta.ghost.inGameWidthMm} mm wide including the tail.\n- Slide pose: ${Wd.SLIDE_H_MM} mm tall (55%). Floor: ${Wd.FLOOR_MM} mm (100 px at 1x).\n- Ghost cell: 128 × 128 at 1x, anchor (feet centre) at (64, 120); @2x 256 × 256, anchor (128, 240). No floor shadow is baked in (use \`ghost-floor-shadow\`).\n- Suggested hitboxes (mm, x from the anchor, + = running direction): run x −3.0…4.8, y 0.4…11.7; slide x −4.6…7.5, y 0…6.05. Leave the tail tip out.\n\n` +
    `## Clearances assumed\n\n- Ground obstacles are 6.9–12 mm tall. A jump whose ghost bottom reaches **≥ 15 mm** clears the tallest (12 mm tree) with 3 mm to spare; 16 mm is drawn in the mocks.\n- Overhead obstacles have their bottom edge at **${Wd.OVERHEAD_BOTTOM_MM} mm**: the sliding ghost (6.05 mm) passes with 1.95 mm to spare, the running ghost (11 mm) hits it with 3 mm overlap.\n- Overhead hitboxes should also cover their hang line up to the top of the screen, so jumping into them is a hit.\n\n` +
    `## Animations (atlas \`characters/ghost-atlas-8x${rows}\`, 8 columns, one animation per row)\n\n| Anim | Frames | fps | Play | Atlas frames |\n|---|---|---|---|---|\n${an}\n| bat flap | 3 | 10 | ping-pong | \`obstacles/bat-flap-3x…\` |\n\nAnimated previews: \`previews/anims/*.gif\`. Per-animation strips: \`characters/strips/\`.\n\n` +
    `## Obstacles\n\nAnchor: ground obstacles = ground contact centre; overhead = bottom-centre of the hazard, placed ${Wd.OVERHEAD_BOTTOM_MM} mm above the ground line. Hang lines continue upward with the 7 mm tiles \`obstacles/hang-*-tile\`.\n\n| Obstacle | Kind | Size | Hitbox mm (x × y) | Hang lines |\n|---|---|---|---|---|\n${ob}\n\n` +
    `Colour cue: ground = warm (sand, sunny, cream) and sits on the floor with a contact shadow; overhead = grape and always hangs from a rope, thread or vine (the bat flies). Coral and cyan are not used.\n\n` +
    `## Files\n\n| File | Format | Size |\n|---|---|---|\n` + mine.map((f) => `| \`${f.file.slice(DIR.length + 1)}\` | ${f.format} | ${f.w ? `${f.w}×${f.h}` : 'vector'} |`).join('\n') + '\n';
  await writeFile(path.join(OUT, DIR, 'README.md'), md);
  written.push({ file: `${DIR}/README.md`, format: 'Markdown' });
  return meta;
}
const clipR = (x, y, w, h, r, body) => { const id = uid('ccr'); return `<clipPath id="${id}"><path d="${rrectD(x, y, w, h, r)}"/></clipPath><g clip-path="url(#${id})">${body}</g>`; };
