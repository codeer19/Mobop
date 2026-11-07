import { expect, test } from '@playwright/test';
import path from 'node:path';
import { QA_DIR, closeAll, expectNoPageErrors, reachGame, record, sleep, waitFrame } from './support/phone.js';
import { ballOnScreen, continuity, crossPhoneAgreement, driveAcrossNet, limeBlob, startTrace, stopTrace, type Sample } from './support/rally.js';

/** R3.3: the ball keeps its height and velocity when it crosses from one phone to the next, with no jump above 4 mm. */
const MAX_JUMP_MM = 4;

for (const n of [2, 3, 4]) {
  test(`${n} phones: Bloop crosses the net from one phone to the next without a jump`, async ({ browser }) => {
    test.setTimeout(120_000);
    // DPR 1 here: software-rendered headless Chromium cannot draw several 2x Phaser canvases fast enough to sample the ball densely.
    const { phones } = await reachGame(browser, n, { dpr: 1 });
    try {
      const court = phones[0]!.court!;
      expect(court).toBeTruthy();
      const ids = await Promise.all(phones.map((p) => p.playerId()));
      const lastCoral = court.rects.findLastIndex((r) => r.team === 0);
      const coralSide = phones[ids.indexOf(court.rects[lastCoral]!.playerId)]!;
      const cyanSide = phones[ids.indexOf(court.rects[lastCoral + 1]!.playerId)]!;
      expect(coralSide).not.toBe(cyanSide);

      await waitFrame(phones[0]!, (f) => f.phase === 'rally', 15_000);
      await Promise.all(phones.map(startTrace));
      await driveAcrossNet(phones, court);

      // Screenshots of the receiving net-side phone after the ball was rendered past the net. Software-rendered headless
      // Chromium takes ~1 s per screenshot with several phones open, so we take a few and accept any in which the
      // frame data says Bloop overlapped the screen for the whole capture.
      await expect.poll(() => coralSide.simEvents().some((e) => e.ev.type === 'cross'), { timeout: 8000 }).toBe(true);
      const cross = coralSide.simEvents().find((e) => e.ev.type === 'cross');
      expect(cross, 'a cross event').toBeTruthy();
      const crossTick = cross!.tick;
      const hit = [...coralSide.simEvents()].reverse().find((e) => e.ev.type === 'hit' && e.tick <= crossTick);
      expect(hit, 'a hit before the cross').toBeTruthy();
      const hitTick = hit!.tick;
      const hitterRect = court.rects.find((r) => r.playerId === hit!.ev.playerId)!;
      expect(cross!.ev.toTeam).toBe(hitterRect.team === 0 ? 1 : 0);
      const receiving = hitterRect.team === 0 ? cyanSide : coralSide;
      const sending = hitterRect.team === 0 ? coralSide : cyanSide;
      const recvRect = court.rects.find((r) => r.playerId === ids[phones.indexOf(receiving)])!;

      let seenLime = 0;
      let qualifying = 0;
      for (let i = 0; i < 4; i++) {
        const f0 = await receiving.frame();
        const png = await receiving.page.screenshot({ path: path.join(QA_DIR, `n${n}-cross-after${i}-phone${receiving.index}.png`) });
        const f1 = await receiving.frame();
        if (f0 && f1 && f1.phase === 'rally' && ballOnScreen(recvRect, 390, 844, f0.ball.x, f0.ball.y) && ballOnScreen(recvRect, 390, 844, f1.ball.x, f1.ball.y)) {
          qualifying++;
          seenLime = Math.max(seenLime, (await limeBlob(receiving.page, png, 1)).count);
        }
      }
      if (qualifying > 0) expect.soft(seenLime, 'lime (Bloop) pixels on the receiving net-side phone while the data puts Bloop on its screen').toBeGreaterThan(400);
      else test.info().annotations.push({ type: 'note', description: 'no screenshot was taken while Bloop was on the receiving screen (slow software rendering); visual check inconclusive' });

      await sending.page.screenshot({ path: path.join(QA_DIR, `n${n}-cross-after-sending-phone${sending.index}.png`) });
      await sleep(300);
      const traces: Sample[][] = await Promise.all(phones.map(stopTrace));
      const simEvents = coralSide.simEvents(); // complete now: includes the contacts after the cross

      // Continuity per phone (R3.3) between the hit and shortly after the cross. Hits, walls, net and floor contacts
      // legitimately change the velocity, so the window ends before the first of those that follows the hit.
      const nextContact = simEvents.find((e) => e.tick > hitTick && ['hit', 'wall', 'net', 'floor', 'point'].includes(e.ev.type))?.tick ?? Infinity;
      const windowEnd = Math.min(crossTick + 90, nextContact - 6);
      const perPhone = traces.map((t, i) => ({
        phone: phones[i]!.label,
        all: continuity(t),
        window: continuity(t, [hitTick + 5, windowEnd]),
      }));
      for (const c of perPhone) {
        expect.soft(c.window.pairs, `${c.phone} evaluated sample pairs between hit and cross`).toBeGreaterThanOrEqual(2);
        expect.soft(c.window.maxJumpMm, `${c.phone} max jump (mm) between hit and cross; worst: ${JSON.stringify(c.window.worst)}`).toBeLessThanOrEqual(MAX_JUMP_MM);
      }

      // The two net-side phones agree on where the ball was at the same sim tick.
      const tCoral = traces[phones.indexOf(coralSide)]!;
      const tCyan = traces[phones.indexOf(cyanSide)]!;
      const agree = crossPhoneAgreement(
        tCoral.filter((s) => s.tick >= hitTick + 5 && s.tick <= windowEnd),
        tCyan,
      );
      expect.soft(agree.compared, 'compared samples').toBeGreaterThanOrEqual(4);
      expect.soft(agree.maxDiffMm, 'net-side phones disagree about the ball position at the same tick (mm)').toBeLessThanOrEqual(MAX_JUMP_MM);

      // Height and velocity at the moment of the cross, as seen by each net-side phone.
      const near = (t: Sample[]) => t.reduce((best, s) => (Math.abs(s.tick - crossTick) < Math.abs(best.tick - crossTick) ? s : best), t[0]!);
      const a = near(traces[phones.indexOf(sending)]!);
      const b = near(traces[phones.indexOf(receiving)]!);

      // How far an extrapolated frame drew Bloop below the floor surface (renderer overshoot when a snapshot is late).
      const maxFloorSinkMm = Math.max(0, ...traces.flat().map((s) => s.y + 8 - court.floorY));

      record(`cross.n${n}`, {
        hitter: phones.find((p, i) => ids[i] === hit!.ev.playerId)?.label,
        hitTick,
        crossTick,
        windowTicks: [hitTick + 5, windowEnd],
        windowPairs: perPhone.map((p) => p.window.pairs),
        dataSamplesPerPhone: traces.map((t) => t.length),
        renderFpsPerPhone: phones.map((p) => Number(p.renderFps.toFixed(1))),
        maxJumpMmBetweenHitAndCross: Number(Math.max(...perPhone.map((p) => p.window.maxJumpMm)).toFixed(3)),
        crossPhoneMaxDiffMm: Number(agree.maxDiffMm.toFixed(3)),
        crossPhoneCompared: agree.compared,
        ballAtCrossSending: { y: Number(a.y.toFixed(1)), vx: Number(a.vx.toFixed(1)), vy: Number(a.vy.toFixed(1)) },
        ballAtCrossReceiving: { y: Number(b.y.toFixed(1)), vx: Number(b.vx.toFixed(1)), vy: Number(b.vy.toFixed(1)) },
        screenshotsWithBloopOnScreen: qualifying,
        maxLimePixelsSeen: seenLime,
        maxFloorSinkMm: Number(maxFloorSinkMm.toFixed(2)),
      });
      expectNoPageErrors(phones);
    } finally {
      await closeAll(phones);
    }
  });
}
