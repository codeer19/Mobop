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

//
// v2.1 movement evidence (impulse swipes, team-side movement, smaller slimes) into docs/qa/client-v2.1/:
//   node apps/client/scripts/shoot.mjs --v2.1
//   practice: idle slime, mid-air after a real upward touch swipe, after a horizontal glide, a tap that
//   does nothing; online 2V2: a coral slime standing on its teammate's phone (+ the edge marker on its own).
//
// Arcade + Ghost Chase into docs/qa/client-chase/ (debug-hook build; an in-page autopilot keeps the ghost alive):
//   node apps/client/scripts/shoot.mjs --chase
//   home (+ scrolled, 360 x 800), play sheet, 4-phone lobby / arrange / countdown / run (1x), 2-phone (1x)
//   mid-jump, mid-slide, overhead obstacle, edge seam, game over (+ a vote), solo practice jump and game over.
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const client = path.join(root, 'apps/client');
const V21 = process.argv.includes('--v2.1');
const CHASE = process.argv.includes('--chase');
const BASH = process.argv.includes('--bash');
const out = path.join(root, BASH ? 'docs/qa/client-bash' : CHASE ? 'docs/qa/client-chase' : V21 ? 'docs/qa/client-v2.1' : 'docs/qa/client-v2');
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

/** Samples the local slime every ~16 ms for `ms` (in the page). */
async function track(page, ms) {
  return page.evaluate(async (dur) => {
    const out = [];
    const t0 = performance.now();
    while (performance.now() - t0 < dur) {
      const me = window.__mobop.localPlayer();
      const d = window.__mobop.drawnLocal();
      if (me) out.push({ t: Math.round(performance.now() - t0), x: me.x, y: me.y, vy: me.vy, onGround: me.onGround, dx: d?.x ?? null, dy: d?.y ?? null });
      await new Promise((r) => requestAnimationFrame(r));
    }
    return out;
  }, ms);
}

async function practiceV21(browser) {
  const ctx = await browser.newContext(phone);
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(globalThis.BASE + '/?practice=1');
  await p.getByTestId('screen-game').waitFor();
  // serve hold: rally phase, ball hanging, slimes on their spots
  await waitFrame(p, () => {
    const f = window.__mobop?.frame();
    return f && f.phase === 'rally' && f.ball.vx === 0 && f.ball.vy === 0;
  });
  await shot(p, 'v21-01-practice-idle', 120);
  const report = { errors };
  const cdp = await ctx.newCDPSession(p);
  const tp = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });

  // a tap does nothing
  const t0 = await p.evaluate(() => window.__mobop.localPlayer());
  await tp('touchStart', 200, 560);
  await sleep(60);
  await tp('touchEnd');
  await sleep(250);
  const t1 = await p.evaluate(() => window.__mobop.localPlayer());
  report.tap = { dxMm: +(t1.x - t0.x).toFixed(3), dyMm: +(t1.y - t0.y).toFixed(3) };

  // real upward touch swipe: ~38 mm up in ~50 ms, screenshot near the apex
  if (process.argv.includes('--debug')) {
    await p.evaluate(() => {
      window.__ptr = [];
      for (const t of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
        window.addEventListener(t, (e) => window.__ptr.push(`${t}:${Math.round(e.clientY)}@${Math.round(e.timeStamp)}`), true);
      }
    });
  }
  const before = await p.evaluate(() => window.__mobop.localPlayer());
  // CDP round trips are slow in headless (~170 ms each), so the events are queued without waiting:
  // the page then sees one quick flick, as from a real finger
  await Promise.all([tp('touchStart', 150, 700), tp('touchMove', 150, 630), tp('touchMove', 150, 560), tp('touchMove', 150, 490), tp('touchEnd')]);
  const trackP = track(p, 1300);
  await sleep(330);
  await shot(p, 'v21-02-practice-midair', 0);
  const path1 = await trackP;
  report.jumpTrace = path1.filter((_, i) => i % 6 === 0).map((s) => `${s.t}:${s.y.toFixed(1)}${s.onGround ? 'g' : 'a'}`).join(' ');
  report.phaseAfterJump = await p.evaluate(() => window.__mobop.frame()?.phase);
  if (process.argv.includes('--debug')) {
    await p.evaluate(() => window.__mobop.swipe(0, -900));
    const hk = await track(p, 600);
    report.ptr = await p.evaluate(() => window.__ptr);
    report.hookJumpTrace = hk.filter((_, i) => i % 4 === 0).map((s) => `${s.t}:${s.y.toFixed(1)}${s.onGround ? 'g' : 'a'}`).join(' ');
  }
  const air = path1.filter((s) => !s.onGround);
  report.jump = {
    startY: before.y,
    apexAboveStartMm: +(before.y - Math.min(...path1.map((s) => s.y))).toFixed(1),
    airtimeMsApprox: air.length ? air[air.length - 1].t - air[0].t + 16 : 0,
    landed: path1[path1.length - 1].onGround,
  };

  // real horizontal touch swipe left: ~11 mm in ~35 ms; the slime glides and settles (coral side is
  // only ~50 mm wide in practice, so a gentle push)
  await sleep(300);
  const g0 = await p.evaluate(() => window.__mobop.localPlayer());
  await Promise.all([tp('touchStart', 250, 700), tp('touchMove', 220, 700), tp('touchMove', 190, 701), tp('touchEnd')]);
  const trackG = track(p, 700);
  await sleep(520);
  await shot(p, 'v21-03-practice-after-glide', 0);
  const path2 = await trackG;
  report.glide = {
    movedMm: +(path2[path2.length - 1].x - g0.x).toFixed(1),
    maxVerticalMotionMm: +Math.max(...path2.map((s) => Math.abs(s.y - g0.y))).toFixed(3),
    allOnGround: path2.every((s) => s.onGround),
    settledAtMs: (() => {
      const end = path2[path2.length - 1].x;
      const s = path2.find((q) => Math.abs(q.x - end) < 0.05);
      return s ? s.t : null;
    })(),
  };
  await ctx.close();
  return report;
}

