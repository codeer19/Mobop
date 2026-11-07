// Visual self-check: builds the client, starts the game server and `vite preview` on free ports,
// drives two phones (390 x 844 @2x, touch) through menu -> lobby -> arrange -> game, plays practice
// mode to a point and to results, and saves screenshots to docs/qa/client-v1/. Every child process
// is killed at the end (also on failure). It starts with a REAL-TOUCH check (CDP touch events on a
// 412 x 915 @2.625 phone, screenshots in docs/qa/device-repro/).
//   node apps/client/scripts/shoot.mjs           full run
//   node apps/client/scripts/shoot.mjs --touch   real-touch check only (no game server needed)
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const client = path.join(root, 'apps/client');
const out = path.join(root, 'docs/qa/client-v1');
mkdirSync(out, { recursive: true });

const children = [];
const killAll = () => {
  for (const c of children) {
    if (c.exitCode === null) {
      try {
        if (process.platform === 'win32') spawn('taskkill', ['/pid', String(c.pid), '/T', '/F'], { stdio: 'ignore' });
        else c.kill('SIGTERM');
      } catch {
        // already gone
      }
    }
  }
};
process.on('exit', killAll);
process.on('SIGINT', () => process.exit(130));

const freePort = () =>
  new Promise((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

function run(args, opts = {}) {
  return new Promise((resolve, reject) => {
    const c = spawn(process.execPath, args, { stdio: 'inherit', ...opts });
    c.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${args.join(' ')} exited ${code}`))));
  });
}

function start(args, opts, readyText) {
  return new Promise((resolve, reject) => {
    const c = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'], ...opts });
    children.push(c);
    let buf = '';
    const onData = (d) => {
      buf += d.toString();
      if (buf.includes(readyText)) resolve(c);
    };
    c.stdout.on('data', onData);
    c.stderr.on('data', onData);
    c.once('exit', (code) => reject(new Error(`${args.join(' ')} exited early (${code}):\n${buf}`)));
    setTimeout(() => reject(new Error(`timeout waiting for "${readyText}":\n${buf}`)), 60_000);
  });
}

/** Playwright's pinned browser build, or the newest installed headless shell / chromium as a fallback. */
async function launchChromium() {
  try {
    return await chromium.launch();
  } catch (err) {
    const dir = process.env.PLAYWRIGHT_BROWSERS_PATH ?? path.join(process.env.LOCALAPPDATA ?? path.join(process.env.HOME ?? '', '.cache'), 'ms-playwright');
    if (!existsSync(dir)) throw err;
    const candidates = readdirSync(dir)
      .filter((d) => d.startsWith('chromium'))
      .sort()
      .reverse()
      .flatMap((d) => [
        path.join(dir, d, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
        path.join(dir, d, 'chrome-win64', 'chrome.exe'),
        path.join(dir, d, 'chrome-linux', 'chrome'),
        path.join(dir, d, 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
      ])
      .filter((p) => existsSync(p));
    if (!candidates[0]) throw err;
    console.log('using', candidates[0]);
    return chromium.launch({ executablePath: candidates[0] });
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const small = { viewport: { width: 360, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

async function shot(page, name, settle = 250) {
  await page.evaluate(() => document.fonts.ready);
  await sleep(settle);
  await page.screenshot({ path: path.join(out, `${name}.png`) });
  console.log('saved', name);
}

async function waitFrame(page, pred, timeout = 20_000) {
  await page.waitForFunction(pred, null, { timeout, polling: 30 });
}

/**
 * REAL-TOUCH check (CDP Input.dispatchTouchEvent, like tests/e2e/support/repro-device.mjs) on a
 * Pixel-7-like phone (412 x 915 @2.625). Practice mode: waits for "YOUR SERVE", taps at the bottom of
 * the screen far from Bloop and expects the serve; later, while Bloop is over this phone, taps far from
 * Bloop and expects a hit. Screenshots go to docs/qa/device-repro/. Returns a result object.
 */
async function realTouchCheck(browser, base) {
  const outDir = path.join(root, 'docs/qa/device-repro');
  mkdirSync(outDir, { recursive: true });
  const dev = { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true };
  const ctx = await browser.newContext(dev);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const save = async (name) => {
    await page.screenshot({ path: path.join(outDir, `${name}.png`) });
    console.log('saved device-repro/' + name);
  };
  const result = { device: 'pixel7 412x915@2.625', serve: null, hits: [], errors };
  try {
    await page.goto(base + '/?practice=1&to=11'); // first to 11: room for several lost points
    await page.getByTestId('screen-game').waitFor();
    await page.evaluate(() => document.fonts.ready);
    const cdp = await ctx.newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const frame = () => page.evaluate(() => window.__mobop.frame());
    const info = await page.evaluate(() => ({ court: window.__mobop.court() }));
    const rect = info.court.rects[0];
    const k = dev.viewport.width / rect.w; // CSS px per mm (camera: uniform scale, floor at the bottom)
    const viewY = rect.h - dev.viewport.height / k;
    const toScreen = (b) => ({ x: (b.x - rect.x) * k, y: (b.y - viewY) * k });

    // 1) Serve: wait for YOUR SERVE (coral serves at the start or after losing a point to the bot).
    await page.getByTestId('prompt-serve').waitFor({ timeout: 40_000 });
    const promptAt = Date.now();
    await sleep(300);
    await save('touch-01-your-serve');
    const before = await frame();
    const ballPx = toScreen(before.ball);
    const tapAt = { x: ballPx.x < 206 ? 370 : 40, y: dev.viewport.height - 70 }; // bottom corner, far from Bloop
    await touch('touchStart', tapAt.x, tapAt.y);
    await touch('touchEnd');
    const tapDoneAfterPromptMs = Date.now() - promptAt; // must be well inside the 4 s hold
    await sleep(150);
    const after = await frame();
    result.serve = {
      tapAtCss: tapAt,
      bloopAtCss: { x: Math.round(ballPx.x), y: Math.round(ballPx.y) },
      distanceMm: +(Math.hypot(tapAt.x - ballPx.x, tapAt.y - ballPx.y) / k).toFixed(1),
      before: { touches: before.touches, vx: before.ball.vx, vy: before.ball.vy },
      after: { touches: after.touches, vx: +after.ball.vx.toFixed(1), vy: +after.ball.vy.toFixed(1) },
      // A coral tap sends Bloop toward the net (vx > 0); the auto toss would be straight up (vx = 0).
      // touches can already be back to 0 when Bloop crossed the net before this frame was read.
      tapDoneAfterPromptMs,
      served: tapDoneAfterPromptMs < 3500 && before.ball.vx === 0 && before.ball.vy === 0 && after.ball.vx > 60 && after.ball.vy < 0,
    };

    // 2) Rally: while Bloop is in play over this phone, tap far away from it. We wait for an untouched
    // auto-tossed serve (vx exactly 0, in the air for ~1.4 s), because headless Chromium at dpr 2.625
    // takes ~0.5 s to deliver touchStart -> touchEnd, longer than a ball falling from mid-screen. A hit
    // is then unambiguous: only a hit gives that ball a horizontal speed (a tap sends it toward the net).
    for (let attempt = 0; attempt < 5 && !result.hits.some((h) => h.hit); attempt++) {
      // Trigger at the apex of the toss: the ~0.6 s delivery delay then lands the tap while Bloop
      // falls back through this screen.
      await page.waitForFunction(
        (r) => {
          const f = window.__mobop.frame();
          if (!f || f.phase !== 'rally' || f.paused) return false;
          return f.ball.vx === 0 && f.ball.vy > -60 && f.ball.vy < 60 && f.ball.vy !== 0 && f.ball.x > r.x && f.ball.x < r.x + r.w;
        },
        rect,
        { timeout: 40_000, polling: 16 },
      );
      const f0 = await frame();
      const b = toScreen(f0.ball);
      const at = { x: b.x < 206 ? 380 : 32, y: Math.min(dev.viewport.height - 50, b.y + 260) };
      const sentAt = Date.now();
      await touch('touchStart', at.x, at.y);
      await touch('touchEnd');
      const deliveredMs = Date.now() - sentAt;
      await sleep(60);
      const f1 = await frame();
      result.hits.push({
        attempt,
        touchDeliveryMs: deliveredMs,
        tapAtCss: at,
        bloopAtCss: { x: Math.round(b.x), y: Math.round(b.y) },
        distanceMm: +(Math.hypot(at.x - b.x, at.y - b.y) / k).toFixed(1),
        before: { touches: f0.touches, vx: +f0.ball.vx.toFixed(1), vy: +f0.ball.vy.toFixed(1) },
        after: { phase: f1.phase, touches: f1.touches, vx: +f1.ball.vx.toFixed(1), vy: +f1.ball.vy.toFixed(1) },
        hit: f0.ball.vx === 0 && (f1.ball.vx > 60 || (f1.touches.team === 0 && f1.touches.count > 0)),
      });
    }
    await sleep(60);
    await save('touch-04-after-hit');

    // 3) TAP! prompt: shoot when an auto-tossed Bloop falls back into view (about 0.6 s before it lands);
    // keep the shot only if Bloop was still in play over this phone right after it.
    result.tapPromptShot = false;
    for (let attempt = 0; attempt < 4 && !result.tapPromptShot; attempt++) {
      await page.waitForFunction(
        (r) => {
          const f = window.__mobop.frame();
          // at the apex: like the touches, the capture lands ~0.5 s later, while Bloop falls back into view
          return f && f.phase === 'rally' && f.ball.vx === 0 && Math.abs(f.ball.vy) < 60 && f.ball.vy !== 0 && f.ball.x > r.x && f.ball.x < r.x + r.w;
        },
        rect,
        { timeout: 40_000, polling: 16 },
      );
      await save('touch-03-tap-prompt');
      const f = await frame();
      result.tapPromptShot = f.phase === 'rally';
    }
  } finally {
    await ctx.close();
  }

  // 4) Ripple + TAP! at dpr 1. Headless frames at dpr 2.625 take longer than the 300 ms ripple tween,
  // so it completes between two renders there; at dpr 1 the frames are fast enough to capture it.
  const ctx1 = await browser.newContext({ ...dev, deviceScaleFactor: 1 });
  try {
    const p1 = await ctx1.newPage();
    await p1.goto(base + '/?practice=1');
    await p1.getByTestId('screen-game').waitFor();
    await p1.waitForFunction(() => window.__mobop?.frame()?.phase === 'rally', null, { timeout: 20_000 });
    const cdp1 = await ctx1.newCDPSession(p1);
    const rp = { x: 300, y: 600 };
    await cdp1.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [rp] });
    for (let i = 1; i <= 4; i++) {
      await p1.screenshot({ path: path.join(outDir, `touch-02-ripple-dpr1-${i}.png`), clip: { x: rp.x - 60, y: rp.y - 60, width: 120, height: 120 } });
    }
    await cdp1.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    console.log('saved device-repro/touch-02-ripple-dpr1-1..4 (clipped)');
    await p1.waitForFunction(
      () => {
        const f = window.__mobop.frame();
        const r = window.__mobop.court()?.rects[0];
        return f && r && f.phase === 'rally' && f.ball.vy > 0 && f.ball.y > 10 && f.ball.y < 70 && f.ball.x > r.x && f.ball.x < r.x + r.w;
      },
      null,
      { timeout: 30_000, polling: 16 },
    );
    await p1.getByTestId('prompt-tap').waitFor({ timeout: 2000 });
    await p1.screenshot({ path: path.join(outDir, 'touch-03-tap-prompt-dpr1.png') });
    console.log('saved device-repro/touch-03-tap-prompt-dpr1');
  } finally {
    await ctx1.close();
  }
  console.log('REAL_TOUCH', JSON.stringify(result, null, 1));
  return result;
}

async function main() {
  const touchOnly = process.argv.includes('--touch');
  const serverPort = await freePort();
  const webPort = await freePort();
  const vite = path.join(root, 'node_modules/vite/bin/vite.js');
  const tsx = path.join(root, 'node_modules/tsx/dist/cli.mjs');

  await run([vite, 'build'], { cwd: client, env: { ...process.env, VITE_SERVER_URL: `http://127.0.0.1:${serverPort}` } });
  if (!touchOnly) await start([tsx, 'apps/server/src/main.ts'], { cwd: root, env: { ...process.env, PORT: String(serverPort) } }, 'listening');
  await start([vite, 'preview', '--port', String(webPort), '--strictPort', '--host', '127.0.0.1'], { cwd: client }, String(webPort));
  const base = `http://127.0.0.1:${webPort}`;

  const browser = await launchChromium();
  if (touchOnly) {
    try {
      const r = await realTouchCheck(browser, base);
      if (!r.serve?.served || !r.hits.some((h) => h.hit) || r.errors.length) throw new Error('real-touch check failed');
    } finally {
      await browser.close();
      killAll();
    }
    return;
  }
  try {
    const touchResult = await realTouchCheck(browser, base);
    if (!touchResult.serve?.served || !touchResult.hits.some((h) => h.hit)) throw new Error('real-touch check failed');
    // ---------- menu, play sheet, name prompt ----------
    const ctxA = await browser.newContext(phone);
    const a = await ctxA.newPage();
    a.on('pageerror', (e) => console.error('[A]', e.message));
    await a.goto(base + '/');
    await a.getByTestId('btn-play').waitFor();
    await shot(a, '01-menu');
    // Settings: game server field, checked against /health (failed, then OK toast).
    await a.getByRole('button', { name: 'Settings' }).click();
    await a.getByTestId('server-input').fill('http://127.0.0.1:1');
    await a.getByTestId('btn-server-check').click();
    await a.getByTestId('toast').first().waitFor({ timeout: 8000 });
    await shot(a, '01b-settings-server-failed');
    await a.getByTestId('server-input').fill(`127.0.0.1:${serverPort}`);
    await a.getByTestId('btn-server-check').click();
    await a.locator('.name-input--ok').waitFor({ timeout: 8000 });
    await shot(a, '01c-settings-server-ok');
    await a.getByTestId('btn-settings-done').click();
    await a.getByTestId('sheet-settings').waitFor({ state: 'detached' });
    await sleep(2800); // let the toasts expire
    await a.getByTestId('btn-play').click();
    await a.getByTestId('code-input').fill('KZ');
    await shot(a, '02-play-sheet');
    await a.getByTestId('code-input').fill('');
    await a.getByTestId('btn-create').click();
    await a.getByTestId('name-input').waitFor();
    await a.getByTestId('name-input').fill('Mia');
    await shot(a, '03-name-prompt');
    await a.getByTestId('btn-name-ok').click();
    await a.getByTestId('screen-lobby').waitFor();
    const code = (await a.getByTestId('code-tiles').innerText()).replace(/\s+/g, '');
    console.log('room', code);
    await shot(a, '04a-lobby-alone');

    // ---------- second phone joins by deep link ----------
    const ctxB = await browser.newContext(phone);
    const b = await ctxB.newPage();
    b.on('pageerror', (e) => console.error('[B]', e.message));
    // Join link as a QR code would carry it, plus a `?server=` deep link for the server address.
    await b.goto(`${base}/?join=${code}&server=${encodeURIComponent(`http://127.0.0.1:${serverPort}`)}`);
    await b.getByTestId('btn-join').click();
    await b.getByTestId('name-input').fill('Leo');
    await b.getByTestId('btn-name-ok').click();
    await b.getByTestId('screen-lobby').waitFor();
    await a.getByTestId('btn-ready').click();
    await sleep(400);
    // No "Leo joined the room!" toast in the lobby (QA-3): the player list already shows Leo.
    await shot(a, '04b-lobby-host-waiting');
    await b.getByTestId('btn-ready').click();
    await sleep(400);
    await shot(a, '04c-lobby-host-all-ready');
    await shot(b, '04d-lobby-guest');

    // ---------- arrange ----------
    await a.getByTestId('btn-start').click();
    await a.getByTestId('screen-arrange').waitFor();
    await b.getByTestId('screen-arrange').waitFor();
    await shot(a, '05a-arrange-phone1');
    await shot(b, '05b-arrange-phone2');
    await a.getByTestId('btn-placed').click();
    await sleep(300);
    await shot(a, '05c-arrange-waiting');
    await b.getByTestId('btn-placed').click();

    // ---------- online game ----------
    await a.getByTestId('screen-game').waitFor();
    await sleep(1200);
    await shot(a, '06a-online-countdown-phone1');
    await shot(b, '06b-online-countdown-phone2');
    await sleep(3200);
    await shot(a, '06c-online-rally-phone1');
    await shot(b, '06d-online-rally-phone2');
    await ctxB.close();
    await sleep(1500);
    await shot(a, '06e-online-paused');
    await ctxA.close();

    // ---------- practice: rally, hit spark, point ----------
    const ctxP = await browser.newContext(phone);
    const p = await ctxP.newPage();
    p.on('pageerror', (e) => console.error('[P]', e.message));
    await p.goto(base + '/?practice=1');
    await p.getByTestId('screen-game').waitFor();
    await sleep(1500);
    await shot(p, '07a-practice-countdown');
    await waitFrame(p, () => window.__mobop?.frame()?.phase === 'rally');
    // Hit Bloop when it is on our phone and falling.
    await waitFrame(p, () => {
      const f = window.__mobop?.frame();
      return f && f.phase === 'rally' && f.ball.x < 60 && f.ball.vy > 0 && f.ball.y > 40;
    });
    // A soft hit (minimum lift) so Bloop is still on screen next to its spark when the shot is taken.
    await p.evaluate(() => window.__mobop.flickAtBall(150, -500));
    await shot(p, '07b-practice-hit', 0);
    // A straight-up power hit keeps Bloop above this phone for about a second: top-edge marker.
    await waitFrame(p, () => {
      const f = window.__mobop?.frame();
      return f && f.phase === 'rally' && f.ball.x > 15 && f.ball.x < 55 && f.ball.vy > 0 && f.ball.y > 30;
    }, 30_000);
    await p.evaluate(() => window.__mobop.flickAtBall(0, -1200));
    await sleep(380);
    await shot(p, '07c-practice-marker', 0);
    await waitFrame(p, () => window.__mobop?.frame()?.phase === 'point', 60_000);
    await sleep(350);
    await shot(p, '08-practice-point');
    await ctxP.close();

    // ---------- results ----------
    const ctxL = await browser.newContext(phone);
    const l = await ctxL.newPage();
    await l.goto(base + '/?practice=1&to=1');
    await l.getByTestId('screen-results-lose').waitFor({ timeout: 90_000 });
    await shot(l, '09-results-lose');
    await ctxL.close();

    const ctxW = await browser.newContext(phone);
    const w = await ctxW.newPage();
    await w.goto(base + '/?practice=1&to=1&bot=0');
    await w.getByTestId('screen-game').waitFor();
    // Keep returning Bloop toward the cyan side until it lands there.
    for (let i = 0; i < 400; i++) {
      if (await w.getByTestId('screen-results-win').count()) break;
      await w.evaluate(() => {
        const f = window.__mobop?.frame();
        if (f && f.phase === 'rally' && f.ball.x < 60 && f.ball.vy > 0 && f.ball.y > 50) window.__mobop.flickAtBall(900, -900);
      });
      await sleep(50);
    }
    await w.getByTestId('screen-results-win').waitFor({ timeout: 30_000 });
    await sleep(400);
    await shot(w, '10-results-win');
    await ctxW.close();

    // ---------- 360 x 800 hold-up checks ----------
    const ctxS = await browser.newContext(small);
    const s = await ctxS.newPage();
    await s.goto(base + '/');
    await s.getByTestId('btn-play').waitFor();
    await shot(s, '11a-menu-360x800');
    await s.goto(base + '/?practice=1');
    await s.getByTestId('screen-game').waitFor();
    await waitFrame(s, () => window.__mobop?.frame()?.phase === 'rally');
    await sleep(300);
    await shot(s, '11b-practice-360x800');
    await ctxS.close();
  } finally {
    await browser.close();
    killAll();
  }
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    killAll();
    process.exit(1);
  },
);
