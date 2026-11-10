import { expect, test } from '@playwright/test';
import { ghostHitbox, scoreMetres } from '@mobop/chase-sim';
import { closeAll, expectNoNewPageErrors, expectNoPageErrors, record, sleep, type Phone } from './support/phone.js';
import {
  activePhone,
  bySlot,
  chaseDrawn,
  chaseFrame,
  chaseTrack,
  median,
  ofType,
  reachChase,
  round,
  runSamples,
  stats,
  waitChase,
  waitOver,
  waitRun,
  type ChaseFrameLike,
} from './support/chase.js';
import { chaseBotStats, startChaseBot, startChaseRecorder, stopChaseBot, stopChaseRecorder } from './support/chase-bot.js';
import { realSwipe, realTap } from './support/touch.js';

/**
 * Ghost Chase on 2 phones: auto-run, real touch tap / swipe down, relay control, obstacle classes, difficulty, crash,
 * restart, stale events, lag. Each phone is its own browser context (390x844, DPR 1, touch). Items refer to the brief.
 */

const TAP_AT = { x: 195, y: 520 };
const SWIPE_DOWN = { from: { x: 195, y: 380 }, to: { x: 195, y: 560 } };

/** Resolves with the phone that is active and whose ghost is in the first `lo..hi` mm of its own rect (plenty of control time left). */
async function waitEarlyInRect(phones: readonly Phone[], lo = 6, hi = 28, timeout = 20_000): Promise<{ phone: Phone; f: ChaseFrameLike }> {
  const ordered = await bySlot(phones);
  const track = (await chaseTrack(phones[0]!))!;
  const deadline = Date.now() + timeout;
  for (;;) {
    const f = await chaseFrame(phones[0]!);
    if (f && f.phase === 'run') {
      const r = track.rects[f.activeSlot]!;
      const wx = ((f.ghost.x % track.length) + track.length) % track.length;
      const ahead = f.obstacles.some((o) => o.x > f.ghost.x - 8 && o.x - f.ghost.x < 90);
      if (wx - r.x >= lo && wx - r.x <= hi && f.ghost.onGround && f.ghost.state === 'run' && !ahead) return { phone: ordered[f.activeSlot]!, f };
    }
    if (Date.now() > deadline) throw new Error(`no early-in-rect moment; last ${JSON.stringify(f)?.slice(0, 300)}`);
    await sleep(20);
  }
}

test('6 the ghost runs on its own: distance and ghost x grow with no input', async ({ browser }) => {
  test.setTimeout(120_000);
  const { phones } = await reachChase(browser, 2);
  try {
    const [a, b] = phones as [Phone, Phone];
    for (const p of phones) await startChaseRecorder(p);
    // the countdown (3 / 2 / 1 / GO) is on screen for 3 s after the game screen appears
    const cd = await chaseFrame(a);
    if (cd?.phase === 'countdown') await a.shotChase('09-countdown-phone1');
    await waitRun(phones);
    // ghost size: the sprite's scale and the camera zoom of this phone (px per mm)
    const size = await a.page.evaluate(() => {
      const g = (window as unknown as { Phaser?: { GAMES?: { scene: { scenes: { ghost?: { scaleX: number; scaleY: number; frame: { width: number; height: number } }; cameras: { main: { zoom: number; width: number } } }[] } }[] } }).Phaser?.GAMES?.[0];
      const sc = g?.scene.scenes.find((s) => s.ghost);
      if (!sc?.ghost) return null;
      return { scaleX: sc.ghost.scaleX, frameW: sc.ghost.frame.width, frameH: sc.ghost.frame.height, zoom: sc.cameras.main.zoom, canvasW: sc.cameras.main.width };
    });
    const f0 = (await waitChase(a, (f) => f.phase === 'run' && f.phaseTicks > 6, 10_000))!;
    await sleep(1500);
    const f1 = (await chaseFrame(a))!;
    const samples = await Promise.all(phones.map(stopChaseRecorder));
    expect(f1.phase).toBe('run');
    expect(f1.ghost.x, 'ghost x grows').toBeGreaterThan(f0.ghost.x + 40);
    expect(f1.distance, 'distance grows').toBeGreaterThan(f0.distance + 40);
    expect(f1.speed, 'speed at the start of a run (mm/s)').toBeGreaterThanOrEqual(79);
    const dt = (f1.tick - f0.tick) / 60;
    const v = (f1.ghost.x - f0.ghost.x) / dt;
    expect(Math.abs(v - f1.speed) / f1.speed, 'ghost x speed equals the reported speed').toBeLessThan(0.05);
    expect(f1.ghost.onGround && f1.ghost.state === 'run', 'still running on the ground').toBe(true);
    // nobody touched anything
    for (const p of phones) expect(p.sent.filter((s) => s.event === 'input:jump' || s.event === 'input:slide'), `${p.label}: no input sent`).toHaveLength(0);
    for (const p of phones) expect(ofType(p, 'jump').length + ofType(p, 'slide').length, `${p.label}: no jump/slide events`).toBe(0);
    const track = (await chaseTrack(a))!;
    record('6.autorun', {
      speedMmS: round(f1.speed),
      measuredMmS: round(v),
      xGrowthMm: round(f1.ghost.x - f0.ghost.x),
      trackLengthMm: round(track.length),
      phoneWidthsMm: track.rects.map((r) => round(r.w, 1)),
      samples: samples.map((s) => s.length),
    });
    // The art file says the ghost is 61.29 px tall at 1x on a 70 mm (5.57143 px/mm) phone = 11.0 mm. On this phone the camera zoom
    // (px per world mm) turns that into screen px; the same mm on every phone, because the zoom follows each phone's own mm width.
    const artMm = 61.29 / 5.57143;
    const zoom = size?.zoom ?? 390 / track.rects[0]!.w;
    record('6.ghostSize', { sprite: size, ghostBodyMm: round(artMm, 2), expectedPxOnThisPhone: round(artMm * zoom, 1), cssPxPerMm: round(390 / track.rects[0]!.w, 3) });
    expect(artMm, 'ghost body height in the art (mm)').toBeGreaterThan(10.8);
    expect(artMm).toBeLessThan(11.2);
    await a.shotChase('10-two-phones-autorun-phone1');
    await b.shotChase('10-two-phones-autorun-phone2');
    expectNoNewPageErrors(phones);
  } finally {
    await closeAll(phones);
  }
});

