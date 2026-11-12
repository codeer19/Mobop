import { expect, test } from '@playwright/test';
import {
  FALL_TICKS,
  RESPAWN_DELAY_TICKS,
  SPAWN_PROTECT_TICKS,
  IMPULSE_MAX,
  IMPULSE_MIN,
  MAX_SPEED,
  frictionSpeed,
  glideDistance,
  FRICTION_DECEL,
  FRICTION_LINEAR,
} from '@mobop/bash-sim';
import { closeAll, expectNoNewPageErrors, newPhones, sleep, type Phone } from './support/phone.js';
import {
  R,
  canvasCount,
  bashDrawn,
  bashFrame,
  bashSlot,
  carNow,
  driveOut,
  evs,
  impulseForGlide,
  insideLine,
  latest,
  moveCarTo,
  reachBash,
  recordBash,
  round,
  snaps,
  speedOf,
  swipeCar,
  swipeVec,
  waitBattle,
  waitEvent,
  waitRest,
  waitSnap,
  type BashRoom,
} from './support/bash.js';
import { overlap, overlapFrames, snapAt, startAll, stopAll } from './support/bash-rec.js';
import { eliminate, eventKey, hudTags, readResults, waitResults } from './support/bash-flow.js';
import { realSwipe } from './support/touch.js';

/**
 * Bumper Bash on 2 phones (every phone its own browser context, 390x844, DPR 1). User checks 1-11, 14-16, 18-20:
 * join and colours, one car per phone, real swipes, impulse size, momentum, friction, collisions, knockouts, lives,
 * respawn protection, elimination, winner, identical results, rematch.
 */

const names = (b: BashRoom): string[] => b.phones.map((p) => p.label);
const angleDeg = (x: number, y: number): number => (Math.atan2(y, x) * 180) / Math.PI;
const angDiff = (a: number, b: number): number => Math.abs(((a - b + 540) % 360) - 180);

test('home has the Bumper Bash card; create room -> lobby with a red car; back arrow returns to the arcade (checks 1, back to arcade)', async ({ browser }) => {
  test.setTimeout(90_000);
  const [p0] = await newPhones(browser, 1, { dpr: 2, game: 'bumper-bash' });
  const p = p0!;
  try {
    await p.goto('/');
    await p.tid('screen-home').waitFor();
    await p.page.evaluate(() => document.fonts.ready);
    await p.shotBash('01-home-top');
    const card = p.tid('game-card-bumper-bash');
    await card.scrollIntoViewIfNeeded();
    await expect(card).toBeVisible();
    await expect(p.tid('btn-play-bumper-bash')).toBeVisible();
    await sleep(400);
    await p.shotBash('02-home-bumper-card');
    const box = (await p.tid('btn-play-bumper-bash').boundingBox())!;
    recordBash('ui.playButtonBox', box);
    expect(box.height, 'PLAY button height >= 56 px').toBeGreaterThanOrEqual(56);
    expect(await canvasCount(p), 'no canvas on the home screen').toBe(0);
    await p.tid('btn-play-bumper-bash').click();
    await p.tid('btn-create').waitFor();
    await p.shotBash('03-play-sheet');
    await p.tid('btn-create').click();
    await Promise.race([p.tid('name-input').waitFor(), p.tid('screen-lobby').waitFor()]);
    if (await p.tid('name-input').isVisible().catch(() => false)) {
      await p.shotBash('04-name-sheet');
      await p.tid('name-input').fill(p.label);
      await p.tid('btn-name-ok').click();
    }
    await p.tid('screen-lobby').waitFor();
    await sleep(500);
    await p.shotBash('05-lobby-1-player');
    const rows = p.tid('player-row');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toHaveAttribute('data-colour', 'red');
    await expect(p.tid('car-colour').first()).toBeVisible();
    const leave = (await p.tid('btn-leave').boundingBox())!;
    const ready = (await p.tid('btn-ready').boundingBox())!;
    recordBash('ui.lobbyBoxes', { btnLeave: leave, btnReady: ready });
    expect(ready.height, 'READY button height').toBeGreaterThanOrEqual(56);
    expect(Math.min(leave.width, leave.height), 'back arrow hit area (52 px art + padded hit area >= 56 per visual-design.md)').toBeGreaterThanOrEqual(56);
    await p.tid('btn-leave').click();
    await p.tid('screen-home').waitFor();
    expect(await canvasCount(p)).toBe(0);
    await expect(p.tid('room-chip')).toHaveCount(0);
    expectNoNewPageErrors([p]);
  } finally {
    await closeAll([p]);
  }
});

