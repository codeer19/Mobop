// Promote the v2 art (volleyball, slime sheets, team markers) from design-preview/v2 into
// apps/client/src/assets and extend manifest.ts with typed entries.
//
// APPROVAL GATE: this art is "v2, requested by the user 2026-11-07, pending visual review".
// Run it only after the user has explicitly approved the v2 art in chat:
//   npm run promote:v2 -- --user-approved
// Dry run into any folder (copies manifest.ts there first, then patches the copy):
//   npm run promote:v2 -- --out <dir>
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT, OUT } from './lib.mjs';
import { FRIENDS } from './bloop.mjs';
import { SPIN_FRAMES, BALL_D, SLIME_FRAMES, FRAME_INDEX, GRID_COLS, SLIME_ANCHOR, SLIME_BODY, SLIME_CELL } from './v2.mjs';

const args = process.argv.slice(2);
const outArg = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
const PROD = path.join(ROOT, 'apps', 'client', 'src', 'assets');
const DEST = outArg ? path.resolve(outArg) : PROD;
if (DEST === PROD && !args.includes('--user-approved')) {
  console.error('Refusing to write to apps/client/src/assets: the v2 art is pending user review.\n' +
    'Pass --user-approved only after the user has explicitly approved it, or use --out <dir> for a dry run.');
  process.exit(1);
}

const pngSize = async (f) => { const b = await readFile(f); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; };
const rows = Math.ceil(SLIME_FRAMES.length / GRID_COLS);
const FILES = [
  ['v2/ball/volleyball@2x.png', 'sprites/volleyball@2x.png'],
  ['v2/ball/volleyball-spin-8x128@2x.png', 'sprites/volleyball-spin-8x128@2x.png'],
  ['v2/ball/volleyball-hit-4x128@2x.png', 'sprites/volleyball-hit-4x128@2x.png'],
  ['v2/ball/volleyball-fast-192x128@2x.png', 'sprites/volleyball-fast-192x128@2x.png'],
  ['v2/ball/volleyball-trail-256x64@2x.png', 'sprites/volleyball-trail-256x64@2x.png'],
  ['v2/ball/volleyball-squash-stretch-2x128@2x.png', 'sprites/volleyball-squash-stretch-2x128@2x.png'],
  ['v2/markers/team-base-coral@2x.png', 'sprites/team-base-coral@2x.png'],
  ['v2/markers/team-base-cyan@2x.png', 'sprites/team-base-cyan@2x.png'],
  ['v2/markers/you-pointer@2x.png', 'sprites/you-pointer@2x.png'],
  ...Object.keys(FRIENDS).map((k) => [`v2/characters/sheets/${k}-sheet-grid${GRID_COLS}x${rows}@2x.png`, `characters/sheets/${k}-sheet-grid${GRID_COLS}x${rows}@2x.png`]),
];

const size = {};
for (const [src, dst] of FILES) {
  await mkdir(path.dirname(path.join(DEST, dst)), { recursive: true });
  await copyFile(path.join(OUT, src), path.join(DEST, dst));
  size[dst] = await pngSize(path.join(DEST, dst));
}
if (DEST !== PROD) await copyFile(path.join(PROD, 'manifest.ts'), path.join(DEST, 'manifest.ts'));

// ---------- manifest patch ----------
const camel = (s) => s.replace(/-(\w)/g, (_, c) => c.toUpperCase());
const S = 2; // every promoted file is the @2x export
const sheet = (dst, n, extra = '') => { const { w, h } = size[dst]; return `{ url: ${camel(path.basename(dst, '.png').replace('@2x', ''))}, frameWidth: ${w / n}, frameHeight: ${h}, frameCount: ${n}${extra} }`; };
const image = (dst, extra = '') => { const { w, h } = size[dst]; return `{ url: ${camel(path.basename(dst, '.png').replace('@2x', ''))}, width: ${w}, height: ${h}, scale: ${S}${extra} }`; };
const MARK = '// v2 (volleyball + slime players)';