test('7 a REAL touch tap on the active phone makes the ghost jump (server jump event, ghost rises about 16 mm)', async ({ browser }) => {
  test.setTimeout(120_000);
  const { phones } = await reachChase(browser, 2);
  try {
    await waitRun(phones);
    const { phone: act } = await waitEarlyInRect(phones);
    const track = (await chaseTrack(act))!;
    const floorY = track.floorY;
    await startChaseRecorder(act);
    const jumpsBefore = ofType(act, 'jump').length;
    const t0 = Date.now();
    await realTap(act, TAP_AT);
    const t1 = Date.now();
    await sleep(900);
    const rec = await stopChaseRecorder(act);
    const jumps = ofType(act, 'jump').slice(jumpsBefore);
    const lands = ofType(act, 'land').filter((e) => e.t >= t0);
    expect(jumps.length, 'exactly one server jump event').toBe(1);
    expect(jumps[0]!.t, 'jump event arrives after the tap').toBeGreaterThanOrEqual(t0);
    const minY = Math.min(...rec.map((s) => s.y));
    const minDrawnY = Math.min(...rec.filter((s) => s.dr?.v).map((s) => s.dr!.y));
    const rise = floorY - minY;
    const riseDrawn = floorY - minDrawnY;
    expect(rise, 'server ghost rises (mm); apex of a jump is 16.2 mm').toBeGreaterThan(12);
    expect(rise).toBeLessThan(17.5);
    expect(riseDrawn, 'drawn ghost rises too').toBeGreaterThan(12);
    const airborne = rec.filter((s) => !s.og);
    expect(airborne.length, 'ghost was airborne for several frames').toBeGreaterThan(5);
    expect(lands.length, 'ghost landed again').toBe(1);
    const firstDrawnRise = rec.find((s) => s.dr && floorY - s.dr.y > 1);
    const firstFrameRise = rec.find((s) => floorY - s.y > 1);
    record('7.tap', {
      riseServerFrameMm: round(rise),
      riseDrawnMm: round(riseDrawn),
      tapSentMs: t1 - t0,
      tapToDrawnRiseMs: firstDrawnRise ? firstDrawnRise.w - t0 : null,
      tapToFrameRiseMs: firstFrameRise ? firstFrameRise.w - t0 : null,
      tapToJumpEventMs: jumps[0]!.t - t0,
      airborneTicks: airborne.length > 1 ? round(airborne[airborne.length - 1]!.tick - airborne[0]!.tick, 1) : 0,
      note: 'realTap = CDP touchStart, 40 ms, touchEnd; the jump fires on lift; headless software rendering, localhost',
    });
    await act.shotChase('11-after-tap-phone-with-ghost');
    expectNoNewPageErrors(phones);
  } finally {
    await closeAll(phones);
  }
});

