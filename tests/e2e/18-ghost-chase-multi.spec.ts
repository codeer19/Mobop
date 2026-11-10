import { expect, test } from '@playwright/test';
import { QA_CHASE_DIR, closeAll, expectNoNewPageErrors, readyAndStart, placeAll, record, sleep, type Phone } from './support/phone.js';
import { bySlot, chaseDrawn, chaseFrame, chaseTrack, ofType, reachChase, round, runSamples, waitOver, waitRun } from './support/chase.js';
import { chaseBotStats, startChaseBot, startChaseRecorder, stopChaseBot, stopChaseRecorder, captureMid } from './support/chase-bot.js';
import { activeChecks, comparePhones, continuity, drawnVsFrame, hudDistance, seams } from './support/chase-analysis.js';
import { realSwipe, realTap } from './support/touch.js';
import path from 'node:path';

/**
 * Ghost Chase on 2, 3 and 4 phones (every phone its own browser context, 390x844, DPR 1):
 * continuity across every seam and the loop seam, active/next-up control, synchronised frames and HUD distance,
 * input from the phone without the ghost, stale events across sessions, and the visual review captures.
 */

for (const n of [2, 3, 4] as const) {
  test(`${n} phones: perfect bot, ${15 + 5 * n} s: seamless seams and loop, one active phone, synchronised frames and score (items 14-17)`, async ({ browser }) => {
    test.setTimeout(240_000);
    const { phones } = await reachChase(browser, n);
    try {
      const ordered = await bySlot(phones);
      await Promise.all(ordered.map((p) => startChaseRecorder(p)));
      await Promise.all(ordered.map((p) => startChaseBot(p, { mode: 'perfect', aim: 0.5 })));
      await waitRun(phones);
      const t0 = Date.now();
      const durationMs = (15 + 5 * n) * 1000;
      for (;;) {
        await sleep(1500);
        const f = await chaseFrame(phones[0]!);
        if (!f || f.phase !== 'run' || Date.now() - t0 > durationMs) break;
      }
      const crashesAtEnd = ofType(phones[0]!, 'crash').length; // before the bots stop
      const recs = await Promise.all(ordered.map(stopChaseRecorder));
      const bots = await Promise.all(ordered.map((p) => chaseBotStats(p)));
      await Promise.all(ordered.map((p) => stopChaseBot(p)));
      const track = (await chaseTrack(phones[0]!))!;
      expect(track.rects.length).toBe(n);
      expect(crashesAtEnd, 'perfect bots: no crash').toBe(0);

      // ---------------- 15 continuity, seams, loop ----------------
      const cont = recs.map((r) => continuity(r));
      const draws = recs.map((r) => drawnVsFrame(r, track));
      const sm = seams(recs, track);
      const loopSeams = sm.crossings.filter((c) => c.from === n - 1 && c.to === 0);
      const innerSeams = sm.crossings.filter((c) => !(c.from === n - 1 && c.to === 0));
      record(`15.n${n}.continuity`, { perPhone: cont.map((c) => ({ frames: c.frames, hitches: c.hitches, maxResidualMm: round(c.maxResidualMm, 3), p99ResidualMm: round(c.p99ResidualMm, 3), maxStepMm: round(c.maxStepMm), maxStepTicks: round(c.maxStepTicks, 1), backwards: c.backwards })) });
      record(`15.n${n}.drawn`, draws);
      record(`15.n${n}.seams`, { loops: sm.loops, crossings: sm.crossings.length, loopSeamCrossings: loopSeams.length, bothDrew: sm.crossings.filter((c) => c.drewFrom && c.drewTo).length, unknown: sm.crossings.filter((c) => c.drewFrom === null || c.drewTo === null).length, vanishedTicks: sm.vanished, checkedTicks: sm.checkedTicks, worstCrossingResidualMm: round(Math.max(...sm.crossings.map((c) => c.residualMm)), 3) });
      expect(sm.loops, 'the ghost ran several full loops').toBeGreaterThanOrEqual(n === 2 ? 8 : n === 3 ? 6 : 5);
      expect(loopSeams.length, 'loop seam (last phone -> phone 1) crossed several times').toBeGreaterThanOrEqual(3);
      expect(innerSeams.length, 'inner seams crossed').toBeGreaterThanOrEqual(3 * (n - 1));
      const known = sm.crossings.filter((c) => c.drewFrom !== null && c.drewTo !== null);
      expect(known.length, 'crossings with a frame on both phones near the middle of the gap (4 phones at DPR 1 draw only ~16 frames/s)').toBeGreaterThan(sm.crossings.length * 0.3);
      expect(known.filter((c) => !(c.drewFrom && c.drewTo)), 'at the middle of every gap the ghost is drawn on BOTH neighbouring phones').toEqual([]);
      expect(sm.vanished, 'ticks at which no phone drew the ghost').toBe(0);
      // Enough samples for the check to mean something. Scales with the run length: 4 software-rendered pages at DPR 1
      // draw only ~16 frames/s each, so a fixed 200 failed at 178 on a 35 s run while every real assertion passed.
      expect(sm.checkedTicks, 'ticks checked for "drawn on some phone"').toBeGreaterThan((durationMs / 1000) * 4);
      for (const [i, c] of cont.entries()) {
        expect(c.backwards, `phone ${i + 1}: x never goes backwards`).toBe(0);
        expect(c.p99ResidualMm, `phone ${i + 1}: frame-to-frame x vs speed*dt, p99 (mm)`).toBeLessThan(0.05);
        expect(c.maxResidualMm, `phone ${i + 1}: worst frame-to-frame x vs speed*dt (mm); a teleport across a gap would be 8 mm or more`).toBeLessThan(4);
      }
      for (const [i, d] of draws.entries()) {
        expect(d.visibleMismatch, `phone ${i + 1}: drawn visibility vs geometry`).toBe(0);
        expect(d.xMismatch, `phone ${i + 1}: drawn x vs frame x`).toBe(0);
        expect(d.maxDrawnDxResidual, `phone ${i + 1}: drawn x steps follow the frame (mm), across the loop seam too`).toBeLessThan(1.5);
      }

      // ---------------- 17 synchronised frames ----------------
      const diffs = recs.slice(1).map((r) => comparePhones(recs[0]!, r));
      record(`17.n${n}.sync`, diffs);
      for (const [i, d] of diffs.entries()) {
        // Sample-count precondition, scaled to the run: 4 headless pages at ~16 fps give 105-131 tick-matched frames in 35 s.
        expect(d.compared, `phone ${i + 2} vs 1: frames compared`).toBeGreaterThan((durationMs / 1000) * 2.5);
        expect(d.xP99, `phone ${i + 2} vs 1: ghost x at matched ticks, p99 (mm)`).toBeLessThan(0.5);
        expect(d.xMax, `phone ${i + 2} vs 1: ghost x max (mm)`).toBeLessThan(3);
        // y differs for a few frames after each jump: a late input is rewound by the server and each phone blends to the corrected snapshot when it arrives
        expect(d.yP99, `phone ${i + 2} vs 1: ghost y p99 (mm)`).toBeLessThan(4);
        expect(d.yMax, `phone ${i + 2} vs 1: ghost y max (mm)`).toBeLessThan(10);
        expect(d.distMax, `phone ${i + 2} vs 1: distance (mm)`).toBeLessThan(3);
        expect(d.speedMax, `phone ${i + 2} vs 1: speed (mm/s)`).toBeLessThan(1);
        expect(d.obstacleXMismatch, `phone ${i + 2} vs 1: same obstacle id at a different x`).toBe(0);
        expect(d.obstacleIdMismatch, `phone ${i + 2} vs 1: obstacle ids differ (of ${d.obstacleChecks} checks)`).toBeLessThanOrEqual(Math.ceil(d.obstacleChecks * 0.01));
      }

      // ---------------- 14 same score on all phones ----------------
      const hud = hudDistance(recs);
      record(`14.n${n}.hudDistance`, hud);
      expect(hud.checked).toBeGreaterThan(300);
      expect(hud.mismatches, `HUD distance text vs the distance of the same tick on every phone (worst ${JSON.stringify(hud.worst)})`).toBeLessThanOrEqual(Math.ceil(hud.checked * 0.01));

      // ---------------- 16 active / next-up ----------------
      const hands = phones[0]!.chaseEvents().filter((e) => e.ev.type === 'handoff').map((e) => ({ tick: e.tick, from: e.ev.from!, to: e.ev.to! }));
      const act = activeChecks(recs, track, hands);
      record(`16.n${n}.active`, { ...act, handoffs: act.handoffs.length, worstMidGapMm: round(Math.max(...act.handoffs.map((h) => Math.abs(h.xAtTickMinusMidGapMm))), 2) });
      expect(hands.length, 'handoff events').toBeGreaterThanOrEqual(n * 3);
      expect(act.handoffOrderWrong, 'handoffs go 1->2->...->last->1').toBe(0);
      expect(hands.some((h) => h.from === n - 1 && h.to === 0), 'last -> first handoff happened').toBe(true);
      for (const h of act.handoffs) expect(Math.abs(h.xAtTickMinusMidGapMm), `handoff ${h.from}->${h.to} at tick ${h.tick}: ghost is at the middle of the gap (mm)`).toBeLessThan(2.5);
      expect(act.slotWrong, 'frame.activeSlot vs where the ghost is').toBeLessThanOrEqual(Math.ceil(act.slotChecked * 0.01));
      expect(act.hudChecked).toBeGreaterThan(100);
      expect(act.badgeOnLag?.n ?? 0, 'handoffs whose badge change was observed').toBeGreaterThan(hands.length * 0.5);
      expect(act.badgeOnLag!.max, 'ticks from a handoff until the new active phone shows its badge (0.67 s = 40 ticks)').toBeLessThan(40);
      expect(act.hudNotOne, 'matched ticks where the number of phones showing the active badge is not exactly 1').toBeLessThanOrEqual(Math.ceil(act.hudChecked * 0.02));
      expect(act.nextUpWrong, 'next-up pill on the wrong phone').toBeLessThanOrEqual(Math.ceil(act.hudChecked * n * 0.02));
      expect(act.glowWrong, 'active glow without the badge or vice versa').toBeLessThanOrEqual(Math.ceil(act.hudChecked * n * 0.02));
      expect(act.edgeWrong, 'next-up edge without the pill or vice versa').toBeLessThanOrEqual(Math.ceil(act.hudChecked * n * 0.02));
      if (n === 2) {
        // with two phones the other phone is always the next one
        const s = recs[0]!.find((x) => x.ph === 'run');
        expect(s).toBeTruthy();
      }
      const acts = bots.reduce((s, b) => s + (b?.jumps ?? 0) + (b?.slides ?? 0), 0);
      record(`15-17.n${n}.run`, { loops: sm.loops, botActions: acts, handoffs: hands.length, trackLengthMm: round(track.length, 1), widthsMm: track.rects.map((r) => round(r.w, 1)), gapMm: track.gapMm });
      expectNoNewPageErrors(phones);
    } finally {
      await closeAll(phones);
    }
  });
}