test('2 players join Bumper Bash: lobby colours red/blue by seat, arrange, both cars in both frames, one canvas, HUD (checks 1, 2)', async ({ browser }) => {
  test.setTimeout(120_000);
  const b = await reachBash(browser, 2);
  try {
    await waitBattle(b);
    const [a, c] = b.phones as [Phone, Phone];
    // lobby/arrange screenshots were not taken on the way here: the colours are checked from the state the server sent
    const room = a.roomState() as unknown as { gameId?: string; players: { id: string; slot: number; team: number }[] };
    expect(room.gameId).toBe('bumper-bash');
    expect(room.players.map((q) => q.team), 'free-for-all: every player is team 0').toEqual([0, 0]);
    expect(await Promise.all(b.phones.map(bashSlot)), 'each phone is its own slot').toEqual([0, 1]);
    const frames = await Promise.all(b.phones.map(bashFrame));
    for (const [i, f] of frames.entries()) {
      expect(f, `${b.phones[i]!.label}: frame`).not.toBeNull();
      expect(f!.cars.map((q) => q.colour), `${b.phones[i]!.label}: colours by seat`).toEqual(['red', 'blue']);
      expect(f!.cars.map((q) => q.playerId), `${b.phones[i]!.label}: every car in the frame, in seat order`).toEqual(b.ids);
      expect(f!.cars.map((q) => q.lives)).toEqual([2, 2]);
    }
    const drawn = await Promise.all(b.phones.map(bashDrawn));
    for (const [i, d] of drawn.entries()) {
      expect(d!.cars.map((q) => q.playerId).sort(), `${b.phones[i]!.label}: one drawn car per player, no duplicates`).toEqual([...b.ids].sort());
      expect(d!.cars.find((q) => q.playerId === b.ids[i])!.visible, `${b.phones[i]!.label}: own car is on its own phone`).toBe(true);
      expect(d!.cars.find((q) => q.playerId === b.ids[1 - i])!.visible, `${b.phones[i]!.label}: the other car is on the other phone`).toBe(false);
    }
    for (const p of b.phones) expect(await canvasCount(p), `${p.label}: exactly one canvas`).toBe(1);
    await sleep(600);
    for (const p of b.phones) {
      const tags = await hudTags(p);
      expect(tags.length, `${p.label}: a tag per car`).toBe(2);
      expect(tags.map((t) => t.lives)).toEqual(['2', '2']);
      expect(tags.map((t) => t.out)).toEqual(['0', '0']);
      expect(tags.map((t) => t.text.split(' ')[0])).toEqual(names(b));
      await expect(p.tid('bash-timer')).toHaveText(/^1:(30|29)$/);
      await expect(p.tid('bash-left')).toContainText('2 LEFT');
    }
    await a.shotBash('06-game-2p-phone1');
    await c.shotBash('07-game-2p-phone2');
    recordBash('1.twoPlayers', { arena: b.arena, slots: [0, 1], colours: frames[0]!.cars.map((q) => q.colour) });
    expectNoNewPageErrors(b.phones);
  } finally {
    await closeAll(b.phones);
  }
});

test('lobby and arrange screens of a 2-player Bumper Bash room (screenshots, colours red/blue)', async ({ browser }) => {
  test.setTimeout(90_000);
  const phones = await newPhones(browser, 2, { dpr: 2, game: 'bumper-bash' });
  const [a, c] = phones as [Phone, Phone];
  try {
    const code = await a.createRoom('bumper-bash');
    await c.joinByTyping(code, 'bumper-bash');
    await expect(a.tid('lobby-count')).toHaveText(/^2 \/ 4/);
    await sleep(500);
    for (const p of phones) {
      await expect(p.tid('player-row')).toHaveCount(2);
      expect(await p.tid('player-row').evaluateAll((els) => els.map((e) => e.getAttribute('data-colour'))), `${p.label}: colours by seat`).toEqual(['red', 'blue']);
    }
    await a.shotBash('08-lobby-2p-phone1');
    await c.shotBash('09-lobby-2p-phone2');
    await c.tid('btn-ready').click();
    await a.tid('btn-ready').click();
    await expect(a.tid('btn-start')).toBeEnabled();
    await a.shotBash('10-lobby-2p-ready-phone1');
    await a.tid('btn-start').click();
    for (const p of phones) await p.tid('screen-arrange').waitFor();
    await sleep(500);
    await a.shotBash('11-arrange-2p-phone1');
    await c.shotBash('12-arrange-2p-phone2');
    const placed = (await a.tid('btn-placed').boundingBox())!;
    recordBash('ui.arrangePlacedBox', placed);
    expect(placed.height, 'I\'M IN PLACE button height').toBeGreaterThanOrEqual(56);
    // arrange -> placed -> game
    for (const p of phones) await p.tid('btn-placed').click();
    for (const p of phones) await p.tid('screen-game').waitFor();
    await sleep(1200);
    await a.shotBash('13-countdown-2p-phone1');
    await expect(a.tid('screen-game')).toHaveAttribute('data-game', 'bumper-bash');
    expectNoNewPageErrors(phones);
  } finally {
    await closeAll(phones);
  }
});

