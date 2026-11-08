import { expect, test } from '@playwright/test';
import path from 'node:path';
import { QA_DIR, closeAll, expectNoPageErrors, reachGame, record, sleep, waitFrame, type Court, type Phone } from './support/phone.js';
import { startBot, botStats, stopBot } from './support/bot.js';
import { contactTicksOf, crossPhoneAgreement, nearestSlimeMm, seamContinuity, startTrace, stopTrace, type SeamStats, type Sample } from './support/rally.js';

/**
 * R3.3 (v2): the volleyball keeps its height and velocity when it passes from one phone to the next, with no jump above 4 mm.
 * Scripted players (support/bot.ts) rally the ball with real swipe-hook hits, so the ball crosses every seam on its own:
 *   2 phones: the net seam. 3 phones: net + the two cyan teammates' seam. 4 phones: net + both teammate seams (Coral phone 1 <-> 2, Cyan 3 <-> 4).
 * The analysis uses the frames each page really rendered (interpolated, ~100 ms in the past), excluding the instants the ball
 * is struck, bumped or bounced.
 */
const MAX_JUMP_MM = 4;

function combine(perPhone: SeamStats[][]): SeamStats[] {
  return perPhone[0]!.map((_, i) => {
    const all = perPhone.map((p) => p[i]!);
    const worst = all.reduce((a, b) => (b.maxJumpMm > a.maxJumpMm ? b : a));
    return {
      seam: i,
      kind: all[0]!.kind,
      pairs: all.reduce((s, x) => s + x.pairs, 0),
      right: Math.max(...all.map((x) => x.right)),
      left: Math.max(...all.map((x) => x.left)),
      maxJumpMm: worst.maxJumpMm,
      skippedNearContact: all.reduce((s, x) => s + x.skippedNearContact, 0),
      maxJumpNearContactMm: Math.max(...all.map((x) => x.maxJumpNearContactMm)),
      worst: worst.worst,
    };
  });
}