test('4 phones: taps and swipes on a phone that does not have the ghost are ignored by the server (item 8)', async ({ browser }) => {
  test.setTimeout(150_000);
  const { phones } = await reachChase(browser, 4);
  try {
    const ordered = await bySlot(phones);
    const far = ordered[3]!; // the ghost reaches phone 4 about 2.7 s after GO; the first obstacle is later than that
    await waitRun(phones);
    const t0 = Date.now();
    const sentBefore = far.sent.filter((s) => s.event === 'input:jump' || s.event === 'input:slide').length;
    await realTap(far, { x: 195, y: 500 });
    await realSwipe(far, { x: 195, y: 380 }, { x: 195, y: 560 }, 90);
    const f = (await chaseFrame(phones[0]!))!;
    const elapsedMs = Date.now() - t0;
    const sent = far.sent.filter((s) => s.event === 'input:jump' || s.event === 'input:slide').length - sentBefore;
    await sleep(500);
    const acts = phones[0]!.chaseEvents().filter((e) => (e.ev.type === 'jump' || e.ev.type === 'slide') && e.t >= t0);
    record('8c.inactivePhoneInput', { inactiveSlot: 3, activeSlotAtEnd: f.activeSlot, inputsSentByInactivePhone: sent, serverActions: acts.length, elapsedMs, stillRunning: f.phase });
    expect(f.activeSlot, 'the test ended while phone 4 still did not have the ghost').not.toBe(3);
    expect(sent, 'the inactive phone did send its tap and swipe (the server decides)').toBeGreaterThanOrEqual(2);
    expect(acts, 'the server executed none of them').toHaveLength(0);
    expect(ofType(phones[0]!, 'crash'), 'no crash yet (nothing was jumped, the ghost is still before the first obstacle)').toHaveLength(0);
    const fr = (await chaseFrame(far))!;
    expect(fr.ghost.onGround && fr.ghost.state === 'run', 'ghost still running').toBe(true);
    expectNoNewPageErrors(phones);
  } finally {
    await closeAll(phones);
  }
});