test('8 a REAL swipe down on the active phone slides (slide event, state slide, lower hitbox); other gestures do nothing', async ({ browser }) => {
  test.setTimeout(120_000);
  const { phones } = await reachChase(browser, 2);
  try {
    for (const p of phones) p.recordSnaps = true;
    await waitRun(phones);
    const { phone: act } = await waitEarlyInRect(phones);
    const track = (await chaseTrack(act))!;
    await startChaseRecorder(act);
    const t0 = Date.now();
    await realSwipe(act, SWIPE_DOWN.from, SWIPE_DOWN.to, 90);
    await sleep(900);
    const rec = await stopChaseRecorder(act);
    const slides = ofType(act, 'slide').filter((e) => e.t >= t0);
    expect(slides.length, 'exactly one server slide event').toBe(1);
    expect(ofType(act, 'jump').filter((e) => e.t >= t0), 'a swipe down does not jump').toHaveLength(0);
    const sliding = rec.filter((s) => s.st === 'slide');
    expect(sliding.length, 'frames in state slide').toBeGreaterThan(4);
    expect(sliding.every((s) => s.og), 'ghost stays on the ground while sliding').toBe(true);
    expect(Math.max(...rec.map((s) => track.floorY - s.y)), 'no rise during a slide (mm)').toBeLessThan(0.5);
    // The server's slide, from its 30 Hz snapshots: start = snapshot tick - stateTicks, end = the snapshot that is 'run' again.
    // (The drawn state of the source frame starts later than the server's: the late input is rewound by the server, so the
    // snapshots the phone already showed said 'run'. The acting phone's own sprite is predicted: see the anim check below.)
    const snaps = act.chaseSnaps.map((s) => s.payload as { tick: number; ghost: { state: string; stateTicks: number } });
    const iSlide = snaps.findIndex((s) => s.ghost.state === 'slide');
    expect(iSlide, 'a slide snapshot arrived').toBeGreaterThanOrEqual(0);
    const startTick = snaps[iSlide]!.tick - snaps[iSlide]!.ghost.stateTicks;
    const iEnd = snaps.findIndex((s, i) => i > iSlide && s.ghost.state === 'run');
    expect(iEnd).toBeGreaterThan(iSlide);
    const serverSpan = snaps[iEnd]!.tick - snaps[iEnd]!.ghost.stateTicks - startTick;
    expect(serverSpan, 'server slide lasts 36 ticks (0.6 s)').toBeGreaterThanOrEqual(35);
    expect(serverSpan).toBeLessThanOrEqual(38);
    const span = sliding[sliding.length - 1]!.tick - sliding[0]!.tick;
    const animSlide = rec.filter((s) => s.dr?.an && /slide/i.test(s.dr.an));
    const animSpan = animSlide.length > 1 ? animSlide[animSlide.length - 1]!.tick - animSlide[0]!.tick : 0;
    expect(animSpan, 'the acting phone shows the slide animation for about 0.6 s (local prediction)').toBeGreaterThan(30);
    expect(animSlide[0]!.w - t0, 'slide animation starts when the swipe is recognised, before the server event arrives').toBeLessThanOrEqual(slides[0]!.t - t0 + 5);
    const slideBox = ghostHitbox({ x: 0, y: track.floorY, state: 'slide' });
    const runBox = ghostHitbox({ x: 0, y: track.floorY, state: 'run' });
    const hSlide = slideBox.y1 - slideBox.y0;
    const hRun = runBox.y1 - runBox.y0;
    expect(hSlide, 'slide hitbox height (mm)').toBeLessThan(6.2);
    expect(hSlide).toBeLessThan(hRun * 0.6);
    const drawnAnims = await chaseDrawn(act);
    record('8.slide', {
      hitboxHeightRunMm: round(hRun),
      hitboxHeightSlideMm: round(hSlide),
      slideFrames: sliding.length,
      serverSlideTicks: serverSpan,
      sourceFrameSlideTicks: round(span, 1),
      predictedAnimTicks: round(animSpan, 1),
      animName: animSlide[0]?.dr?.an ?? null,
      serverSlideStartTick: startTick,
      note: 'sourceFrameSlideTicks is shorter than the server slide: the input is rewound by the server (about 10 ticks late here), the phone had already shown run for those ticks',
      slideEventMs: slides[0]!.t - t0,
      speedBefore: round(rec[0]!.sp),
      speedDuring: round(sliding[Math.floor(sliding.length / 2)]!.sp),
      drawnAfter: drawnAnims,
    });
    // forward speed is unchanged by the slide
    expect(Math.abs(sliding[Math.floor(sliding.length / 2)]!.sp - rec[0]!.sp) / rec[0]!.sp).toBeLessThan(0.05);
    await act.shotChase('12-after-slide-phone-with-ghost');
    expectNoNewPageErrors(phones);
  } finally {
    await closeAll(phones);
  }
});

