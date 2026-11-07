// Visual self-check for the v2 client (slimes + volleyball). Builds the client, starts the game server
// and `vite preview` on free ports, and saves screenshots (390 x 844 @2x, touch) to docs/qa/client-v2/:
//   practice: serve, a slime dash (real CDP touch swipe), a hit with trail, the POINT banner, results;
//   online: the lobby with the 1V2 diagram (3 clients) and the 2V2 diagram (4 clients), then a 2V2 rally.
// Every child process is killed at the end (also on failure).
//   node apps/client/scripts/shoot.mjs
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const client = path.join(root, 'apps/client');
const out = path.join(root, 'docs/qa/client-v2');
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

async function shot(page, name, settle = 250) {
  await page.evaluate(() => document.fonts.ready);
  await sleep(settle);
  await page.screenshot({ path: path.join(out, `${name}.png`) });
  console.log('saved', name);
}

async function waitFrame(page, pred, arg = null, timeout = 30_000) {
  await page.waitForFunction(pred, arg, { timeout, polling: 30 });
}

/**
 * Practice helper running in the page: steer the local slime under the ball while it is over our phone
 * and swipe up toward the net when it is close. Returns 'hit' when our team touched the ball this call.
 */
function steer() {
  const h = window.__mobop;
  const f = h?.frame();
  const me = h?.localPlayer();
  const r = h?.court()?.rects[0];
  if (!f || !me || !r || f.phase !== 'rally') return 'wait';
  const over = f.ball.x >= r.x && f.ball.x <= r.x + r.w;
  if (!over || f.ball.vy <= 0) return 'wait';
  const dx = f.ball.x - me.x;
  const dy = f.ball.y - me.y;
  if (Math.hypot(dx, dy) < 40 && me.onGround) {
    // a soft, mostly upward hit keeps the ball (and its trail) over this phone for the screenshot
    h.swipe(120, -800);
    return 'swung';
  }
  if (Math.abs(dx + 3) > 6 && me.onGround && dy < -40) h.swipe(Math.sign(dx + 3) * Math.min(900, 200 + Math.abs(dx) * 14), 0);
  return 'moving';
}

async function practice(browser) {
  const ctx = await browser.newContext(phone);
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(globalThis.BASE + '/?practice=1');
  await p.getByTestId('screen-game').waitFor();
  await sleep(1200);
  await shot(p, 'v2-01-practice-countdown');
  // Serve: rally phase while the ball still hangs at the serve point.
  await waitFrame(p, () => {
    const f = window.__mobop?.frame();
    return f && f.phase === 'rally' && f.ball.vx === 0 && f.ball.vy === 0;
  });
  await shot(p, 'v2-02-practice-serve', 150);

  // Slime dash with a REAL touch swipe (CDP), from the middle of the screen to the right.
  const cdp = await ctx.newCDPSession(p);
  const before = await p.evaluate(() => window.__mobop.localPlayer());
  const tp = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await tp('touchStart', 120, 600);
  await tp('touchMove', 160, 600);
  await tp('touchMove', 200, 600);
  await tp('touchEnd');
  await sleep(90);
  await shot(p, 'v2-03-practice-dash', 0);
  await sleep(250);
  const after = await p.evaluate(() => window.__mobop.localPlayer());
  const dashMoved = after && before ? after.x - before.x : null;
  console.log('real-touch dash moved local slime by', dashMoved, 'mm');

  // A hit with trail: steer under the ball, swipe up; screenshot right after our team's touch.
  let hitShot = false;
  for (let i = 0; i < 1200 && !hitShot; i++) {
    const before = await p.evaluate(() => window.__mobop.frame()?.touches);
    const r = await p.evaluate(steer);
    if (r === 'swung') {
      await sleep(40);
      const f = await p.evaluate(() => window.__mobop.frame());
      if (f && f.touches.team === 0 && f.touches.count > 0 && (before?.team !== 0 || before.count < f.touches.count)) {
        await shot(p, 'v2-04-practice-hit-trail', 0);
        await sleep(160);
        await shot(p, 'v2-05-practice-after-hit', 0);
        hitShot = true;
      }
    }
    await sleep(25);
  }
  console.log('hit shot', hitShot);
  await waitFrame(p, () => window.__mobop?.frame()?.phase === 'point', null, 90_000);
  await sleep(350);
  await shot(p, 'v2-06-practice-point', 0);
  await ctx.close();

  // Results: lose (idle player, first to 1)
  const ctxL = await browser.newContext(phone);
  const l = await ctxL.newPage();
  await l.goto(globalThis.BASE + '/?practice=1&to=1');
  await l.getByTestId('screen-results-lose').waitFor({ timeout: 90_000 });
  await shot(l, 'v2-07-results-lose');
  await ctxL.close();
  return { errors, dashMoved, hitShot };
}