const imports = FILES.map(([, dst]) => `import ${camel(path.basename(dst, '.png').replace('@2x', ''))} from './${dst}';`).join('\n');
const types = `${MARK}: promoted from design-preview/v2 after user approval.
export const SLIME_ANIMS = ['idle', 'dash', 'jump', 'fall', 'land', 'hit', 'sad', 'victory'] as const;
export type SlimeAnim = (typeof SLIME_ANIMS)[number];

/**
 * A slime player sheet: a grid of square cells read row-major (Phaser spritesheet frame order).
 * Every cell faces right (mirror for left) and has the feet at (anchorX, anchorY). No floor
 * shadow is baked in; draw the team base under the feet instead.
 */
export interface CharacterSheetAsset {
  readonly url: string;
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly frameCount: number;
  readonly columns: number;
  readonly scale: number;
  /** Frame indices per animation. */
  readonly frames: Readonly<Record<SlimeAnim, readonly number[]>>;
  /** Feet position inside a cell, px of this file. */
  readonly anchorX: number;
  readonly anchorY: number;
  /** Width of the slime body in the rest pose, px of this file (map PLAYER_RADIUS_MM onto this). */
  readonly bodyWidth: number;
}

/** Ball sprite: \`diameter\` is the outlined silhouette in px of this file (map 2 × BALL_RADIUS_MM onto it). */
export interface BallImageAsset extends ImageAsset { readonly diameter: number }
export interface BallSheetAsset extends SheetAsset { readonly diameter: number; readonly scale: number }
export interface BallAssets {
  readonly main: BallImageAsset;
  /** Seams rolling about the ball's own axis, 15° per frame; the pattern loops after the last frame. */
  readonly spin: BallSheetAsset;
  /** Hit from the left: squash, rebound, burst ring. Ball centre = cell centre. */
  readonly hit: BallSheetAsset;
  /** Moving towards +x (rotate to the velocity); the ball centre is at 130/192 of the width. */
  readonly fast: BallImageAsset;
  /** Ribbon with its head on the right edge; rotate to the velocity, head at the ball centre. */
  readonly trail: ImageAsset;
  /** Frame 0 = squash (floor bounce), frame 1 = stretch, both vertical. */
  readonly squash: BallSheetAsset;
}

`;
const fr = JSON.stringify(FRAME_INDEX).replace(/"(\w+)":/g, '$1: ').replace(/,(?=\w)/g, ', ').replace(/\[/g, '[').replace(/^\{/, '{ ').replace(/\}$/, ' }');
const sheetEntries = Object.keys(FRIENDS).map((k) => {
  const dst = `characters/sheets/${k}-sheet-grid${GRID_COLS}x${rows}@2x.png`;
  const { w, h } = size[dst];
  if (w !== SLIME_CELL * S * GRID_COLS || h !== SLIME_CELL * S * rows) throw new Error(`unexpected size for ${dst}: ${w}x${h}`);
  return `      ${k}: { url: ${camel(path.basename(dst, '.png').replace('@2x', ''))}, frameWidth: ${SLIME_CELL * S}, frameHeight: ${SLIME_CELL * S}, frameCount: ${SLIME_FRAMES.length}, columns: ${GRID_COLS}, scale: ${S}, frames: ${fr}, anchorX: ${SLIME_ANCHOR.x * S}, anchorY: ${SLIME_ANCHOR.y * S}, bodyWidth: ${Math.round(SLIME_BODY.width * S)} },`;
}).join('\n');
const ballEntry = `  ball: {
    main: ${image('sprites/volleyball@2x.png', `, diameter: ${BALL_D.main * S}`)},
    spin: ${sheet('sprites/volleyball-spin-8x128@2x.png', SPIN_FRAMES, `, diameter: ${BALL_D.spin * S}, scale: ${S}`)},
    hit: ${sheet('sprites/volleyball-hit-4x128@2x.png', 4, `, diameter: ${BALL_D.hit * S}, scale: ${S}`)},
    fast: ${image('sprites/volleyball-fast-192x128@2x.png', `, diameter: ${BALL_D.fast * S}`)},
    trail: ${image('sprites/volleyball-trail-256x64@2x.png')},
    squash: ${sheet('sprites/volleyball-squash-stretch-2x128@2x.png', 2, `, diameter: ${BALL_D.squash * S}, scale: ${S}`)},
  },
`;

let m = await readFile(path.join(DEST, 'manifest.ts'), 'utf8');
if (m.includes(MARK)) { console.log('manifest.ts already has the v2 entries; files re-copied.'); process.exit(0); }
const need = (s) => { if (!m.includes(s)) throw new Error(`manifest anchor not found: ${s}`); };
const rep = (a, b) => { need(a); m = m.replace(a, b); };
rep("import iconSound from './ui/icons/sound.svg';", `import iconSound from './ui/icons/sound.svg';\n\n${MARK}\n${imports}`);
rep("/** Bloop's in-game face atlas", `${types}/** Bloop's in-game face atlas`);
rep('  characters: {\n    avatars: {', `  characters: {\n    /** v2 slime player sheets (one per avatar). */\n    sheets: {\n${sheetEntries}\n    },\n    avatars: {`);
rep('  sprites: {\n', `  sprites: {\n    /** v2: flat ellipse drawn under each slime's feet, in its team colour. */\n    teamBase: {\n      coral: ${image('sprites/team-base-coral@2x.png')},\n      cyan: ${image('sprites/team-base-cyan@2x.png')},\n    },\n    /** v2: "YOU" pointer shown above the local player's slime; tip at bottom-centre. */\n    youPointer: ${image('sprites/you-pointer@2x.png')},\n`);
rep('  court: {\n', `${ballEntry}  court: {\n`);
rep('  characters: { avatars: Record<string, ImageAsset> } & Record<string, ImageAsset | Record<string, ImageAsset>>;',
  '  characters: { avatars: Record<string, ImageAsset>; sheets: Record<string, CharacterSheetAsset> } & Record<string, ImageAsset | Record<string, ImageAsset> | Record<string, CharacterSheetAsset>>;');
rep('  sprites: Record<string, ImageAsset | SheetAsset>;', '  sprites: Record<string, ImageAsset | SheetAsset | Record<string, ImageAsset>>;\n  ball: BallAssets;');
rep('// Production asset manifest.', '// Production asset manifest. The v2 entries (ball, characters.sheets, sprites.teamBase, sprites.youPointer)\n// were promoted from design-preview/v2 by tools/asset-forge/src/promote-v2.mjs after user approval.\n//');
await writeFile(path.join(DEST, 'manifest.ts'), m);
console.log(`promoted ${FILES.length} files to ${DEST}`);
for (const [, dst] of FILES) console.log(`  ${dst}  ${size[dst].w}x${size[dst].h}`);