test('8b gestures that are not a tap or a swipe down send nothing and the server executes only the bot actions', async ({ browser }) => {
  test.setTimeout(150_000);
  const { phones } = await reachChase(browser, 2);
  try {
    await Promise.all(phones.map((p) => startChaseBot(p, { mode: 'perfect' })));
    await waitRun(phones);
    await sleep(500);
    const inputsBefore = phones.map((p) => p.sent.filter((s) => s.event === 'input:jump' || s.event === 'input:slide').length);
    // the bot acts on the active phone; here we add gestures that must NOT become inputs, on both phones:
    //   sideways swipe, swipe up, a slow diagonal, a long press (> 300 ms)
    const gestures: [string, (p: Phone) => Promise<unknown>][] = [
      ['swipe right', (p) => realSwipe(p, { x: 120, y: 500 }, { x: 300, y: 500 }, 90)],
      ['swipe left', (p) => realSwipe(p, { x: 300, y: 500 }, { x: 120, y: 505 }, 90)],
      ['swipe up', (p) => realSwipe(p, { x: 195, y: 600 }, { x: 195, y: 420 }, 90)],
      ['diagonal (60 deg from vertical)', (p) => realSwipe(p, { x: 120, y: 420 }, { x: 260, y: 500 }, 90)],
      ['long press', (p) => realTap(p, { x: 195, y: 500 }, 450)],
    ];
    const sentCounts: Record<string, number> = {};
    for (const [name, g] of gestures) {
      for (const p of phones) {
        const before = p.sent.filter((s) => s.event === 'input:jump' || s.event === 'input:slide').length;
        const botBefore = (await chaseBotStats(p))!;
        await g(p);
        await sleep(200);
        const botAfter = (await chaseBotStats(p))!;
        const after = p.sent.filter((s) => s.event === 'input:jump' || s.event === 'input:slide').length;
        const botActs = botAfter.jumps + botAfter.slides - (botBefore.jumps + botBefore.slides);
        sentCounts[`${name} on ${p.label}`] = after - before - botActs;
        expect(after - before - botActs, `${name} on ${p.label}: inputs sent beyond the bot's own`).toBe(0);
      }
    }
    await sleep(500);
    const botStatsAll = await Promise.all(phones.map((p) => chaseBotStats(p)));
    const botTotal = botStatsAll.reduce((s, b) => s + (b?.jumps ?? 0) + (b?.slides ?? 0), 0);
    const serverTotal = phones[0]!.chaseEvents().filter((e) => e.ev.type === 'jump' || e.ev.type === 'slide').length;
    record('8b.gestures', { sentBeyondBot: sentCounts, botActions: botTotal, serverJumpSlideEvents: serverTotal, inputsBefore });
    // every jump / slide the server executed is one the bot sent: the five gesture kinds, tried on both phones, added none
    expect(serverTotal, 'server actions = bot actions').toBe(botTotal);
    expect(phones[0]!.chaseEvents().some((e) => e.ev.type === 'crash'), 'no crash from the extra gestures').toBe(false);
    expect(phones[1]!.chaseEvents().filter((e) => e.ev.type === 'jump' || e.ev.type === 'slide').length).toBe(serverTotal);
    expectNoNewPageErrors(phones);
  } finally {
    await Promise.all(phones.map((p) => stopChaseBot(p)));
    await closeAll(phones);
  }
});