test('12/13 multi: 3 and 4 phones, no input: crash -> game over everywhere with the same distance, same phone number, then PLAY AGAIN', async ({ browser }) => {
  test.setTimeout(220_000);
  for (const n of [3, 4] as const) {
    const { phones } = await reachChase(browser, n);
    try {
      await waitOver(phones, 60_000);
      const texts = await Promise.all(phones.map(async (p) => [await p.tid('chase-over-distance').innerText(), await p.tid('chase-over-phone').innerText(), await p.tid('chase-over-best').innerText()].map((s) => s.trim())));
      for (const t of texts) expect(t).toEqual(texts[0]);
      const crash = ofType(phones[0]!, 'crash');
      expect(crash).toHaveLength(1);
      for (const p of phones) expect(ofType(p, 'crash'), `${p.label}: one crash`).toHaveLength(1);
      expect(texts[0]![1]).toBe(`The ghost tripped on phone ${crash[0]!.ev.slot! + 1}`);
      record(`12.n${n}.gameOver`, { texts: texts[0], crashSlot: crash[0]!.ev.slot });
      await phones[0]!.shotChase(`16-game-over-${n}-phones-phone1`);
      // votes: 1 of n .. all
      for (const [i, p] of phones.entries()) {
        await p.tid('btn-rematch').click();
        if (i < n - 1) await expect(phones[n - 1]!.tid('rematch-votes')).toHaveText(`${i + 1} of ${n} phones want to play again`);
      }
      for (const p of phones) await p.tid('screen-game').waitFor({ timeout: 15_000 });
      await waitRun(phones);
      const f = (await chaseFrame(phones[0]!))!;
      expect(f.distance).toBeLessThan(400);
      expectNoNewPageErrors(phones);
    } finally {
      await closeAll(phones);
    }
  }
});