async function onlineV21(browser, serverPort) {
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
  const others = [];
  for (const n of ['Leo', 'Ava', 'Kai']) others.push(await joinRoom(browser, code, serverPort, n));
  const pages = [a, ...others.map((o) => o.page)];
  await sleep(1200);
  for (const p of pages) await p.getByTestId('btn-ready').click();
  await a.getByTestId('btn-start').click({ timeout: 10_000 });
  for (const p of pages) await p.getByTestId('screen-arrange').waitFor();
  for (const p of pages) await p.getByTestId('btn-placed').click();
  for (const p of pages) await p.getByTestId('screen-game').waitFor();
  // which page shows which phone (slot order = court rects)
  for (const p of pages) await waitFrame(p, () => !!window.__mobop?.court() && !!window.__mobop?.localPlayer(), null, 30_000);
  const info = await Promise.all(
    pages.map((p) =>
      p.evaluate(() => {
        const h = window.__mobop;
        const me = h?.localPlayer();
        const rects = h?.court()?.rects ?? [];
        return { slot: rects.findIndex((r) => r.playerId === me?.id), id: me?.id };
      }),
    ),
  );
  const bySlot = [];
  info.forEach((x, i) => (bySlot[x.slot] = pages[i]));
  const phone1 = bySlot[0];
  const phone2 = bySlot[1];
  await waitFrame(phone1, () => window.__mobop?.frame()?.phase === 'rally', null, 30_000);
  // coral slime of phone 1 pushes right a few times (swipes 100 ms apart) onto phone 2
  for (let i = 0; i < 4; i++) {
    await phone1.evaluate(() => window.__mobop.swipe(900, 0));
    await sleep(100);
  }
  await sleep(250);
  const where = await phone1.evaluate(() => {
    const h = window.__mobop;
    const me = h.localPlayer();
    const r = h.court().rects;
    return { x: me.x, y: me.y, phone2: { x: r[1].x, w: r[1].w }, netX: h.court().netX };
  });
  await Promise.all([shot(phone2, 'v21-04-online-2v2-phone2-teammate-visit', 0), shot(phone1, 'v21-05-online-2v2-phone1-edge-marker', 0)]);
  for (const x of [ctxA, ...others.map((o) => o.ctx)]) await x.close();
  return where;
}