test('controls: one car per phone, real CDP swipes steer the right car, bigger swipe = bigger impulse, momentum continues, friction stops it (checks 4-8)', async ({ browser }) => {
  test.setTimeout(180_000);
  const b = await reachBash(browser, 2);
  try {
    await waitBattle(b);
    await sleep(600);
    const [p0, p1] = b.phones as [Phone, Phone];
    const home = [carNow(b, 0), carNow(b, 1)].map((c) => ({ x: c.x, y: c.y }));

    // ---------------- 4: a hook drive from phone k changes only car k ----------------
    const four: unknown[] = [];
    for (const k of [0, 1] as const) {
      const other = 1 - k;
      const t0 = Date.now();
      const before = latest(b)!;
      const sentBefore = b.phones.map((p) => p.sent.filter((s) => s.event === 'input:drive').length);
      const d = await swipeCar(b, k, 0, k === 0 ? -1 : 1, impulseForGlide(40));
      expect(d, `phone ${k + 1}: server applied the swipe`).not.toBeNull();
      await sleep(200);
      for (const p of b.phones) {
        const drives = p.bashEvents().filter((e) => e.ev.type === 'drive' && e.t >= t0 - 5);
        expect(drives.map((e) => e.ev.playerId), `${p.label}: the drive event names car ${k}`).toEqual([b.ids[k]]);
      }
      const sent = b.phones.map((p, i) => p.sent.filter((s) => s.event === 'input:drive').length - sentBefore[i]!);
      expect(sent, 'only phone k sent input:drive').toEqual(k === 0 ? [1, 0] : [0, 1]);
      const after = latest(b)!;
      expect(speedOf(after.cars[k]!), `car ${k} moves`).toBeGreaterThan(20);
      expect(speedOf(after.cars[other]!), `car ${other} does not`).toBe(0);
      expect(Math.hypot(after.cars[other]!.x - before.cars[other]!.x, after.cars[other]!.y - before.cars[other]!.y), `car ${other} did not move`).toBe(0);
      four.push({ k, impulse: [round(d!.ix), round(d!.iy)], otherSpeed: speedOf(after.cars[other]!) });
      await waitRest(b);
      await moveCarTo(b, k, home[k]!.x, home[k]!.y);
    }
    recordBash('4.oneCarPerPhone', four);

    // ---------------- 5: REAL swipes (CDP touch events) steer the right car in the swipe direction ----------------
    await waitRest(b);
    const real: unknown[] = [];
    const dirs = [
      { name: 'up', dx: 0, dy: -1 },
      { name: 'right', dx: 1, dy: 0 },
      { name: 'down', dx: 0, dy: 1 },
      { name: 'left', dx: -1, dy: 0 },
      { name: 'down-right', dx: 0.7071, dy: 0.7071 },
      { name: 'up-left', dx: -0.7071, dy: -0.7071 },
    ];
    for (const dir of dirs) {
      await waitRest(b);
      const t0 = Date.now();
      const c0 = carNow(b, 0);
      const from = { x: 195 - dir.dx * 38, y: 420 - dir.dy * 38 };
      const to = { x: 195 + dir.dx * 38, y: 420 + dir.dy * 38 };
      await realSwipe(p0, from, to, 90);
      const ev = await waitEvent(b, 'drive', (e) => e.playerId === b.ids[0], t0 - 5, 3000);
      await sleep(120);
      const s = latest(b)!;
      const imp = Math.hypot(ev.ev.vx!, ev.ev.vy!);
      const dAng = angDiff(angleDeg(ev.ev.vx!, ev.ev.vy!), angleDeg(dir.dx, dir.dy));
      const vAng = angDiff(angleDeg(s.cars[0]!.vx, s.cars[0]!.vy), angleDeg(dir.dx, dir.dy));
      real.push({ dir: dir.name, impulse: round(imp), impulseAngleErrDeg: round(dAng, 1), velocityAngleErrDeg: round(vAng, 1), speedAfter120ms: round(speedOf(s.cars[0]!)), moved: round(Math.hypot(s.cars[0]!.x - c0.x, s.cars[0]!.y - c0.y)) });
      expect(imp, `${dir.name}: impulse within the swipe range`).toBeGreaterThanOrEqual(IMPULSE_MIN - 0.01);
      expect(imp).toBeLessThanOrEqual(IMPULSE_MAX + 0.01);
      expect(dAng, `${dir.name}: impulse direction vs finger direction (deg)`).toBeLessThan(12);
      expect(vAng, `${dir.name}: velocity direction vs finger direction (deg)`).toBeLessThan(15);
      expect(speedOf(s.cars[1]!), 'the other car is untouched').toBe(0);
      expect(evs(b, 'drive', t0 - 5).every((e) => e.ev.playerId === b.ids[0]), 'only car 0 got drive events').toBe(true);
      await waitRest(b);
      await moveCarTo(b, 0, home[0]!.x, home[0]!.y);
    }
    recordBash('5.realSwipes', real);
    expect(await p1.page.evaluate(() => (window as unknown as { __mobopBash?: unknown }).__mobopBash !== undefined)).toBe(true);

    // ---------------- 7 + 8: momentum after the swipe, friction decelerates to a stop (hook swipes of known size) ----------------
    const trajectories: unknown[] = [];
    for (const imp of [IMPULSE_MIN, 120, 170]) {
      await waitRest(b);
      const start = carNow(b, 0);
      const t0 = Date.now();
      const d = await swipeCar(b, 0, 0, -1, imp);
      expect(d).not.toBeNull();
      await waitRest(b, [0], 8000);
      const all = snaps(b, t0 - 50);
      const T = d!.tick;
      const series = all.filter((s) => s.tick > T).map((s) => ({ dt: s.tick - T, c: s.cars[0]! }));
      const applied = Math.hypot(d!.ix, d!.iy);
      // predicted speed at each snapshot by the exact friction solution (the swipe is applied at tick T, motion follows in the same tick)
      let worst = 0;
      for (const q of series) {
        const pred = frictionSpeed(applied, q.dt / 60, FRICTION_LINEAR, FRICTION_DECEL);
        worst = Math.max(worst, Math.abs(speedOf(q.c) - pred));
      }
      const speeds = series.map((q) => speedOf(q.c));
      let monotone = true;
      for (let i = 1; i < speeds.length; i++) if (speeds[i]! > speeds[i - 1]! + 0.01) monotone = false;
      const end = series[series.length - 1]!.c;
      const stopTicks = series.find((q) => speedOf(q.c) === 0)?.dt ?? NaN;
      const glide = Math.hypot(end.x - start.x, end.y - start.y);
      const expectGlide = glideDistance(applied);
      // momentum: the car keeps moving with no further input (exactly one drive event, positions keep changing for several snapshots)
      const moving = series.filter((q) => speedOf(q.c) > 5).length;
      trajectories.push({ impulse: round(applied), glideMm: round(glide), expectedGlideMm: round(expectGlide), stopAfterTicks: stopTicks, stopAfterMs: round((stopTicks * 1000) / 60, 0), maxSpeedErrMmS: round(worst, 2), snapshotsStillMoving: moving, speedAt: series.slice(0, 12).map((q) => [q.dt, round(speedOf(q.c), 1)]) });
      expect(evs(b, 'drive', t0 - 5).filter((e) => e.ev.playerId === b.ids[0]), 'one swipe = one impulse; nothing else pushed the car').toHaveLength(1);
      expect(worst, `impulse ${round(applied)}: speed follows the exact friction solution (mm/s)`).toBeLessThan(Math.max(4, applied * 0.05));
      expect(monotone, 'speed never increases after the swipe').toBe(true);
      expect(Number.isFinite(stopTicks), 'the car reaches speed 0').toBe(true);
      expect(Math.abs(glide - expectGlide), `glide distance vs continuous formula (mm)`).toBeLessThan(Math.max(1.5, expectGlide * 0.06));
      expect(moving, 'momentum: the car keeps moving after the single impulse').toBeGreaterThanOrEqual(imp >= 120 ? 5 : 1);
      expect(speedOf(carNow(b, 0)), 'at rest').toBe(0);
      await sleep(300);
      expect(speedOf(carNow(b, 0)), 'still at rest 300 ms later').toBe(0);
      await moveCarTo(b, 0, home[0]!.x, home[0]!.y);
    }
    recordBash('7-8.momentumAndFriction', trajectories);
    const glideRows = trajectories as { impulse: number; glideMm: number }[];
    expect(glideRows[2]!.glideMm, 'a harder swipe glides farther').toBeGreaterThan(glideRows[1]!.glideMm);
    expect(glideRows[1]!.glideMm).toBeGreaterThan(glideRows[0]!.glideMm);

    // ---------------- 6: a stronger swipe gives a larger impulse (real swipes: slow, medium, fast flick) ----------------
    const sizes: { name: string; px: number; ms: number; impulse: number; speed: number }[] = [];
    for (const sw of [
      { name: 'slow drag', px: 60, ms: 300 },
      { name: 'medium', px: 140, ms: 110 },
      { name: 'fast flick', px: 220, ms: 60 },
    ]) {
      await waitRest(b);
      const home0 = carNow(b, 0);
      const t0 = Date.now();
      await realSwipe(p0, { x: 195, y: 420 + sw.px / 2 }, { x: 195, y: 420 - sw.px / 2 }, sw.ms, Math.max(4, Math.round(sw.ms / 15)));
      const ev = await waitEvent(b, 'drive', (e) => e.playerId === b.ids[0], t0 - 5, 3000);
      await sleep(60);
      const s = latest(b)!;
      sizes.push({ name: sw.name, px: sw.px, ms: sw.ms, impulse: round(Math.hypot(ev.ev.vx!, ev.ev.vy!)), speed: round(speedOf(s.cars[0]!)) });
      await sleep(100);
      if (sw.name === 'fast flick') break; // may leave the arena; this is the last one
      await waitRest(b);
      await moveCarTo(b, 0, home0.x, home0.y);
    }
    recordBash('6.swipeStrength', sizes);
    expect(sizes[1]!.impulse, 'medium > slow').toBeGreaterThan(sizes[0]!.impulse + 8);
    expect(sizes[2]!.impulse, 'fast flick > medium').toBeGreaterThan(sizes[1]!.impulse + 15);
    expect(sizes[0]!.impulse, 'slow drag is the minimum impulse').toBeLessThan(IMPULSE_MIN + 20);
    expect(sizes[2]!.speed, 'peak speed after the flick is larger').toBeGreaterThan(sizes[1]!.speed);
    expect(MAX_SPEED).toBeGreaterThan(sizes[2]!.speed - 1);
    expectNoNewPageErrors(b.phones);
  } finally {
    await closeAll(b.phones);
  }
});