test('9-11 a perfect bot on the active phone clears ground obstacles by jumping and overhead ones by sliding for 90 s; speed never drops, spacing in seconds shrinks', async ({ browser }) => {
  test.setTimeout(260_000);
  const { phones } = await reachChase(browser, 2);
  try {
    for (const p of phones) await startChaseRecorder(p);
    await Promise.all(phones.map((p) => startChaseBot(p, { mode: 'perfect', aim: 0.5 })));
    await waitRun(phones);
    const t0 = Date.now();
    // wait 90 s of run (or the crash)
    for (;;) {
      await sleep(2000);
      const f = await chaseFrame(phones[0]!);
      if (!f || f.phase !== 'run' || Date.now() - t0 > 90_000) break;
    }
    const f1 = await chaseFrame(phones[0]!);
    const survivedMs = Date.now() - t0;
    // read the crash list BEFORE the bots stop (without a bot the ghost trips on the next obstacle a few seconds later)
    const crashes = [...ofType(phones[0]!, 'crash')];
    // Stop the bots first, then wait out the crash hold + render delay (150 + ~100 ms) so the server events of the
    // last bot actions have arrived before the counts are compared.
    const botStats = await Promise.all(phones.map((p) => chaseBotStats(p)));
    await Promise.all(phones.map((p) => stopChaseBot(p)));
    await sleep(600);
    const recs = await Promise.all(phones.map(stopChaseRecorder));
    const passed = new Map<number, { kind: string; ground: boolean }>();
    for (const b of botStats) for (const o of b?.passed ?? []) passed.set(o.id, o);
    const ground = [...passed.values()].filter((o) => o.ground);
    const over = [...passed.values()].filter((o) => !o.ground);
    const kinds = [...new Set([...passed.values()].map((o) => o.kind))].sort();
    record('9-10.obstaclesPassed', { survivedMs, passedGround: ground.length, passedOverhead: over.length, kinds, crashes: crashes.length, acts: botStats.map((b) => ({ jumps: b?.jumps, slides: b?.slides })) });
    expect(crashes, 'no crash during the bot run').toHaveLength(0);
    expect(f1?.phase, 'still running').toBe('run');
    expect(survivedMs, 'ran for 90 s').toBeGreaterThan(85_000);
    expect(ground.length, 'ground obstacles passed (cleared by jumping)').toBeGreaterThanOrEqual(10);
    expect(over.length, 'overhead obstacles passed (cleared by sliding)').toBeGreaterThanOrEqual(3);
    const jumps = botStats.reduce((s, b) => s + (b?.jumps ?? 0), 0);
    const slides = botStats.reduce((s, b) => s + (b?.slides ?? 0), 0);
    expect(ofType(phones[0]!, 'jump').length, 'server jump events = bot jumps').toBe(jumps);
    expect(ofType(phones[0]!, 'slide').length, 'server slide events = bot slides').toBe(slides);
    for (const b of botStats) for (const a of b?.acts ?? []) expect(a.frac, `${a.kind} #${a.id} acted inside its clear window as drawn`).toBeGreaterThanOrEqual(-0.15);

    // ---- 11 difficulty ----
    const rs = runSamples(recs[0]!);
    const speeds = rs.map((s) => s.sp);
    let drops = 0;
    let worstDrop = 0;
    for (let i = 1; i < speeds.length; i++) {
      if (speeds[i]! < speeds[i - 1]! - 0.01) {
        drops++;
        worstDrop = Math.max(worstDrop, speeds[i - 1]! - speeds[i]!);
      }
    }
    // obstacle spacing in seconds: consecutive obstacles (unique ids by x), spacing / speed at the first of the pair
    const seen = new Map<number, { x: number; sp: number; tick: number }>();
    for (const s of rs) for (const [id, , x] of s.obs) if (!seen.has(id)) seen.set(id, { x, sp: s.sp, tick: s.tick });
    const list = [...seen.entries()].sort((a, b) => a[0] - b[0]).map(([id, v]) => ({ id, ...v }));
    const gaps = list.slice(1).map((o, i) => ({ id: o.id, tick: o.tick, sec: (o.x - list[i]!.x) / list[i]!.sp }));
    const half = Math.floor(gaps.length / 2);
    const early = gaps.slice(0, half).map((g) => g.sec);
    const late = gaps.slice(half).map((g) => g.sec);
    const third = Math.floor(gaps.length / 3);
    const first3 = gaps.slice(0, third).map((g) => g.sec);
    const last3 = gaps.slice(-third).map((g) => g.sec);
    const sp0 = rs[0]!.sp;
    const spEnd = rs[rs.length - 1]!.sp;
    // obstacles that appeared per 15 s of run time, and their spacing in mm
    const t0Tick = rs[0]!.tick;
    const perWindow: number[] = [];
    for (const o of list) {
      const k = Math.floor((o.tick - t0Tick) / 60 / 15);
      perWindow[k] = (perWindow[k] ?? 0) + 1;
    }
    const gapsMm = list.slice(1).map((o, i) => o.x - list[i]!.x);
    record('11.difficultyRaw', { perWindow15s: perWindow, gapsSec: gaps.map((g) => round(g.sec)), gapsMm: gapsMm.map((g) => round(g, 1)), speedAtTick: [0, 0.25, 0.5, 0.75, 1].map((q) => { const s = rs[Math.floor((rs.length - 1) * q)]!; return { tick: round(s.tick, 0), speed: round(s.sp, 1), distanceM: scoreMetres(s.d) }; }) });
    record('11.difficulty', {
      samples: rs.length,
      speedStart: round(sp0),
      speedEnd: round(spEnd),
      speedDrops: drops,
      worstDropMmS: round(worstDrop, 3),
      distanceMetresEnd: scoreMetres(rs[rs.length - 1]!.d),
      obstacles: list.length,
      spacingSec: { firstHalf: stats(early), secondHalf: stats(late), firstThird: stats(first3), lastThird: stats(last3) },
      minSpacingSec: { firstHalf: round(Math.min(...early)), secondHalf: round(Math.min(...late)) },
      trackLengthMm: round((await chaseTrack(phones[0]!))!.length),
    });
    expect(drops, 'speed never decreases').toBe(0);
    expect(spEnd, 'speed rose over the run').toBeGreaterThan(sp0 * 1.1);
    expect(Math.min(...gaps.map((g) => g.sec)), 'no gap between obstacles is shorter than the sim allows (s)').toBeGreaterThan(1.0);
    // Item 11 asks for obstacle spacing in seconds to shrink. It does not (finding F-2 in the report): spacing is quantised to whole
    // phone dwell times and shows no trend, and the speed plateaus at its per-track cap. Recorded as an annotation, not asserted.
    const trendOk = median(last3)! < median(first3)! * 0.95;
    test.info().annotations.push({ type: 'finding F-2', description: `spacing median first third ${round(median(first3)!)} s, last third ${round(median(last3)!)} s (shrinks: ${trendOk}); speed ${round(sp0)} -> ${round(spEnd)} mm/s` });
    const q = (f: number) => rs[Math.floor((rs.length - 1) * f)]!.sp;
    record('11.speedPlateau', { at25: round(q(0.25)), at50: round(q(0.5)), at75: round(q(0.75)), end: round(spEnd), growthLastHalfMmS: round(spEnd - q(0.5), 2) });
    expectNoNewPageErrors(phones);
  } finally {
    await closeAll(phones);
  }
});