test('18b back to lobby, then start again (3 phones): no event of the old session arrives in the new one, the room best starts at 0', async ({ browser }) => {
  test.setTimeout(200_000);
  const { phones, code } = await reachChase(browser, 3);
  try {
    const [a, b, c] = phones as [Phone, Phone, Phone];
    await waitOver(phones, 60_000);
    const oldCrash = ofType(b, 'crash')[0]!;
    const oldBest = (await chaseFrame(b))?.best ?? null;
    // A leaves from game over; B and C go to the lobby; A joins again by link
    await a.tid('btn-arcade').click();
    await a.tid('screen-home').waitFor();
    for (const p of [b, c]) await p.tid('screen-lobby').waitFor({ timeout: 10_000 });
    await a.joinByLink(code);
    await readyAndStart([b, c, a]); // B is the host now (the host seat migrated when A left)
    const stateCounts = phones.map((p) => p.eventsOf('room:state').filter((e) => (e.payload as { phase: string }).phase === 'playing').length);
    const marks = phones.map((p) => p.events.length);
    for (const p of phones) {
      p.chaseSnaps.length = 0;
      p.recordSnaps = true; // the first chase:snap of the new session
    }
    await placeAll(phones);
    const ordered = await bySlot(phones);
    await Promise.all(ordered.map((p) => startChaseRecorder(p)));
    await Promise.all(ordered.map((p) => startChaseBot(p, { mode: 'perfect' })));
    await waitRun(phones);
    await sleep(2500);
    const recs = await Promise.all(ordered.map(stopChaseRecorder));
    for (const [i, p] of phones.entries()) {
      const after = p.events.slice(marks[i]!).filter((e) => e.event === 'chase:events').flatMap((e) => (e.payload as { tick: number; events: { type: string }[] }).events.map((ev) => ({ tick: (e.payload as { tick: number }).tick, type: ev.type })));
      expect(after.filter((e) => e.type === 'crash' || e.type === 'runEnd'), `${p.label}: crash/runEnd in the new session`).toHaveLength(0);
      expect(after[0]?.type).toBe('countdown');
      expect(after[0]!.tick).toBeLessThanOrEqual(2);
      for (let k = 1; k < after.length; k++) expect(after[k]!.tick).toBeGreaterThanOrEqual(after[k - 1]!.tick);
      void stateCounts;
    }
    for (const [i, r] of recs.entries()) {
      const rs = r.filter((s) => s.ph === 'over' || s.st === 'crash' || s.cr !== null);
      expect(rs, `phone ${i + 1}: frames of a finished/crashed run in the new session`).toHaveLength(0);
    }
    for (const p of phones) {
      const s0 = p.chaseSnaps[0]!.payload as { tick: number; phase: string; distance: number; best: number; crashedInto: number | null };
      expect(s0.phase, `${p.label}: first snapshot of the new session`).toBe('countdown');
      expect(s0.tick).toBeLessThan(10);
      expect(s0.distance).toBe(0);
      expect(s0.best, 'room best reset by the trip through the lobby').toBe(0);
      expect(s0.crashedInto).toBeNull();
    }
    const firstRun = recs.map((r) => runSamples(r)[0]!);
    const bests = recs.map((r) => r[0]!);
    record('18b.backToLobby', { oldCrashTick: oldCrash.tick, oldBestMm: oldBest, firstBestSeenInNewSession: await Promise.all(phones.map(async (p) => (await chaseFrame(p))?.best ?? null)), firstDistance: firstRun.map((s) => round(s.d, 2)), samples: bests.length });
    for (const p of phones) expect((await chaseFrame(p))!.best, `${p.label}: the room best was reset when the room went back to the lobby`).toBe(0);
    expect(oldBest, 'there was a best before').toBeGreaterThan(0);
    expectNoNewPageErrors(phones);
  } finally {
    await closeAll(phones);
  }
});