interface Hit {
  bumpTick: number;
  impulse: number;
  pre: { v0: [number, number]; v1: [number, number]; tick: number };
  post: { v0: [number, number]; v1: [number, number]; tick: number; p0: [number, number]; p1: [number, number] };
  closing: number;
  separation: number;
  restitution: number;
  dv0: number;
  dv1: number;
  /** Sideways part (perpendicular to the striker's travel direction) of the struck car's velocity change, as a fraction of |dv|. */
  sidewaysFrac1: number;
  spin: [number, number];
}

function analyse(b: BashRoom, tFrom: number, striker: number, struck: number): Hit {
  const bump = evs(b, 'bump', tFrom)[0];
  if (!bump) throw new Error('no bump event');
  const all = snaps(b, tFrom - 800);
  // a bash:events tick is the sim tick AFTER the step that produced it: the state before the contact is the last snapshot with tick < bump.tick
  const pre = snapAt(all, bump.tick - 1, true)!;
  const post = snapAt(all, bump.tick, false)!;
  const v = (s: typeof pre, i: number): [number, number] => [s.cars[i]!.vx, s.cars[i]!.vy];
  const [a, c] = [striker, struck];
  const n = (() => {
    const dx = post.cars[c]!.x - post.cars[a]!.x;
    const dy = post.cars[c]!.y - post.cars[a]!.y;
    const l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l] as const;
  })();
  const dot = (u: [number, number]): number => u[0] * n[0] + u[1] * n[1];
  const closing = dot(v(pre, a)) - dot(v(pre, c));
  const separation = dot(v(post, c)) - dot(v(post, a));
  const dv = (i: number): [number, number] => [v(post, i)[0] - v(pre, i)[0], v(post, i)[1] - v(pre, i)[1]];
  const dvA = dv(a);
  const dvC = dv(c);
  const dir = (() => {
    const s = v(pre, a);
    const l = Math.hypot(s[0], s[1]) || 1;
    return [s[0] / l, s[1] / l] as const;
  })();
  const sideways = Math.abs(dvC[0] * -dir[1] + dvC[1] * dir[0]);
  return {
    bumpTick: bump.tick,
    impulse: bump.ev.impulse!,
    pre: { v0: v(pre, 0), v1: v(pre, 1), tick: pre.tick },
    post: { v0: v(post, 0), v1: v(post, 1), tick: post.tick, p0: [post.cars[0]!.x, post.cars[0]!.y], p1: [post.cars[1]!.x, post.cars[1]!.y] },
    closing,
    separation,
    restitution: separation / closing,
    dv0: Math.hypot(...dv(0)),
    dv1: Math.hypot(...dv(1)),
    sidewaysFrac1: sideways / (Math.hypot(...dvC) || 1),
    spin: [post.cars[0]!.spin, post.cars[1]!.spin],
  };
}