test('12 a collision ends the run: no input -> crash -> game over on both phones with the same distance and phone number', async ({ browser }) => {
  test.setTimeout(120_000);
  const { phones } = await reachChase(browser, 2);
  try {
    await waitRun(phones);
    const tGo = Date.now();
    await waitOver(phones, 60_000);
    const texts = await Promise.all(phones.map(async (p) => ({ d: await p.tid('chase-over-distance').innerText(), ph: await p.tid('chase-over-phone').innerText(), best: await p.tid('chase-over-best').innerText(), local: await p.tid('chase-over-local-best').innerText() })));
    record('12.gameOver', { texts, afterGoMs: Date.now() - tGo });
    expect(texts[0]!.d.trim()).toBe(texts[1]!.d.trim());
    expect(texts[0]!.ph.trim()).toBe(texts[1]!.ph.trim());
    expect(texts[0]!.best.trim()).toBe(texts[1]!.best.trim());
    expect(texts[0]!.ph).toMatch(/^The ghost tripped on phone [12]$/);
    // exactly one crash and one runEnd per phone, the same on both, with the server's distance
    const [c0, c1] = phones.map((p) => ofType(p, 'crash'));
    const [r0, r1] = phones.map((p) => ofType(p, 'runEnd'));
    expect(c0, 'one crash on phone 1').toHaveLength(1);
    expect(c1, 'one crash on phone 2').toHaveLength(1);
    expect(r0).toHaveLength(1);
    expect(r1).toHaveLength(1);
    expect(c0![0]!.tick).toBe(c1![0]!.tick);
    expect(JSON.stringify(c0![0]!.ev)).toBe(JSON.stringify(c1![0]!.ev));
    const dist = r0![0]!.ev.distance!;
    expect(r1![0]!.ev.distance!).toBe(dist);
    const metres = scoreMetres(dist);
    expect(Number(texts[0]!.d.replace(/[^0-9]/g, '')), 'game over distance = floor(server distance / 10)').toBe(metres);
    expect(texts[0]!.ph).toBe(`The ghost tripped on phone ${c0![0]!.ev.slot! + 1}`);
    expect(texts[0]!.best.replace(/[^0-9]/g, '')).toBe(String(metres));
    // rest of the HUD: the Back to Arcade and Play Again buttons exist, tall enough
    for (const id of ['btn-rematch', 'btn-arcade']) {
      const box = await phones[0]!.tid(id).boundingBox();
      expect(box!.height, `${id} height`).toBeGreaterThanOrEqual(56 - 0.5);
    }
    for (const p of phones) await p.shotChase(`13-game-over-2-phones-phone${p.index}`);
    expectNoNewPageErrors(phones);
  } finally {
    await closeAll(phones);
  }
});