async function joinRoom(browser, code, serverPort, name) {
  const ctx = await browser.newContext(phone);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error(`[${name}]`, e.message));
  await page.goto(`${globalThis.BASE}/?join=${code}&server=${encodeURIComponent(`http://127.0.0.1:${serverPort}`)}`);
  await page.getByTestId('btn-join').click();
  await page.getByTestId('name-input').fill(name);
  await page.getByTestId('btn-name-ok').click();
  await page.getByTestId('screen-lobby').waitFor();
  return { ctx, page };
}

async function online(browser, serverPort) {
  const ctxA = await browser.newContext(phone);
  const a = await ctxA.newPage();
  a.on('pageerror', (e) => console.error('[A]', e.message));
  await a.goto(`${globalThis.BASE}/?server=${encodeURIComponent(`http://127.0.0.1:${serverPort}`)}`);
  await a.getByTestId('btn-play').click();
  await a.getByTestId('btn-create').click();
  await a.getByTestId('name-input').fill('Mia');
  await a.getByTestId('btn-name-ok').click();
  await a.getByTestId('screen-lobby').waitFor();
  const code = (await a.getByTestId('code-tiles').innerText()).replace(/\s+/g, '');
  console.log('room', code);
  const b = await joinRoom(browser, code, serverPort, 'Leo');
  const c = await joinRoom(browser, code, serverPort, 'Ava');
  await sleep(1500); // toasts gone, devices measured
  await shot(a, 'v2-08-lobby-1v2-host');
  await shot(c.page, 'v2-09-lobby-1v2-phone3');
  const d = await joinRoom(browser, code, serverPort, 'Kai');
  await sleep(1500);
  await shot(a, 'v2-10-lobby-2v2-host');
  await shot(d.page, 'v2-11-lobby-2v2-phone4');

  // 2V2 rally: everyone ready, host starts, everyone placed.
  const pages = [a, b.page, c.page, d.page];
  for (const p of pages) await p.getByTestId('btn-ready').click();
  await a.getByTestId('btn-start').click({ timeout: 10_000 });
  for (const p of pages) await p.getByTestId('screen-arrange').waitFor();
  await shot(pages[1], 'v2-12-arrange-phone2');
  for (const p of pages) await p.getByTestId('btn-placed').click();
  for (const p of pages) await p.getByTestId('screen-game').waitFor();
  await sleep(4800);
  for (let i = 0; i < 4; i++) await shot(pages[i], `v2-13-online-2v2-phone${i + 1}`, 0);
  for (const x of [ctxA, b.ctx, c.ctx, d.ctx]) await x.close();
}

async function main() {
  const serverPort = await freePort();
  const webPort = await freePort();
  const vite = path.join(root, 'node_modules/vite/bin/vite.js');
  const tsx = path.join(root, 'node_modules/tsx/dist/cli.mjs');

  await run([vite, 'build'], { cwd: client, env: { ...process.env, VITE_SERVER_URL: `http://127.0.0.1:${serverPort}` } });
  await start([tsx, 'apps/server/src/main.ts'], { cwd: root, env: { ...process.env, PORT: String(serverPort) } }, 'listening');
  await start([vite, 'preview', '--port', String(webPort), '--strictPort', '--host', '127.0.0.1'], { cwd: client }, String(webPort));
  globalThis.BASE = `http://127.0.0.1:${webPort}`;

  const browser = await launchChromium();
  try {
    const r = await practice(browser);
    console.log('PRACTICE', JSON.stringify(r));
    await online(browser, serverPort);
    if (r.errors.length) throw new Error('page errors: ' + r.errors.join('; '));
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