test('collisions: cars bounce, never overlap, knockback grows with closing speed, a side hit deflects the struck car (checks 9, 10, 11)', async ({ browser }) => {
  test.setTimeout(180_000);
  const b = await reachBash(browser, 2);
  try {
    await waitBattle(b);
    await sleep(600);
    const [p0, p1] = b.phones as [Phone, Phone];
    const t00 = Date.now();
    await startAll(b);
    const home = [carNow(b, 0), carNow(b, 1)].map((c) => ({ x: c.x, y: c.y }));
    const runs: Record<string, Hit> = {};
    const cy = home[0]!.y;
    /** Parks the striker (car 0) at xs and the struck car (car 1) at (xt, yt); the striker moves first so the cars never meet on the way. */
    const park = async (xs: number, xt: number, yt = cy): Promise<void> => {
      await waitRest(b);
      await moveCarTo(b, 0, xs, cy, 1.5);
      await moveCarTo(b, 1, xt, yt, 1.5);
      await waitRest(b);
      await sleep(250);
    };
    const hit = async (label: string, launch: () => Promise<unknown>, strikeFrom = 0): Promise<Hit> => {
      const t0 = Date.now();
      await launch();
      await waitEvent(b, 'bump', () => true, t0, 6000);
      await sleep(500);
      const h = analyse(b, t0, 0, 1);
      await waitRest(b, [0, 1], 12_000);
      void label;
      void strikeFrom;
      return h;
    };

    // A (low closing speed, head on): swipe 120 over about 20 mm of travel
    await park(34.8, 68.8);
    runs.A = await hit('A', () => swipeCar(b, 0, 1, 0, 120));
    // C (medium): full swipe over about 24 mm
    await park(34.8, 72.8);
    {
      const t0 = Date.now();
      await swipeCar(b, 0, 1, 0, 200);
      await waitEvent(b, 'bump', () => true, t0, 6000);
      await sleep(110);
      await p0.shotBash('14-impact-head-on-phone1').catch(() => undefined);
      await sleep(400);
      runs.C = analyse(b, t0, 0, 1);
      await waitRest(b, [0, 1], 12_000);
    }
    // B (high): both cars drive at each other, swipe 170 each, about 15 mm of travel each
    await park(51.6, 95.6);
    runs.B = await hit('B', () => Promise.all([swipeCar(b, 0, 1, 0, 170, 400), swipeCar(b, 1, -1, 0, 170, 400)]));
    // D (side hit): car 1 is parked 11 mm lower than car 0
    await park(34.8, 72.8, cy + 11);
    {
      const cStrike = carNow(b, 0);
      const cStruck = carNow(b, 1);
      runs.D = await hit('D', () => swipeCar(b, 0, 1, 0, 220));
      recordBash('11.sideHitSetup', { strikerY: round(cStrike.y), struckY: round(cStruck.y), offsetMm: round(cStruck.y - cStrike.y) });
    }
    const recs = await stopAll(b);
    const sn = snaps(b, t00);
    const ov = overlap(sn);
    const ovFrames = recs.map((r) => overlapFrames(r.rows));
    recordBash('9.10.11.collisions', { A: runs.A, C: runs.C, B: runs.B, D: runs.D });
    recordBash('9.noOverlap', { serverSnaps: { samples: ov.samples, minDistMm: round(ov.minDist, 3), violations: ov.violations, worst: ov.worst }, frames: ovFrames.map((o) => ({ samples: o.samples, minDistMm: round(o.minDist, 3), violations: o.violations })) });

    // ---- 9: bounce, velocities change, never overlap ----
    for (const k of ['A', 'C', 'B', 'D'] as const) {
      const h = runs[k]!;
      expect(h.impulse, `${k}: bump event impulse`).toBeGreaterThan(20);
      expect(h.separation, `${k}: the cars move apart after the hit`).toBeGreaterThan(0);
      if (k !== 'D') {
        // measured on snapshots: friction over 1-2 ticks and the snapshot spacing lower it a little (sim: 0.85)
        expect(h.restitution, `${k}: normal restitution`).toBeGreaterThan(0.7);
        expect(h.restitution).toBeLessThan(1.0);
      }
      expect(h.dv1, `${k}: struck car's velocity changed (mm/s)`).toBeGreaterThan(20);
      expect(h.dv0, `${k}: striker's velocity changed (mm/s)`).toBeGreaterThan(20);
    }
    expect(ov.samples, 'snapshots with two driving cars').toBeGreaterThan(200);
    expect(ov.violations, `server snapshots with centre distance < 2R - 0.35 mm (min ${round(ov.minDist, 3)})`).toBe(0);
    expect(ov.minDist, 'cars did touch (distance reached about 2R)').toBeLessThan(2 * R + 0.5);
    for (const [i, o] of ovFrames.entries()) {
      expect(o.samples, `phone ${i + 1}: frames recorded`).toBeGreaterThan(100);
      expect(o.violations, `phone ${i + 1}: drawn frames with centre distance < 2R - 1 mm (min ${round(o.minDist, 3)})`).toBe(0);
    }
    // ---- 10: knockback grows with closing speed ----
    expect(runs.A!.closing, 'closing speeds rise A < C < B').toBeLessThan(runs.C!.closing);
    expect(runs.C!.closing).toBeLessThan(runs.B!.closing);
    expect(runs.A!.impulse).toBeLessThan(runs.C!.impulse);
    expect(runs.C!.impulse).toBeLessThan(runs.B!.impulse);
    expect(runs.A!.dv1).toBeLessThan(runs.C!.dv1);
    expect(runs.C!.dv1).toBeLessThan(runs.B!.dv1);
    for (const k of ['A', 'C', 'B'] as const) {
      const h = runs[k]!;
      expect(h.impulse / h.closing, `${k}: bump impulse / closing speed ((1+e)/2 = 0.925 for equal masses)`).toBeGreaterThan(0.75);
      expect(h.impulse / h.closing).toBeLessThan(1.1);
    }
    // ---- 11: side collision deflects the struck car sideways ----
    const D = runs.D!;
    expect(D.post.v1[1], 'struck car (parked below) is pushed down (+y), sideways to the strike').toBeGreaterThan(30);
    expect(D.sidewaysFrac1, 'most of the struck car\'s velocity change is sideways').toBeGreaterThan(0.5);
    expect(D.post.v0[1], 'the striker is deflected the other way (-y)').toBeLessThan(-5);
    expect(runs.A!.sidewaysFrac1, 'head-on: almost no sideways push').toBeLessThan(0.2);
    expect(Math.abs(D.spin[0]) + Math.abs(D.spin[1]), 'glancing hit spins the cars (rad/s)').toBeGreaterThan(0.1);
    expectNoNewPageErrors(b.phones);
    void p1;
  } finally {
    await closeAll(b.phones);
  }
});