// ---------------------------------------------------------------- Ghost Chase + arcade (--chase)
//   node apps/client/scripts/shoot.mjs --chase   -> docs/qa/client-chase/

async function newPhone(browser, serverPort, name, path = '/', ctxOpts = {}) {
  const ctx = await browser.newContext({ ...phone, ...ctxOpts });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error(`[${name}]`, e.message));
  const sep = path.includes('?') ? '&' : '?';
  await page.goto(`${globalThis.BASE}${path}${sep}server=${encodeURIComponent(`http://127.0.0.1:${serverPort}`)}`);
  return { ctx, page };
}

async function chaseRoom(browser, serverPort, names, ctxOpts = {}) {
  const host = await newPhone(browser, serverPort, names[0], '/', ctxOpts);
  await host.page.getByTestId('btn-play-ghost-chase').click();
  await host.page.getByTestId('btn-create').click();
  await host.page.getByTestId('name-input').fill(names[0]);
  await host.page.getByTestId('btn-name-ok').click();
  await host.page.getByTestId('screen-lobby').waitFor();
  const code = (await host.page.getByTestId('code-tiles').innerText()).replace(/\s+/g, '');
  const others = [];
  for (const n of names.slice(1)) {
    const p = await newPhone(browser, serverPort, n, `/?join=${code}`, ctxOpts);
    await p.page.getByTestId('btn-join').click();
    await p.page.getByTestId('name-input').fill(n);
    await p.page.getByTestId('btn-name-ok').click();
    await p.page.getByTestId('screen-lobby').waitFor();
    others.push(p);
  }
  return { code, phones: [host, ...others] };
}

/** In-page autopilot: the phone in control jumps / slides for the obstacle ahead. Stop with clearInterval(window.__autopilot). */
function autopilotInPage() {
  const tick = () => {
    const h = window.__mobopChase;
    const f = h?.frame();
    const t = h?.track();
    // every phone sends (the server only counts the phone in control; the drawn frame is ~100 ms behind it)
    if (!f || !t || f.phase !== 'run') return;
    const g = f.ghost;
    const ahead = f.obstacles.find((o) => o.x > g.x - 2 && o.x - g.x < 45);
    if (!ahead || !g.onGround || g.state === 'crash') return;
    // one action per obstacle (a tap during a slide jumps, so a slide may still be cut short for a ground one)
    if (window.__lastFor === ahead.id && performance.now() - window.__lastAt < 350) return;
    const ground = ['tombstone', 'crate', 'pumpkin', 'tree', 'mushroom'].includes(ahead.kind);
    // online the drawn frame is ~100 ms behind the server (plus latency): act that much earlier
    const d = ahead.x - g.x - (h.track().rects.length > 1 ? f.speed * 0.13 : 0);
    if (ground && d < 15 + f.speed * 0.12) {
      window.__lastFor = ahead.id;
      window.__lastAt = performance.now();
      h.jump();
      window.__apSent = (window.__apSent ?? 0) + 1;
    }
    if (!ground && d < 19 + f.speed * 0.12 && g.state !== 'slide') {
      window.__lastFor = ahead.id;
      window.__lastAt = performance.now();
      h.slide();
    }
  };
  // on every animation frame (the scene draws on the same cadence) and on a timer as a fallback
  const raf = () => {
    tick();
    window.__autopilotRaf = requestAnimationFrame(raf);
  };
  raf();
  window.__autopilot = setInterval(tick, 16);
}