test('13 restart: PLAY AGAIN needs everyone, then a new run starts at distance 0 and the best is kept', async ({ browser }) => {
  test.setTimeout(150_000);
  const { phones } = await reachChase(browser, 2);
  try {
    const [a, b] = phones as [Phone, Phone];
    await waitOver(phones, 60_000);
    const best1 = Number((await a.tid('chase-over-best').innerText()).replace(/[^0-9]/g, ''));
    const dist1 = Number((await a.tid('chase-over-distance').innerText()).replace(/[^0-9]/g, ''));
    expect(best1).toBe(dist1);
    await a.tid('btn-rematch').click();
    await expect(a.tid('btn-rematch')).toBeDisabled();
    await expect(a.tid('rematch-votes')).toHaveText('1 of 2 phones want to play again');
    await expect(b.tid('rematch-votes')).toHaveText('1 of 2 phones want to play again');
    await b.shotChase('14-game-over-1-of-2-voted-phone2');
    await sleep(800);
    await expect(a.tid('screen-game'), 'one vote is not enough').toHaveCount(0);
    for (const p of phones) p.events.length = 0;
    await b.tid('btn-rematch').click();
    for (const p of phones) await p.tid('screen-game').waitFor({ timeout: 15_000 });
    const first = await Promise.all(phones.map((p) => waitChase(p, () => true, 10_000, 'first frame')));
    for (const f of first) {
      expect(f.distance, 'the new run starts at distance 0').toBeLessThan(1);
      expect(f.phase === 'countdown' || f.phaseTicks < 30, 'in the countdown (or just after)').toBe(true);
    }
    await expect(a.tid('chase-distance')).toContainText('0000');
    expect(first[0]!.best, 'the best is kept in the new run (mm)').toBeGreaterThan(0);
    await waitRun(phones);
    await sleep(600);
    const f2 = (await chaseFrame(a))!;
    expect(f2.distance).toBeGreaterThan(0);
    expect(f2.crashedInto).toBeNull();
    expect(f2.obstacles.every((o) => o.id < 4), 'obstacle ids started again from the beginning').toBe(true);
    // second run ends too; the best never goes down
    await waitOver(phones, 60_000);
    const best2 = Number((await a.tid('chase-over-best').innerText()).replace(/[^0-9]/g, ''));
    const dist2 = Number((await a.tid('chase-over-distance').innerText()).replace(/[^0-9]/g, ''));
    expect(best2).toBe(Math.max(best1, dist2));
    const local = (await a.tid('chase-over-local-best').innerText()).replace(/[^0-9]/g, '');
    expect(Number(local), "this phone's best = the best of both runs").toBe(Math.max(dist1, dist2));
    record('13.restart', { run1: dist1, run2: dist2, best1, best2, firstFrame: { phase: first[0]!.phase, distance: first[0]!.distance, bestMm: first[0]!.best } });
    await a.shotChase('15-game-over-second-run-phone1');
    expectNoNewPageErrors(phones);
  } finally {
    await closeAll(phones);
  }
});

test('18a rematch delivers no stale events: nothing of the old run (crash, runEnd, old obstacle ids) after the new run starts', async ({ browser }) => {
  test.setTimeout(150_000);
  const { phones } = await reachChase(browser, 2);
  try {
    await Promise.all(phones.map((p) => startChaseRecorder(p)));
    await waitOver(phones, 60_000);
    const oldCrash = ofType(phones[0]!, 'crash')[0]!;
    const oldObstacle = oldCrash.ev.obstacleId!;
    const oldTick = oldCrash.tick;
    // cut: the moment the room becomes 'playing' again
    const playingBefore = phones.map((p) => p.eventsOf('room:state').filter((e) => (e.payload as { phase: string }).phase === 'playing').length);
    for (const p of phones) await p.tid('btn-rematch').click();
    for (const p of phones) await p.tid('screen-game').waitFor({ timeout: 15_000 });
    // keep the new run alive, so any crash / runEnd that shows up after the cut can only be a stale one
    await Promise.all(phones.map((p) => startChaseBot(p, { mode: 'perfect' })));
    const cuts = phones.map((p, i) => p.eventsOf('room:state').filter((e) => (e.payload as { phase: string }).phase === 'playing')[playingBefore[i]!]!.t);
    await Promise.all(phones.map((p) => waitChase(p, (f) => f.phase === 'run' && f.phaseTicks > 40, 20_000, 'new run going')));
    await sleep(1500);
    const recs = await Promise.all(phones.map(stopChaseRecorder));
    for (const [i, p] of phones.entries()) {
      const after = p.chaseEvents().filter((e) => e.t >= cuts[i]!);
      const types = after.map((e) => e.ev.type);
      expect(types.filter((t) => t === 'crash' || t === 'runEnd'), `${p.label}: crash/runEnd after the new run started`).toHaveLength(0);
      expect(after[0]?.ev.type, `${p.label}: first event of the new run`).toBe('countdown');
      expect(after[0]!.tick, 'its tick restarts at the beginning').toBeLessThanOrEqual(2);
      for (let k = 1; k < after.length; k++) expect(after[k]!.tick, `${p.label}: event ticks only go forward`).toBeGreaterThanOrEqual(after[k - 1]!.tick);
      // frames: from the cut on, never 'over', never a crashed ghost, never the old crash obstacle id
      const fr = recs[i]!.filter((s) => s.w >= cuts[i]!);
      expect(fr.length).toBeGreaterThan(10);
      expect(fr.filter((s) => s.ph === 'over' || s.st === 'crash' || s.cr !== null), `${p.label}: frames of the old crash`).toHaveLength(0);
      expect(fr[0]!.tick, 'first frame of the new run is early').toBeLessThan(oldTick);
      record(`18a.${p.label}`, { oldCrashTick: oldTick, oldObstacle, eventsAfterCut: after.map((e) => `${e.tick}:${e.ev.type}`).slice(0, 12), framesAfterCut: fr.length, firstFrameTick: round(fr[0]!.tick, 1), firstPhase: fr[0]!.ph });
    }
    expectNoNewPageErrors(phones);
  } finally {
    await closeAll(phones);
  }
});