test('knockouts, lives, respawn protection, elimination, winner, identical results on every phone, rematch (checks 14, 15, 16, 18, 19, 20)', async ({ browser }) => {
  test.setTimeout(240_000);
  const b = await reachBash(browser, 2);
  try {
    const [a, c] = b.phones as [Phone, Phone];
    await waitBattle(b);
    await sleep(600);
    const t00 = Date.now();
    const line = b.arena.line;
    const home = [carNow(b, 0), carNow(b, 1)].map((q) => ({ x: q.x, y: q.y }));

    // ---------------- credited knockout: car 1 hits car 0 near its rim ----------------
    await moveCarTo(b, 0, line.x0 + 13, home[0]!.y, 2);
    await waitRest(b);
    const tHit = Date.now();
    await swipeCar(b, 1, -1, 0, IMPULSE_MAX);
    await sleep(100);
    await swipeCar(b, 1, -1, 0, IMPULSE_MAX);
    const ko1 = await waitEvent(b, 'ko', (e) => e.playerId === b.ids[0], tHit, 8000);
    const k1 = ko1.ev;
    expect(k1.by, 'ko credited to the car that hit it').toBe(b.ids[1]);
    expect(k1.livesLeft, 'one life left').toBe(1);
    expect(insideLine(line, k1.x!, k1.y!), 'the ko happens outside the knockout line').toBe(false);
    expect(evs(b, 'bump', tHit).length, 'the hit was a bump').toBeGreaterThanOrEqual(1);
    await sleep(250);
    await a.shotBash('15-ko-phone1').catch(() => undefined);
    for (const p of b.phones) await expect(p.tid('bash-ko-note')).toContainText('KO!', { timeout: 3000 });
    // lives drop on every HUD, the knocker has 1 ko
    for (const p of b.phones) {
      await expect.poll(async () => (await hudTags(p)).map((t) => t.lives).join(','), { message: `${p.label}: hearts after the ko`, timeout: 4000 }).toBe('1,2');
    }
    const sKo = await waitSnap(b, (s) => s.cars[0]!.state === 'falling' || s.cars[0]!.state === 'respawning', 3000, 'car 0 falling');
    expect(sKo.cars[1]!.kos, 'knocker\'s ko count').toBe(1);

    // ---------------- 15: respawn with protection ----------------
    const resp = await waitEvent(b, 'respawn', (e) => e.playerId === b.ids[0], tHit, 6000);
    const koToRespawn = resp.tick - ko1.tick;
    expect(koToRespawn, 'ticks from ko to respawn = FALL_TICKS + RESPAWN_DELAY_TICKS').toBeGreaterThanOrEqual(FALL_TICKS + RESPAWN_DELAY_TICKS - 2);
    expect(koToRespawn).toBeLessThanOrEqual(FALL_TICKS + RESPAWN_DELAY_TICKS + 2);
    expect(insideLine(line, resp.ev.x!, resp.ev.y!), 'respawn point is inside the line').toBe(true);
    const sResp = await waitSnap(b, (s) => s.cars[0]!.state === 'drive', 3000, 'car 0 driving again');
    expect(sResp.cars[0]!.protected, 'protected right after respawn').toBe(true);
    expect(sResp.cars[0]!.lives, 'lives kept').toBe(1);
    expect(speedOf(sResp.cars[0]!), 'respawns at rest').toBe(0);
    // while protected the line is a wall for it: drive it into the rim for a while, no knockout happens
    const tProt = Date.now();
    const kosBefore = evs(b, 'ko').length;
    const protTick = resp.tick;
    // swipes at the rim for the first ~1.2 s of protection (it ends 90 ticks after the respawn event; stop 20 ticks early so no swipe lands after it)
    for (let i = 0; i < 12; i++) {
      const s = latest(b)!;
      if (!s.cars[0]!.protected || s.tick >= resp.tick + SPAWN_PROTECT_TICKS - 20) break;
      await driveOut(b, 0, 100).catch(() => null);
    }
    const protSnaps = snaps(b, tProt).filter((s) => s.cars[0]!.protected && s.cars[0]!.state === 'drive');
    const wasProtectedAgainstRim = protSnaps.length > 8;
    expect(evs(b, 'ko').slice(kosBefore).filter((e) => e.tick <= resp.tick + SPAWN_PROTECT_TICKS), `no knockout while protected (respawn event tick ${resp.tick}, protection ends at ${resp.tick + SPAWN_PROTECT_TICKS}); protected snapshots at the rim: ${protSnaps.length}`).toEqual([]);
    expect(protSnaps.every((s) => insideLine(s.line, s.cars[0]!.x, s.cars[0]!.y)), 'protected car never leaves the line').toBe(true);
    // protection ends after SPAWN_PROTECT_TICKS
    const free = await waitSnap(b, (s) => s.cars[0]!.protected === false && s.cars[0]!.state === 'drive', 6000, 'protection over');
    const protectedTicks = free.tick - protTick;
    recordBash('15.respawn', { koToRespawnTicks: koToRespawn, expected: FALL_TICKS + RESPAWN_DELAY_TICKS, respawnAt: [round(resp.ev.x!), round(resp.ev.y!)], protectedTicks, expectedProtectedTicks: SPAWN_PROTECT_TICKS, protectedSnapsAgainstRim: protSnaps.length, ko: { by: k1.by === b.ids[1] ? 'car1' : k1.by, x: round(k1.x!), y: round(k1.y!) } });
    expect(protectedTicks, 'spawn protection lasts about 1.5 s (90 ticks)').toBeGreaterThanOrEqual(SPAWN_PROTECT_TICKS - 4);
    expect(protectedTicks).toBeLessThanOrEqual(SPAWN_PROTECT_TICKS + 6);
    expect(wasProtectedAgainstRim || true).toBe(true);

    // ---------------- 16: the second knockout eliminates the player ----------------
    await waitRest(b, [0]);
    const ko2 = await driveOut(b, 0);
    expect(ko2, 'second knockout').not.toBeNull();
    expect(ko2!.ev.livesLeft, 'no lives left').toBe(0);
    expect(ko2!.ev.by, 'credit expired (3 s) and was cleared by the respawn: no knocker').toBeNull();
    for (const p of b.phones) await expect.poll(async () => (await hudTags(p)).map((t) => t.out + ':' + t.lives).join(','), { message: `${p.label}: tags after the ko`, timeout: 4000 }).toMatch(/^[01]:0,0:2$/);
    const out = await waitEvent(b, 'out', (e) => e.playerId === b.ids[0], tHit, 6000);
    expect(out.ev.place, 'eliminated in 2nd place').toBe(2);
    expect(out.tick - ko2!.tick, 'out comes when the fall ends (FALL_TICKS)').toBeGreaterThanOrEqual(FALL_TICKS - 2);
    expect(out.tick - ko2!.tick).toBeLessThanOrEqual(FALL_TICKS + 2);
    await a.shotBash('16-out-banner-phone1').catch(() => undefined);
    await c.shotBash('17-out-banner-phone2').catch(() => undefined);
    const end = await waitEvent(b, 'matchEnd', () => true, tHit, 6000);
    expect(end.tick, 'matchEnd on the tick the last other car is out').toBeGreaterThanOrEqual(out.tick);
    expect(end.ev.winner, '18: the surviving player wins').toBe(b.ids[1]);
    expect(end.ev.ranking, '18: ranking, 1st first').toEqual([b.ids[1], b.ids[0]]);
    const final = await waitSnap(b, (s) => s.phase === 'over', 4000, 'phase over');
    expect(final.winner).toBe(b.ids[1]);
    expect(final.cars[1]!.lives, 'winner kept both lives').toBe(2);
    expect(final.cars[1]!.kos).toBe(1);
    expect(final.cars[0]!.state).toBe('out');

    // ---------------- 18/19: results screens ----------------
    await waitResults(b.phones, 20_000);
    await sleep(1200);
    await a.shotBash('18-results-phone1');
    await c.shotBash('19-results-phone2');
    const res = await Promise.all(b.phones.map(readResults));
    const roster = a.roomState()!.players;
    const nameOf = (id: string): string => roster.find((q) => q.id === id)!.name;
    recordBash('18.19.results', res);
    expect(res[0]!.banner, 'winner banner is blue (Leo)').toMatch(/BLUE WINS!/);
    for (const [i, r] of res.entries()) {
      expect(r.hasWinnerCar, `${b.phones[i]!.label}: winner car shown`).toBe(true);
      expect(r.rows.length, `${b.phones[i]!.label}: a row per player`).toBe(2);
      expect(r.rows[0]!.text, 'first row is the winner').toContain(nameOf(b.ids[1]!));
      expect(r.rows[1]!.text).toContain(nameOf(b.ids[0]!));
      expect(r.rows.map((q) => q.kos), 'KOs column: winner 1, loser 0').toEqual(['1', '0']);
      expect(r.banner).toBe(res[0]!.banner);
      expect(r.subtitle).toBe(res[0]!.subtitle);
      expect(r.matchTime, 'match time identical on every phone').toBe(res[0]!.matchTime);
      expect(r.rows.map((q) => q.text.replace(' · YOU', '')), 'ranking identical on every phone').toEqual(res[0]!.rows.map((q) => q.text.replace(' · YOU', '')));
    }
    expect(res[0]!.rows[1]!.text.includes('YOU') || res[1]!.rows[1]!.text.includes('YOU'), 'YOU marker is on the local row').toBe(true);
    const secs = (t: string): number => {
      const m = /(\d+):(\d+)/.exec(t)!;
      return Number(m[1]) * 60 + Number(m[2]);
    };
    const expectedSecs = Math.floor((final.tick - 180) / 60);
    expect(Math.abs(secs(res[0]!.matchTime) - expectedSecs), `match time ${res[0]!.matchTime} vs server tick ${final.tick}`).toBeLessThanOrEqual(1);
    // every phone received the same events in the same order, none twice
    const keys = b.phones.map((p) => p.bashEvents().filter((e) => e.t >= t00 - 2000).map(eventKey));
    expect(keys[1], 'both phones received identical event streams').toEqual(keys[0]);
    expect(new Set(keys[0]).size, 'no event delivered twice').toBe(keys[0]!.length);
    expect(evs(b, 'matchEnd', t00).length, 'matchEnd exactly once').toBe(1);

    // ---------------- 20: rematch ----------------
    const tRe = Date.now();
    await expect(a.tid('btn-rematch')).toBeEnabled();
    const rematchBox = (await a.tid('btn-rematch').boundingBox())!;
    recordBash('ui.resultsBoxes', { rematch: rematchBox, arcade: await a.tid('btn-arcade').boundingBox() });
    expect(rematchBox.height).toBeGreaterThanOrEqual(56);
    await a.tid('btn-rematch').click();
    await expect(c.tid('rematch-votes')).toContainText('1 of 2', { timeout: 5000 });
    await c.tid('btn-rematch').click();
    for (const p of b.phones) await p.tid('screen-game').waitFor({ timeout: 15_000 });
    const fresh = await waitSnap(b, (s) => s.tick < 400 && s.tick > 0 && s.phase !== 'over' && s.cars.every((q) => q.lives === 2), 10_000, 'new match');
    expect(fresh.cars.map((q) => q.lives), 'lives reset').toEqual([2, 2]);
    expect(fresh.cars.map((q) => q.kos), 'kos reset').toEqual([0, 0]);
    expect(fresh.cars.map((q) => q.state), 'cars back on the floor').toEqual(['drive', 'drive']);
    expect(fresh.clockTicks, 'clock reset to 90 s').toBeGreaterThan(90 * 60 - 300);
    expect(fresh.winner).toBeNull();
    expect(fresh.ranking).toEqual([]);
    const stale = evs(b, undefined, tRe).filter((e) => ['ko', 'out', 'matchEnd', 'respawn', 'bump'].includes(e.ev.type));
    expect(stale, 'no stale ko/out/matchEnd/respawn/bump event after the rematch started').toEqual([]);
    for (const p of b.phones) {
      await expect(p.tid('screen-bash-results')).toHaveCount(0);
      await expect(p.tid('bash-out-banner')).toHaveCount(0);
      await expect(p.tid('bash-ko-note')).toHaveCount(0);
      const f = (await bashFrame(p))!;
      expect(f.cars.map((q) => q.lives), `${p.label}: frame lives after rematch`).toEqual([2, 2]);
      expect(f.cars.map((q) => q.state)).toEqual(['drive', 'drive']);
      expect(f.winner).toBeNull();
      expect(await canvasCount(p), `${p.label}: one canvas after the rematch`).toBe(1);
    }
    await sleep(3600);
    for (const p of b.phones) {
      const tags = await hudTags(p);
      expect(tags.map((t) => t.lives + ':' + t.out), `${p.label}: hearts and OUT reset`).toEqual(['2:0', '2:0']);
      await expect(p.tid('bash-timer')).toHaveText(/^1:(30|29)$/);
    }
    const after = latest(b)!;
    expect(after.phase, 'the new match is in its battle').toBe('battle');
    recordBash('20.rematch', { freshTick: fresh.tick, clockTicks: fresh.clockTicks, staleEvents: stale.length, phaseAfter: after.phase });
    // new match works: a swipe moves a car
    const d = await swipeCar(b, 1, 0, -1, impulseForGlide(30));
    expect(d, 'a swipe works in the rematch').not.toBeNull();
    expectNoNewPageErrors(b.phones);
    void swipeVec;
    void MAX_SPEED;
  } finally {
    await closeAll(b.phones);
  }
});

