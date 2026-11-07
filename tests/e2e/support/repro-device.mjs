// Repro on real-phone-like settings: practice mode, real touch input (CDP), screenshots.
//   node tests/e2e/support/repro-device.mjs <baseUrl> <outDir>
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const base = process.argv[2] ?? 'http://127.0.0.1:3917';
const out = process.argv[3] ?? 'docs/qa/device-repro';
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({ executablePath: process.env.LOCALAPPDATA + '/ms-playwright/chromium_headless_shell-1217/chrome-headless-shell-win64/chrome-headless-shell.exe' });
const results = [];
for (const dev of [
  { name: 'pixel7', viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625 },
  { name: 'galaxy', viewport: { width: 360, height: 780 }, deviceScaleFactor: 3 },
]) {
  const ctx = await browser.newContext({ ...dev, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`${base}/?practice=1&bot=0`);
  await page.waitForFunction(() => window.__mobop?.frame()?.phase === 'rally', null, { timeout: 20000 });
  await sleep(200);
  await page.screenshot({ path: path.join(out, `${dev.name}-rally.png`) });
  const info = await page.evaluate(() => {
    const c = document.querySelector('canvas');
    const r = c?.getBoundingClientRect();
    return { frame: window.__mobop.frame(), court: window.__mobop.court(), canvas: c ? { w: c.width, h: c.height, cssW: r.width, cssH: r.height, style: c.style.cssText } : null, inner: innerWidth + 'x' + innerHeight };
  });
  // Wait for Bloop to come down onto this phone, then do a real touch swipe starting on the drawn ball.
  const cdp = await ctx.newCDPSession(page);
  let hit = false;
  for (let attempt = 0; attempt < 3 && !hit; attempt++) {
    await page.waitForFunction(() => { const f = window.__mobop.frame(); return f && f.phase === 'rally' && f.ball.vy > 0 && f.ball.y > 40; }, null, { timeout: 30000 });
    const f = await page.evaluate(() => window.__mobop.frame());
    const court = info.court;
    const rect = court.rects[0];
    // camera: uniform scale = css width / rect.w, extra height is sky on top (bottom aligned)
    const k = dev.viewport.width / rect.w;
    const viewH = dev.viewport.height / k;
    const viewY = rect.h - viewH;
    const sx = (f.ball.x - rect.x) * k, sy = (f.ball.y - viewY) * k;
    const before = await page.evaluate(() => window.__mobop.frame().touches.count);
    const tp = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await tp('touchStart', sx, sy);
    for (let i = 1; i <= 5; i++) { await sleep(16); await tp('touchMove', sx + i * 8, sy - i * 14); }
    await tp('touchEnd');
    await sleep(250);
    const after = await page.evaluate(() => window.__mobop.frame());
    hit = after.touches.count > before || after.ball.vy < -100;
    results.push({ dev: dev.name, attempt, touchAt: [Math.round(sx), Math.round(sy)], ball: f.ball, hit, afterVy: after.ball.vy });
  }
  await page.screenshot({ path: path.join(out, `${dev.name}-after-touch.png`) });
  results.push({ dev: dev.name, info: { canvas: info.canvas, inner: info.inner, ball: info.frame.ball, rect: info.court.rects[0], floorY: info.court.floorY }, errors });
  await ctx.close();
}
await browser.close();
console.log(JSON.stringify(results, null, 1));