for (const n of [2, 3, 4]) {
  test(`${n} phones: the volleyball crosses every seam between phones without a jump`, async ({ browser }) => {
    test.setTimeout(170_000);
    // DPR 1: software-rendered headless Chromium cannot draw several 2x Phaser canvases fast enough to sample the ball densely.
    const { phones } = await reachGame(browser, n, { dpr: 1 });
    try {
      const court = phones[0]!.court as Court;
      expect(court).toBeTruthy();
      const seams = court.rects.slice(0, -1).map((r, i) => ({ i, centre: (r.x + r.w + court.rects[i + 1]!.x) / 2, teammates: r.team === court.rects[i + 1]!.team }));
      for (const p of phones) await startBot(p, { miss: 0.05, awayProb: 0.45 });
      await waitFrame(phones[0]!, (f) => f.phase === 'rally', 15_000);
      await Promise.all(phones.map(startTrace));

      // Live coverage counter: sign changes of (ball.x - seam centre) seen by polling phone 1's frames while the rally is on.
      const seen = seams.map(() => ({ right: 0, left: 0 }));
      let prev: { x: number; tick: number } | null = null;
      const t0 = Date.now();
      const covered = (): boolean => seams.every((s, k) => (s.teammates ? seen[k]!.right + seen[k]!.left >= 2 : seen[k]!.right >= 1 && seen[k]!.left >= 1));
      while (Date.now() - t0 < 110_000 && (Date.now() - t0 < 10_000 || !covered())) {
        const f = await phones[0]!.frame();
        if (f && f.phase === 'rally' && !f.paused) {
          if (prev && f.tick > prev.tick && Math.abs(f.ball.x - prev.x) < 60) {
            seams.forEach((s, k) => {
              if (prev!.x < s.centre && f.ball.x >= s.centre) seen[k]!.right++;
              else if (prev!.x >= s.centre && f.ball.x < s.centre) seen[k]!.left++;
            });
          }
          prev = { x: f.ball.x, tick: f.tick };
        } else prev = null;
        await sleep(60);
      }
      const durationS = (Date.now() - t0) / 1000;
      // Screenshots of every phone while the rally is on (one of them usually shows the ball).
      for (const p of phones) await p.shot(`n${n}-rally`);
      const traces: Sample[][] = await Promise.all(phones.map(stopTrace));
      const stats = await Promise.all(phones.map(botStats));
      await Promise.all(phones.map(stopBot));

      const events = phones[0]!.simEvents();
      const contacts = contactTicksOf(events);
    // Two phones' interpolations of the same tick; silent resting contacts (no event) can't be excluded, so allow 6 mm.
    // The user-visible requirement (no jump > 4 mm on one phone) is checked separately with MAX_JUMP_MM.
    const AGREE_MM = 6;
      // Strict: every pair outside the evented contacts. Asserted: additionally without pairs where the ball is within reach of a slime or the net
      // body, where a soft contact (a bump slower than 60 mm/s emits no event) legitimately changes the ball's velocity inside the pair.
      const perSeamStrict = combine(traces.map((t) => seamContinuity(t, court, contacts)));
      const perSeam = combine(traces.map((t) => seamContinuity(t, court, contacts, true)));

      // Evidence for any pair that still looks like a jump: the events and the rendered samples around it.
      const diag = perSeam
        .filter((s) => s.maxJumpMm > 2.5 && s.worst)
        .map((s) => {
          const w = s.worst!;
          const ownTrace = traces.find((t) => t.some((x) => x.tick === w.tickA)) ?? [];
          return {
            seam: s.seam,
            worst: w,
            events: events.filter((e) => e.tick >= w.tickA - 14 && e.tick <= w.tickB + 14).map((e) => ({ tick: e.tick, ...e.ev })),
            samples: ownTrace.filter((x) => x.tick >= w.tickA - 8 && x.tick <= w.tickB + 8).map((x) => ({ t: Number(x.tick.toFixed(2)), x: Number(x.x.toFixed(1)), y: Number(x.y.toFixed(1)), vx: Number(x.vx.toFixed(0)), vy: Number(x.vy.toFixed(0)), slime: Number(nearestSlimeMm(x).toFixed(1)) })),
          };
        });
      if (diag.length) record(`cross.n${n}.diag`, diag);

      // Adjacent phones agree about where the ball was at the same sim tick (away from contacts).
      const idToPhone = new Map<string, Phone>();
      for (const p of phones) idToPhone.set(await p.playerId(), p);
      const agreement = court.rects.slice(0, -1).map((r, i) => {
        const a = traces[phones.indexOf(idToPhone.get(r.playerId)!)]!;
        const b = traces[phones.indexOf(idToPhone.get(court.rects[i + 1]!.playerId)!)]!;
        return { seam: i, ...crossPhoneAgreement(a, b, contacts, court), strict: crossPhoneAgreement(a, b, contacts) };
      });

      const hits = events.filter((e) => e.ev.type === 'hit');
      const hitters = [...new Set(hits.map((h) => h.ev.playerId as string))];
      record(`cross.n${n}`, {
        durationS: Number(durationS.toFixed(1)),
        hitEvents: hits.length,
        distinctHitters: hitters.length,
        netCrossEvents: events.filter((e) => e.ev.type === 'cross').length,
        points: events.filter((e) => e.ev.type === 'point').length,
        seams: perSeam.map((s, k) => ({ seam: s.seam, kind: s.kind, pairs: s.pairs, crossingsLeftToRight: s.right, crossingsRightToLeft: s.left, maxJumpMm: Number(s.maxJumpMm.toFixed(3)), worst: s.worst, skippedNearContact: s.skippedNearContact, maxJumpNearContactMm: Number(s.maxJumpNearContactMm.toFixed(3)), strictMaxJumpMm: Number(perSeamStrict[k]!.maxJumpMm.toFixed(3)), strictWorst: perSeamStrict[k]!.worst })),
        agreement: agreement.map((a) => ({ seam: a.seam, compared: a.compared, maxDiffMm: Number(a.maxDiffMm.toFixed(3)), worst: a.worst, skippedNearContact: a.skippedNearContact, maxDiffNearContactMm: Number(a.maxDiffNearContactMm.toFixed(3)), strictCompared: a.strict.compared, strictMaxDiffMm: Number(a.strict.maxDiffMm.toFixed(3)), strictWorst: a.strict.worst })),
        samplesPerPhone: traces.map((t) => t.length),
        renderFpsPerPhone: phones.map((p) => Number(p.renderFps.toFixed(1))),
        botStats: stats,
        screenshots: phones.map((p) => path.relative(QA_DIR, path.join(QA_DIR, `n${n}-rally-phone${p.index}.png`))),
      });

      for (const s of perSeam) {
        expect.soft(s.pairs, `seam ${s.seam} (${s.kind}): evaluated sample pairs near the seam`).toBeGreaterThanOrEqual(4);
        expect.soft(s.right + s.left, `seam ${s.seam} (${s.kind}): the ball crossed it`).toBeGreaterThanOrEqual(1);
        expect.soft(s.maxJumpMm, `seam ${s.seam} (${s.kind}) max jump (mm); worst ${JSON.stringify(s.worst)}`).toBeLessThanOrEqual(MAX_JUMP_MM);
      }
      for (const a of agreement) {
        expect.soft(a.compared, `seam ${a.seam}: compared samples`).toBeGreaterThanOrEqual(4);
        expect.soft(a.maxDiffMm, `seam ${a.seam}: neighbours disagree about the ball position at the same tick (mm)`).toBeLessThanOrEqual(AGREE_MM);
      }
      // Teammates: the ball went from the first coral phone to the second (left to right) at least once in the 2v2 case.
      if (n === 4) {
        expect.soft(perSeam[0]!.right, 'Coral phone 1 -> phone 2 (teammates, left to right)').toBeGreaterThanOrEqual(1);
        expect.soft(perSeam[2]!.right + perSeam[2]!.left, 'Cyan phone 3 <-> 4 (teammates)').toBeGreaterThanOrEqual(1);
      }
      expectNoPageErrors(phones);
    } finally {
      await closeAll(phones);
    }
  });
}

