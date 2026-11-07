// Visual self-check: builds the client, starts the game server and `vite preview` on free ports,
// drives two phones (390 x 844 @2x, touch) through menu -> lobby -> arrange -> game, plays practice
// mode to a point and to results, and saves screenshots to docs/qa/client-v1/. Every child process
// is killed at the end (also on failure).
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

async function main() {
  const serverPort = await freePort();
  const webPort = await freePort();
  const vite = path.join(root, 'node_modules/vite/bin/vite.js');
  const tsx = path.join(root, 'node_modules/tsx/dist/cli.mjs');

  await run([vite, 'build'], { cwd: client, env: { ...process.env, VITE_SERVER_URL: `http://127.0.0.1:${serverPort}` } });
  await start([tsx, 'apps/server/src/main.ts'], { cwd: root, env: { ...process.env, PORT: String(serverPort) } }, 'listening');
  await start([vite, 'preview', '--port', String(webPort), '--strictPort', '--host', '127.0.0.1'], { cwd: client }, String(webPort));
  const base = `http://127.0.0.1:${webPort}`;

  const browser = await launchChromium();
  try {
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
    // "Leo joined the room!" toast is still up: it must sit above the button, clear of the ROOM header.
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
