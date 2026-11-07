// npm run android  ->  Android launcher icons + splash and PWA icons for apps/client.
// Renders from the APPROVED SVG sources in design-preview/ (M1, commit 8b7ab45) so production
// icons are pixel-identical to the approved art. design-preview/ is only read, never written.
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT, OUT, svgDoc, place, renderPng } from './lib.mjs';
import { C } from './tokens.mjs';

const CLIENT = path.join(ROOT, 'apps', 'client');
const RES = path.join(CLIENT, 'resources', 'android');
const PUBLIC = path.join(CLIENT, 'public');

/** Read an approved SVG and split it into its viewBox size and inner markup. */
async function source(rel) {
  const svg = await readFile(path.join(OUT, rel), 'utf8');
  const m = svg.match(/^<svg\b[^>]*viewBox="0 0 ([\d.]+) ([\d.]+)"[^>]*>([\s\S]*)<\/svg>\s*$/);
  if (!m) throw new Error(`unexpected SVG wrapper in ${rel}`);
  return { svg, w: Number(m[1]), h: Number(m[2]), body: m[3] };
}

const written = [];
async function out(file, png) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, png);
  written.push({ file: path.relative(ROOT, file).replaceAll('\\', '/'), w: png.readUInt32BE(16), h: png.readUInt32BE(20) });
}

const icon = await source('branding/app-icon.svg');
const fg = await source('branding/app-icon-adaptive-foreground.svg');
const bg = await source('branding/app-icon-adaptive-background.svg');
const wm = await source('branding/mobop-wordmark.svg');

// Full icon masked to a circle for ic_launcher_round (Android draws no outline of its own).
const S = icon.w;
const round = svgDoc(S, S,
  `<clipPath id="roundMask"><circle cx="${S / 2}" cy="${S / 2}" r="${S / 2}"/></clipPath>` +
  `<g clip-path="url(#roundMask)">${place(icon.body, icon.w, icon.h, 0, 0, S)}</g>`);

// Launcher icon sizes (48 dp) and adaptive layer sizes (108 dp) per density.
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [d, k] of Object.entries(DENSITIES)) {
  const dir = path.join(RES, `mipmap-${d}`);
  await out(path.join(dir, 'ic_launcher.png'), renderPng(icon.svg, 48 * k));
  await out(path.join(dir, 'ic_launcher_round.png'), renderPng(round, 48 * k));
  await out(path.join(dir, 'ic_launcher_foreground.png'), renderPng(fg.svg, 108 * k));
  await out(path.join(dir, 'ic_launcher_background.png'), renderPng(bg.svg, 108 * k));
}

// Splash: grape-500 square with the wordmark centred at 40% width.
const SP = 2732, ww = SP * 0.4, wh = (ww * wm.h) / wm.w;
const splash = svgDoc(SP, SP, place(wm.body, wm.w, wm.h, (SP - ww) / 2, (SP - wh) / 2, ww), { bg: C.grape500 });
await out(path.join(RES, 'splash.png'), renderPng(splash, SP));

// PWA icons: the approved exports, copied unchanged.
for (const s of [192, 512]) {
  const dst = path.join(PUBLIC, `icon-${s}.png`);
  await mkdir(PUBLIC, { recursive: true });
  await copyFile(path.join(OUT, 'branding', `app-icon-${s}.png`), dst);
  const png = await readFile(dst);
  written.push({ file: path.relative(ROOT, dst).replaceAll('\\', '/'), w: png.readUInt32BE(16), h: png.readUInt32BE(20) });
}

for (const f of written) console.log(`${f.file}  ${f.w}x${f.h}`);
console.log(`${written.length} files`);