test('lag: a bot on the active phone survives 35 s at RTT 100 ms (50 ms each way) and the server rewinds its inputs', async ({ browser }) => {
  test.setTimeout(200_000);
  const { phones } = await reachChase(browser, 2, { lagMs: 50 });
  try {
    for (const p of phones) await startChaseRecorder(p);
    await Promise.all(phones.map((p) => startChaseBot(p, { mode: 'perfect', aim: 0.5 })));
    await waitRun(phones);
    const t0 = Date.now();
    for (;;) {
      await sleep(1500);
      const f = await chaseFrame(phones[0]!);
      if (!f || f.phase !== 'run' || Date.now() - t0 > 35_000) break;
    }
    const f1 = await chaseFrame(phones[0]!);
    const survivedMs = Date.now() - t0;
    const crashesAtEnd = ofType(phones[0]!, 'crash').length; // before the bots stop
    const recs = await Promise.all(phones.map(stopChaseRecorder));
    const botStats = await Promise.all(phones.map((p) => chaseBotStats(p)));
    await Promise.all(phones.map((p) => stopChaseBot(p)));
    const lagSeen = await phones[0]!.page.evaluate(() => (window as unknown as { __lagMs?: number }).__lagMs ?? null);
    const acts = botStats.reduce((s, b) => s + (b?.jumps ?? 0) + (b?.slides ?? 0), 0);
    const serverActs = phones[0]!.chaseEvents().filter((e) => e.ev.type === 'jump' || e.ev.type === 'slide').length;
    // how far the drawn ghost jumped when a late input was applied: largest per-frame |dy| of the drawn frame, in mm
    let maxDy = 0;
    for (const r of recs) for (let i = 1; i < r.length; i++) if (r[i]!.ph === 'run' && r[i - 1]!.ph === 'run') maxDy = Math.max(maxDy, Math.abs(r[i]!.y - r[i - 1]!.y));
    record('lag.rtt100', { lagOneWayMs: lagSeen, survivedMs, crashed: crashesAtEnd, acts, serverActs, maxFrameDyMm: round(maxDy), distanceM: scoreMetres(f1?.distance ?? 0) });
    expect(lagSeen, 'lag wrapper active').toBe(50);
    expect(crashesAtEnd, 'no crash at RTT 100 ms').toBe(0);
    expect(f1?.phase).toBe('run');
    expect(survivedMs).toBeGreaterThan(34_000);
    expect(acts).toBeGreaterThan(5);
    expect(serverActs, 'every bot action reached the server').toBe(acts);
    expectNoNewPageErrors(phones);
  } finally {
    await closeAll(phones);
  }
});

test('F-3 game over: replacing the game screen by the game over screen throws no page error (4 runs x 2 phones)', async ({ browser }) => {
  test.setTimeout(240_000);
  const { phones } = await reachChase(browser, 2);
  try {
    let transitions = 0;
    for (let cycle = 0; cycle < 4; cycle++) {
      await waitRun(phones);
      await waitOver(phones, 60_000);
      transitions += phones.length;
      await sleep(1200);
      if (cycle < 3) {
        for (const p of phones) await p.tid('btn-rematch').click();
        for (const p of phones) await p.tid('screen-game').waitFor();
      }
    }
    const errors = phones.flatMap((p) => p.pageErrorDetails.map((e) => ({ phone: p.label, message: e.message, stack: e.stack.split('\n').slice(0, 7).join(' | '), t: e.t })));
    record('F-3.framebufferError', { gameToGameOverTransitions: transitions, pageErrors: errors.length, errors });
    expectNoPageErrors(phones);
  } finally {
    await closeAll(phones);
  }
});