async function chaseShots(browser, serverPort) {
  const report = {};
  // home + both play sheets
  const solo = await newPhone(browser, serverPort, 'solo');
  await solo.page.getByTestId('screen-home').waitFor();
  await shot(solo.page, 'chase-01-home');
  await solo.page.evaluate(() => document.querySelector('[data-testid="home-scroll"]')?.scrollTo(0, 300));
  await sleep(400);
  await shot(solo.page, 'chase-01b-home-scrolled');
  await solo.page.evaluate(() => document.querySelector('[data-testid="home-scroll"]')?.scrollTo(0, 0));
  await sleep(300);
  await solo.page.getByTestId('btn-play-ghost-chase').click();
  await solo.page.getByTestId('sheet-play').waitFor();
  await shot(solo.page, 'chase-02-play-sheet-ghost-chase', 400);
  await solo.ctx.close();
  const small = await browser.newContext({ ...phone, viewport: { width: 360, height: 800 } });
  const sp = await small.newPage();
  await sp.goto(`${globalThis.BASE}/?server=${encodeURIComponent(`http://127.0.0.1:${serverPort}`)}`);
  await sp.getByTestId('screen-home').waitFor();
  await shot(sp, 'chase-03-home-360x800');
  report.homeScrollable = await sp.evaluate(() => {
    const el = document.querySelector('[data-testid="home-scroll"]');
    return el ? el.scrollHeight > el.clientHeight : null;
  });
  await small.close();

  // 4 phones: lobby + arrange (approved arrange mock shows 4)
  const four = await chaseRoom(browser, serverPort, ['Mia', 'Leo', 'Sami', 'Ava'], { deviceScaleFactor: 1 }); // 1x: four software-WebGL pages at 2x starve the CPU (snapshots stall)
  await sleep(1500);
  await shot(four.phones[0].page, 'chase-04-lobby-4-host');
  await shot(four.phones[1].page, 'chase-05-lobby-4-phone2');
  for (const p of four.phones) await p.page.getByTestId('btn-ready').click();
  await four.phones[0].page.getByTestId('btn-start').click({ timeout: 10_000 });
  for (const p of four.phones) await p.page.getByTestId('screen-arrange').waitFor();
  await shot(four.phones[1].page, 'chase-06-arrange-4-phone2');
  for (const p of four.phones) await p.page.getByTestId('btn-placed').click();
  for (const p of four.phones) await p.page.getByTestId('screen-game').waitFor();
  const four0 = four.phones.map((p) => p.page);
  for (const p of four0) await p.evaluate(autopilotInPage);
  await sleep(1200);
  for (let i = 0; i < 4; i++) await shot(four0[i], `chase-07-countdown-4-phone${i + 1}`, 0);
  // the run (or its crash): one row of 4 phones, all captured at once
  await waitFrame(four0[0], () => window.__mobopChase?.frame()?.phase === 'run', null, 30_000);
  await sleep(700);
  await Promise.all(four0.map((p, i) => shot(p, `chase-08-run-4-phone${i + 1}`, 0)));
  report.fourDrawn = await Promise.all(four0.map((p) => p.evaluate(() => ({ phase: window.__mobopChase.frame()?.phase, dist: window.__mobopChase.frame()?.distance, slot: window.__mobopChase.localSlot(), d: window.__mobopChase.drawn(), f: window.__mobopChase.frame()?.activeSlot }))));
  for (const p of four.phones) await p.ctx.close();

  // 2 phones: jump, slide, game over
  const two = await chaseRoom(browser, serverPort, ['Mia', 'Leo'], { deviceScaleFactor: 1 }); // 1x: quick captures for mid-jump / mid-slide
  const pages = two.phones.map((p) => p.page);
  await sleep(1200);
  for (const p of pages) await p.getByTestId('btn-ready').click();
  await pages[0].getByTestId('btn-start').click({ timeout: 10_000 });
  for (const p of pages) await p.getByTestId('screen-arrange').waitFor();
  await shot(pages[0], 'chase-09-arrange-2-phone1');
  for (const p of pages) await p.getByTestId('btn-placed').click();
  for (const p of pages) await p.getByTestId('screen-game').waitFor();
  await waitFrame(pages[0], () => window.__mobopChase?.frame()?.phase === 'run', null, 20_000);
  const slots = await Promise.all(pages.map((p) => p.evaluate(() => window.__mobopChase.localSlot())));
  const activePage = async () => {
    const a = await pages[0].evaluate(() => window.__mobopChase.frame()?.activeSlot);
    return pages[slots.indexOf(a)] ?? pages[0];
  };
  // keep the ghost alive: jump / slide for every obstacle ahead (a simple autopilot in each page)
  for (const p of pages) await p.evaluate(autopilotInPage);
  report.slots = slots;
  // Waits (in the page, every animation frame) until the ghost is drawn well inside this phone with nothing
  // close ahead, so a jump / slide happens on screen; then fires it through the scene (local prediction).
  const actOnScreen = (page, action) =>
    page.evaluate(
      (action) =>
        new Promise((resolve) => {
          const t0 = performance.now();
          const k = () => {
            const h = window.__mobopChase;
            const f = h?.frame();
            const t = h?.track();
            const dr = h?.drawn();
            const r = t?.rects[h.localSlot()];
            const ok =
              f && r && dr?.visible && f.phase === 'run' && f.activeSlot === h.localSlot() && f.ghost.onGround && f.ghost.state === 'run' &&
              dr.ghostX > r.x + 12 && dr.ghostX < r.x + r.w - 34 && !f.obstacles.some((o) => o.x > f.ghost.x - 8 && o.x - f.ghost.x < 64);
            if (ok || performance.now() - t0 > 3500) {
              if (ok) (action === 'jump' ? h.jump : h.slide)();
              resolve(!!ok);
            } else requestAnimationFrame(k);
          };
          k();
        }),
      action,
    );
  const onScreen = async (action, name, ms) => {
    for (let tries = 0; tries < 6; tries++) {
      for (const p of pages) {
        const ok = await Promise.race([actOnScreen(p, action), sleep(4000).then(() => false)]);
        if (ok) {
          await sleep(ms);
          await Promise.all(pages.map((q, i) => shot(q, `${name}-phone${i + 1}`, 0)));
          return Promise.all(pages.map((q) => q.evaluate(() => window.__mobopChase.drawn())));
        }
      }
    }
    return null;
  };
  report.drawnAtJump = await onScreen('jump', 'chase-10-midjump', 140);
  await sleep(600);
  report.drawnAtSlide = await onScreen('slide', 'chase-11-midslide', 120);
  // an overhead obstacle on screen (hang lines up to the top), on whichever phone shows it
  const OVER = ['branch', 'bat', 'web', 'beam', 'garland'];
  for (let i = 0; i < 1500; i++) {
    const hit = await pages[0].evaluate((over) => {
      const h = window.__mobopChase;
      const f = h?.frame();
      const t = h?.track();
      if (!f || !t || f.phase !== 'run') return null;
      const o = f.obstacles.find((x) => over.includes(x.kind) && x.x > f.ghost.x + 10);
      if (!o) return null;
      const w = ((o.x % t.length) + t.length) % t.length;
      const r = t.rects.findIndex((q) => w > q.x + 12 && w < q.x + q.w - 12);
      return r >= 0 ? { slot: r, kind: o.kind } : null;
    }, OVER);
    if (hit) {
      const p = pages[slots.indexOf(hit.slot)];
      if (p) {
        await shot(p, `chase-11b-overhead-${hit.kind}`, 0);
        report.overhead = hit;
        break;
      }
    }
    await sleep(40);
  }
  // ghost under the seam between the phones: both phones draw it (waited for in phone 1, every frame)
  const seamOk = await Promise.race([
    pages[0].evaluate(
      () =>
        new Promise((resolve) => {
          const k = () => {
            const h = window.__mobopChase;
            const dr = h?.drawn();
            const r = h?.track()?.rects[h.localSlot()];
            if (dr?.visible && r && dr.ghostX > r.x + r.w - 14) resolve(true); // capture lag ~100-150 ms
            else requestAnimationFrame(k);
          };
          k();
        }),
    ),
    sleep(30_000).then(() => false),
  ]);
  if (seamOk) {
    await Promise.all(pages.map((p, k) => shot(p, `chase-12-seam-phone${k + 1}`, 0)));
    report.seam = await Promise.all(pages.map((p) => p.evaluate(() => window.__mobopChase.drawn())));
  }
  // let it crash: autopilot off
  for (const p of pages) await p.evaluate(() => (clearInterval(window.__autopilot), cancelAnimationFrame(window.__autopilotRaf)));
  for (const p of pages) await p.getByTestId('screen-chase-over').waitFor({ timeout: 90_000 });
  await sleep(500);
  for (let i = 0; i < 2; i++) await shot(pages[i], `chase-13-game-over-phone${i + 1}`);
  await pages[0].getByTestId('btn-rematch').click();
  await sleep(300);
  await shot(pages[1], 'chase-14-game-over-1-of-2-voted');
  report.overTexts = await Promise.all(pages.map((p) => p.evaluate(() => ({ d: document.querySelector('[data-testid="chase-over-distance"]')?.textContent, phone: document.querySelector('[data-testid="chase-over-phone"]')?.textContent }))));
  await pages[1].getByTestId('btn-arcade').click();
  await pages[1].getByTestId('screen-home').waitFor();
  report.leftCanvasCount = await pages[1].evaluate(() => document.querySelectorAll('canvas').length);
  for (const p of two.phones) await p.ctx.close();

  // solo practice
  const ctxP = await browser.newContext(phone);
  const pp = await ctxP.newPage();
  await pp.goto(globalThis.BASE + '/?practice=chase');
  await pp.getByTestId('screen-game').waitFor();
  await waitFrame(pp, () => window.__mobopChase?.frame()?.phase === 'run', null, 20_000);
  await sleep(400);
  await pp.evaluate(() => window.__mobopChase.jump());
  await sleep(200);
  await shot(pp, 'chase-15-practice-jump', 0);
  await pp.getByTestId('screen-chase-over').waitFor({ timeout: 60_000 });
  await shot(pp, 'chase-16-practice-game-over');
  await ctxP.close();
  return report;
}

// ---------------------------------------------------------------- Bumper Bash (--bash)
//   node apps/client/scripts/shoot.mjs --bash   -> docs/qa/client-bash/
//   home (+ scrolled), play sheet, 4-phone lobby / arrange / countdown, a car crossing a phone edge, an impact,
//   a fall, overtime (server BASH_SECONDS=25), 2-phone overtime and results (+ a vote), solo practice.

async function bashRoom(browser, serverPort, names, ctxOpts = {}) {
  const host = await newPhone(browser, serverPort, names[0], '/', ctxOpts);
  await host.page.getByTestId('btn-play-bumper-bash').click();
  await host.page.getByTestId('btn-create').click();
  await host.page.getByTestId('name-input').fill(names[0]);
  await host.page.getByTestId('btn-name-ok').click();
  await host.page.getByTestId('screen-lobby').waitFor();
  const code = (await host.page.getByTestId('code-tiles').innerText()).replace(/\s+/g, '');
  const others = [];
  for (const n of names.slice(1)) {
    const p = await newPhone(browser, serverPort, n, `/?join=${code}`, ctxOpts);
    await p.page.getByTestId('btn-join').click();
    await p.page.getByTestId('name-input').fill(n);
    await p.page.getByTestId('btn-name-ok').click();
    await p.page.getByTestId('screen-lobby').waitFor();
    others.push(p);
  }
  return { code, phones: [host, ...others] };
}

/** Pages indexed by their arena slot (left to right). */
async function bySlot(pages) {
  const slots = await Promise.all(pages.map((p) => p.evaluate(() => window.__mobopBash?.localSlot() ?? null)));
  const out = [];
  slots.forEach((s, i) => (out[s ?? i] = pages[i]));
  return out;
}

/** Waits in the page (every animation frame) until pred(frame) holds; returns whether it did within ms. */
function waitInPage(page, predSrc, ms) {
  return page.evaluate(
    ({ predSrc, ms }) =>
      new Promise((resolve) => {
        // eslint-disable-next-line no-new-func
        const pred = new Function('f', 'h', `return (${predSrc})(f, h);`);
        const t0 = performance.now();
        const k = () => {
          const h = window.__mobopBash;
          const f = h?.frame();
          if (f && pred(f, h)) resolve(true);
          else if (performance.now() - t0 > ms) resolve(false);
          else requestAnimationFrame(k);
        };
        k();
      }),
    { predSrc, ms },
  );
}

async function bashShots(browser, serverPort) {
  const report = {};
  const solo = await newPhone(browser, serverPort, 'solo');
  await solo.page.getByTestId('screen-home').waitFor();
  await shot(solo.page, 'bash-01-home');
  await solo.page.evaluate(() => document.querySelector('[data-testid="home-scroll"]')?.scrollTo(0, 330));
  await sleep(400);
  await shot(solo.page, 'bash-02-home-scrolled');
  await solo.page.getByTestId('btn-play-bumper-bash').click();
  await solo.page.getByTestId('sheet-play').waitFor();
  await shot(solo.page, 'bash-03-play-sheet', 400);
  await solo.ctx.close();

  // 4 phones (1x: four software-WebGL pages at 2x starve the CPU)
  const four = await bashRoom(browser, serverPort, ['Mia', 'Leo', 'Sami', 'Ava'], { deviceScaleFactor: 1 });
  await sleep(1500);
  for (const p of four.phones.slice(0, 3)) await p.page.getByTestId('btn-ready').click();
  await sleep(500);
  await shot(four.phones[0].page, 'bash-04-lobby-4-host');
  await four.phones[3].page.getByTestId('btn-ready').click();
  await four.phones[0].page.getByTestId('btn-start').click({ timeout: 10_000 });
  for (const p of four.phones) await p.page.getByTestId('screen-arrange').waitFor();
  await shot(four.phones[1].page, 'bash-05-arrange-4-phone2');
  for (const p of four.phones) await p.page.getByTestId('btn-placed').click();
  for (const p of four.phones) await p.page.getByTestId('screen-game').waitFor();
  const pg = await bySlot(four.phones.map((p) => p.page));
  await sleep(900);
  await Promise.all(pg.map((p, i) => shot(p, `bash-06-countdown-4-phone${i + 1}`, 0)));
  await waitInPage(pg[0], "(f) => f.phase === 'battle'", 20_000);
  await sleep(300);

  // a car crossing the edge between phone 1 and 2
  await pg[0].evaluate(() => window.__mobopBash.drive(260, 0));
  const crossed = await waitInPage(pg[0], '(f) => { const c = f.cars[0]; return c && c.x > 70 && c.x < 78 && Math.abs(c.vx) < 20; }', 4000);
  if (crossed) await Promise.all([shot(pg[0], 'bash-07-edge-phone1', 0), shot(pg[1], 'bash-07-edge-phone2', 0)]);
  report.crossed = crossed;
  report.drawnCross = await Promise.all([pg[0], pg[1]].map((p) => p.evaluate(() => window.__mobopBash.drawn()?.cars[0])));

  // an impact: phone 3's car drives into phone 2's car (which waits on phone 2)
  await pg[2].evaluate(() => window.__mobopBash.drive(-500, 0));
  await sleep(90);
  await pg[2].evaluate(() => window.__mobopBash.drive(-500, 0));
  const hit = await waitInPage(pg[1], '(f) => { const a = f.cars[1], b = f.cars[2]; return a && b && Math.hypot(a.x - b.x, a.y - b.y) < 24; }', 5000);
  if (hit) {
    await sleep(60);
    await Promise.all([shot(pg[1], 'bash-08-impact-phone2', 0), shot(pg[2], 'bash-08-impact-phone3', 0)]);
  }
  report.hit = hit;

  // a fall: phone 4's car drives hard over the right rim
  for (let i = 0; i < 3; i++) {
    await pg[3].evaluate(() => window.__mobopBash.drive(500, -60));
    await sleep(100);
  }
  const fell = await waitInPage(pg[3], "(f) => f.cars[3]?.state === 'falling' && f.cars[3].stateTicks > 6", 5000);
  if (fell) await shot(pg[3], 'bash-09-fall-phone4', 0);
  report.fell = fell;
  await sleep(600);
  await shot(pg[3], 'bash-09b-ko-after-phone4', 0);

  // overtime (the server runs with BASH_SECONDS=25)
  const ot = await waitInPage(pg[0], "(f) => f.phase === 'overtime' && f.phaseTicks > 150", 40_000);
  if (ot) await Promise.all(pg.map((p, i) => shot(p, `bash-10-overtime-4-phone${i + 1}`, 0)));
  report.overtime4 = ot;
  for (const p of four.phones) await p.ctx.close();

  // 2 phones: overtime, then phone 2's car drives out twice -> results
  const two = await bashRoom(browser, serverPort, ['Mia', 'Leo'], { deviceScaleFactor: 2 });
  const tp = two.phones.map((p) => p.page);
  await sleep(1200);
  for (const p of tp) await p.getByTestId('btn-ready').click();
  await tp[0].getByTestId('btn-start').click({ timeout: 10_000 });
  for (const p of tp) await p.getByTestId('screen-arrange').waitFor();
  await shot(tp[0], 'bash-11-arrange-2-phone1');
  for (const p of tp) await p.getByTestId('btn-placed').click();
  for (const p of tp) await p.getByTestId('screen-game').waitFor();
  const p2 = await bySlot(tp);
  await waitInPage(p2[0], "(f) => f.phase === 'battle' && f.phaseTicks > 30", 20_000);
  await Promise.all(p2.map((p, i) => shot(p, `bash-12-battle-2-phone${i + 1}`, 0)));
  const ot2 = await waitInPage(p2[0], "(f) => f.phase === 'overtime' && f.phaseTicks > 200", 40_000);
  if (ot2) await Promise.all(p2.map((p, i) => shot(p, `bash-13-overtime-2-phone${i + 1}`, 0)));
  report.overtime2 = ot2;
  for (let k = 0; k < 40; k++) {
    const st = await p2[1].evaluate(() => window.__mobopBash.frame()?.cars[1]?.state ?? null);
    if (st === 'out' || st === null) break;
    if (st === 'drive') await p2[1].evaluate(() => window.__mobopBash.drive(500, 0));
    await sleep(150);
  }
  for (const p of tp) await p.getByTestId('screen-bash-results').waitFor({ timeout: 30_000 });
  await sleep(600);
  await Promise.all(p2.map((p, i) => shot(p, `bash-14-results-phone${i + 1}`, 0)));
  await tp[1].getByTestId('btn-rematch').click();
  await sleep(400);
  await shot(tp[0], 'bash-15-results-1-of-2-voted');
  await tp[0].getByTestId('btn-arcade').click();
  await tp[0].getByTestId('screen-home').waitFor();
  report.leftCanvasCount = await tp[0].evaluate(() => document.querySelectorAll('canvas').length);
  for (const p of two.phones) await p.ctx.close();

  // solo practice
  const ctxP = await browser.newContext(phone);
  const pp = await ctxP.newPage();
  const errors = [];
  pp.on('pageerror', (e) => errors.push(e.message));
  await pp.goto(globalThis.BASE + '/?practice=bash&bots=3');
  await pp.getByTestId('screen-game').waitFor();
  await waitInPage(pp, "(f) => f.phase === 'battle' && f.phaseTicks > 150", 20_000);
  await shot(pp, 'bash-16-practice', 0);
  report.practiceErrors = errors;
  await ctxP.close();
  return report;
}

async function main() {
  const serverPort = await freePort();
  const webPort = await freePort();
  const vite = path.join(root, 'node_modules/vite/bin/vite.js');
  const tsx = path.join(root, 'node_modules/tsx/dist/cli.mjs');

  // --v2.1 drives the online slimes through window.__mobop, which online builds only install with VITE_DEBUG_HOOK=1
  const hook = V21 || CHASE || BASH ? { VITE_DEBUG_HOOK: '1' } : {};
  await run([vite, 'build'], { cwd: client, env: { ...process.env, ...hook, VITE_SERVER_URL: `http://127.0.0.1:${serverPort}` } });
  await start([tsx, 'apps/server/src/main.ts'], { cwd: root, env: { ...process.env, PORT: String(serverPort), ...(BASH ? { BASH_SECONDS: '25' } : {}) } }, 'listening');
  await start([vite, 'preview', '--port', String(webPort), '--strictPort', '--host', '127.0.0.1'], { cwd: client }, String(webPort));
  globalThis.BASE = `http://127.0.0.1:${webPort}`;

  const browser = await launchChromium();
  try {
    if (BASH) {
      const r = await bashShots(browser, serverPort);
      console.log('BASH', JSON.stringify(r));
      return;
    }
    if (CHASE) {
      const r = await chaseShots(browser, serverPort);
      console.log('CHASE', JSON.stringify(r));
      return;
    }
    if (V21) {
      const r = await practiceV21(browser);
      console.log('PRACTICE_V21', JSON.stringify(r));
      const w = await onlineV21(browser, serverPort);
      console.log('ONLINE_V21', JSON.stringify(w));
      if (r.errors.length) throw new Error('page errors: ' + r.errors.join('; '));
      return;
    }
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