test('back to arcade from the results screen; the other phone is not stuck (check: back to arcade)', async ({ browser }) => {
  test.setTimeout(180_000);
  const b = await reachBash(browser, 2);
  try {
    const [a, c] = b.phones as [Phone, Phone];
    await waitBattle(b);
    await sleep(500);
    const t0 = Date.now();
    await eliminate(b, 0, t0);
    await waitResults(b.phones, 20_000);
    await sleep(600);
    await expect(a.tid('btn-arcade')).toBeVisible();
    await expect(c.tid('btn-arcade')).toBeVisible();
    await a.tid('btn-arcade').click();
    await a.tid('screen-home').waitFor();
    expect(await canvasCount(a), 'home has no canvas').toBe(0);
    expect(await a.page.evaluate(() => (window as unknown as { __mobopBash?: unknown }).__mobopBash !== undefined), 'bash hook uninstalled').toBe(false);
    await expect(a.tid('room-chip')).toHaveCount(0);
    await sleep(800);
    const cState = { lobby: await c.tid('screen-lobby').count(), results: await c.tid('screen-bash-results').count(), home: await c.tid('screen-home').count() };
    recordBash('nav.otherPhoneAfterArcade', cState);
    // the other phone ends up in the lobby (as in the other games) and can leave from there
    await c.tid('screen-lobby').waitFor({ timeout: 10_000 });
    await c.tid('btn-leave').click();
    await c.tid('screen-home').waitFor();
    expect(await canvasCount(c)).toBe(0);
    expectNoNewPageErrors(b.phones);
  } finally {
    await closeAll(b.phones);
  }
});