/** Everything the visual review needs, from one long 4-phone run kept alive by perfect bots. */
test('visual: 4-phone run captures (mid-jump, mid-slide, every obstacle kind, active glow, next-up) and ghost size', async ({ browser }) => {
  test.setTimeout(420_000);
  const { phones } = await reachChase(browser, 4);
  try {
    const ordered = await bySlot(phones);
    const track = (await chaseTrack(phones[0]!))!;
    await startChaseRecorder(ordered[0]!);
    await Promise.all(ordered.map((p) => startChaseBot(p, { mode: 'perfect' })));
    await waitRun(phones);
    const wanted = new Set(['tombstone', 'crate', 'pumpkin', 'mushroom', 'beam', 'branch', 'tree', 'bat', 'web', 'garland']);
    const got = new Map<string, string>();
    const trace: { kind: string; id: number; atS: number; slot: number; dxGhost: number; wrapped: number; rectX: number | null }[] = [];
    const traced = new Set<number>();
    let jumpShot = false;
    let slideShot = false;
    let rowShot = false;
    // mid-jump and mid-slide: a Phaser snapshot of the frame in which the ghost is in the air / under the slide (canvas only)
    const jump = await captureMid(ordered, 'jump', path.join(QA_CHASE_DIR, '21-mid-jump-canvas.png'), 40_000);
    jumpShot = jump !== null;
    record('visual.midJump', jump ? { phone: jump.phone, anim: jump.anim, riseMm: round(jump.riseMm, 1) } : null);
    const slide = await captureMid(ordered, 'slide', path.join(QA_CHASE_DIR, '22-mid-slide-canvas.png'), 90_000);
    slideShot = slide !== null;
    record('visual.midSlide', slide ? { phone: slide.phone, anim: slide.anim } : null);
    const t0 = Date.now();
    while (Date.now() - t0 < 200_000 && (got.size < wanted.size || !rowShot)) {
      const f = await chaseFrame(phones[0]!);
      if (!f || f.phase !== 'run') break;
      const wx = (x: number) => ((x % track.length) + track.length) % track.length;
      // obstacle kinds: a phone with the obstacle well inside its screen, the ghost 15..60 mm before it
      for (const o of f.obstacles) {
        if ((o.kind === 'bat' || o.kind === 'web') && !traced.has(o.id) && trace.length < 40 && o.x > f.ghost.x) {
          traced.add(o.id);
          const w0 = wx(o.x);
          const s0 = track.rects.findIndex((r) => w0 > r.x + 14 && w0 < r.x + r.w - 14);
          trace.push({ kind: o.kind, id: o.id, atS: round((Date.now() - t0) / 1000, 1), slot: s0, dxGhost: round(o.x - f.ghost.x, 1), wrapped: round(w0, 1), rectX: s0 >= 0 ? track.rects[s0]!.x : null });
        }
        if (!wanted.has(o.kind) || got.has(o.kind)) continue;
        const w = wx(o.x);
        const slot = track.rects.findIndex((r) => w > r.x + 8 && w < r.x + r.w - 8);
        const dxGhost = o.x - f.ghost.x;
        if (slot >= 0 && dxGhost > 12 && dxGhost < 70) {
          const p = ordered[slot]!;
          const file = await p.shotChase(`20-obstacle-${o.kind}-phone${slot + 1}`);
          got.set(o.kind, file);
        }
      }
      if (!rowShot && f.phaseTicks > 300) {
        await Promise.all(ordered.map((q, i) => q.shotChase(`23-run-row-4-phones-phone${i + 1}`)));
        rowShot = true;
      }
      await sleep(got.size >= wanted.size - 2 ? 5 : 30);
    }
    const rec = await stopChaseRecorder(ordered[0]!);
    const crashesAtEnd = ofType(phones[0]!, 'crash').length;
    // which kinds did the server generate at all in this run (every obstacle the phone's frames ever listed, by id)
    const idKind = new Map<number, string>();
    for (const s of rec) for (const [id, kind] of s.obs) idKind.set(id, kind);
    const kindCounts: Record<string, number> = {};
    for (const k of idKind.values()) kindCounts[k] = (kindCounts[k] ?? 0) + 1;
    record('visual.batWebTrace', trace);
    // where do obstacles sit inside a phone? histogram of (x - rect.x) / rect.w over every obstacle the run generated
    const seenX = new Map<number, number>();
    for (const s of rec) for (const [id, , x] of s.obs) seenX.set(id, x);
    const bins = Array.from({ length: 10 }, () => 0);
    let inGap = 0;
    for (const x of seenX.values()) {
      const w0 = ((x % track.length) + track.length) % track.length;
      const r0 = track.rects.find((r) => w0 >= r.x && w0 <= r.x + r.w);
      if (!r0) inGap++;
      else bins[Math.min(9, Math.floor(((w0 - r0.x) / r0.w) * 10))]!++;
    }
    record('visual.obstaclePositionInPhone', { obstacles: seenX.size, inGap, histogramTenthsOfPhoneWidth: bins });
    record('visual.kindsGenerated', { obstacles: idKind.size, kindCounts, distanceM: Math.floor(rec[rec.length - 1]!.d / 10) });
    record('visual.captured', { obstacleKinds: [...got.keys()].sort(), missing: [...wanted].filter((k) => !got.has(k)), jumpShot, slideShot, rowShot, runSeconds: round((Date.now() - t0) / 1000, 0), crashes: crashesAtEnd });
    const rs = runSamples(rec);
    // difficulty on the 4-phone track (informational here, asserted on 2 phones in spec 17)
    record('visual.difficulty4', { speedStart: round(rs[0]!.sp), speedEnd: round(rs[rs.length - 1]!.sp), distanceM: Math.floor(rs[rs.length - 1]!.d / 10) });
    expect(crashesAtEnd).toBe(0);
    expect(jumpShot, 'a mid-jump frame was captured').toBe(true);
    expect(slideShot, 'a mid-slide frame was captured').toBe(true);
    expect([...wanted].filter((k) => !got.has(k)), 'every obstacle kind appeared on screen').toEqual([]);
    expectNoNewPageErrors(phones);
  } finally {
    await Promise.all(phones.map((p) => stopChaseBot(p).catch(() => undefined)));
    await closeAll(phones);
  }
});
