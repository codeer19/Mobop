import { expect, test } from '@playwright/test';
import { assemble, closeAll, expectNoPageErrors, record, sleep, type Frame, type Phone } from './support/phone.js';

/** Expected left-to-right slot of each join-order phone: coral (joined 1st, 3rd) first, then cyan (2nd, 4th). */
function expectedSlots(n: number): { slot: number; team: 0 | 1 }[] {
  const joinTeams = Array.from({ length: n }, (_, i) => (i % 2 === 0 ? 0 : 1) as 0 | 1);
  const order = [...joinTeams.keys()].sort((a, b) => joinTeams[a]! - joinTeams[b]! || a - b);
  return joinTeams.map((team, i) => ({ team, slot: order.indexOf(i) }));
}

for (const n of [2, 3, 4]) {
  test.describe(`${n} phones${n === 3 ? ' (2 v 1)' : n === 4 ? ' (2 v 2)' : ' (1 v 1)'}`, () => {
    test(`create, join, ready, start, arrange, place, game; shared board`, async ({ browser }) => {
      test.setTimeout(120_000);
      const { phones, code } = await assemble(browser, n);
      try {
        const host = phones[0]!;
        // Requirement R2.1/R2.2: a 4-letter code from the allowed alphabet, everybody seated.
        expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/);
        for (const p of phones) {
          await expect(p.tid('player-row')).toHaveCount(n);
          await expect(p.tid('lobby-count')).toHaveText(new RegExp(`^${n} / 4 · 0 ready`));
        }
        await expect(host.tid('qr-card')).toBeVisible();
        const teamChips = await host.tid('player-row').count();
        expect(teamChips).toBe(n);
        await host.shot(`n${n}-lobby-all-joined`);

        // Teams auto-balance: 2 v 1 for three players, 2 v 2 for four.
        const slots = expectedSlots(n);

        // Start stays disabled until every player is ready (R2.4).
        for (const g of phones.slice(1)) await g.tid('btn-ready').click();
        await expect(host.tid('btn-ready')).toBeVisible();
        await host.tid('btn-ready').click();
        await expect(host.tid('btn-start')).toBeEnabled();
        await host.shot(`n${n}-lobby-all-ready`);
        await host.tid('btn-start').click();
        for (const p of phones) await p.tid('screen-arrange').waitFor();

        // Arrange screen: "Phone k of N", team text, alignment stripes only on edges that touch a neighbour (R3.1).
        for (const p of phones) {
          const { slot, team } = slots[p.index - 1]!;
          await expect(p.tid('position-badge').getByRole('img')).toHaveAttribute('aria-label', `Phone ${slot + 1} of ${n}`);
          await expect(p.tid('arrange-team')).toHaveText(team === 0 ? /TEAM CORAL/ : /TEAM CYAN/);
          await expect(p.tid('stripe-left')).toHaveCount(slot > 0 ? 1 : 0);
          await expect(p.tid('stripe-right')).toHaveCount(slot < n - 1 ? 1 : 0);
          await p.shot(`n${n}-arrange`);
        }

        // Every phone received the same court layout, left to right in slot order, widths from the viewport.
        await expect.poll(async () => phones.every((p) => p.court !== null)).toBe(true);
        const court0 = phones[0]!.court!;
        for (const p of phones) expect(p.court).toEqual(court0);
        expect(court0.rects).toHaveLength(n);
        const idsInSlotOrder = await Promise.all(phones.map(async (p) => [slots[p.index - 1]!.slot, await p.playerId()] as const));
        idsInSlotOrder.sort((a, b) => a[0] - b[0]);
        expect(court0.rects.map((r) => r.playerId)).toEqual(idsInSlotOrder.map((x) => x[1]));
        for (let i = 1; i < n; i++) {
          const prev = court0.rects[i - 1]!;
          expect(court0.rects[i]!.x).toBeCloseTo(prev.x + prev.w + court0.gapMm, 3);
        }
        expect(court0.rects.filter((r) => r.team === 0)).toHaveLength(Math.ceil(n / 2));

        // Confirm placement; the match starts only when the last phone has confirmed (R3.1).
        const [first, ...others] = phones as [Phone, ...Phone[]];
        await first.tid('btn-placed').click();
        await expect(first.tid('btn-placed')).toHaveText(/WAITING/);
        await first.shot(`n${n}-arrange-waiting`);
        await expect(first.tid('screen-game')).toHaveCount(0);
        for (const p of others) await p.tid('btn-placed').click();
        for (const p of phones) await p.tid('screen-game').waitFor();

        // Shared board (R3.2/R4.3): every phone reports the same server state.
        await expect.poll(async () => (await Promise.all(phones.map((p) => p.frame()))).every((f) => f !== null), { timeout: 10_000 }).toBe(true);
        // Read the frames of all phones at (nearly) the same moment, then move every tick to a common wall-clock instant so
        // that slow page responses do not count as disagreement between phones.
        const samples: { ticks: number[]; frames: Frame[] }[] = [];
        for (let i = 0; i < 10; i++) {
          const stamped = await Promise.all(phones.map((p) => p.stampedFrame()));
          if (stamped.every((s) => s.f !== null)) {
            const ref = Math.max(...stamped.map((s) => s.wall));
            samples.push({
              frames: stamped.map((s) => s.f!),
              ticks: stamped.map((s) => s.f!.tick + (s.f!.paused ? 0 : ((ref - s.wall) / 1000) * 60)),
            });
          }
          await sleep(100);
        }
        expect(samples.length).toBeGreaterThanOrEqual(8);
        const spreads: number[] = [];
        for (const s of samples) {
          spreads.push(Math.max(...s.ticks) - Math.min(...s.ticks));
          // Same phase on every phone implies the same score (a point changes both at once).
          if (new Set(s.frames.map((f) => f.phase)).size === 1) {
            expect(new Set(s.frames.map((f) => f.score.join('-'))).size, 'scores identical on all phones').toBe(1);
          }
        }
        const sorted = [...spreads].sort((a, b) => a - b);
        const medianSpread = sorted[Math.floor(sorted.length / 2)]!;
        const maxTickSpread = sorted[sorted.length - 1]!;
        record(`board.n${n}`, { tickSpreadSeries: spreads.map((s) => Number(s.toFixed(1))), medianTickSpread: Number(medianSpread.toFixed(2)), maxTickSpread: Number(maxTickSpread.toFixed(2)) });
        expect(medianSpread, 'median tick spread between phones, normalised to one instant (ticks)').toBeLessThanOrEqual(6);
        expect(maxTickSpread, 'worst tick spread in the first seconds of the match (ticks)').toBeLessThanOrEqual(30);

        // HUD: the match clock shows only on the two phones next to the net.
        const netSide = new Set([court0.rects.findLastIndex((r) => r.team === 0), court0.rects.findIndex((r) => r.team === 1)]);
        for (const p of phones) {
          const slot = slots[p.index - 1]!.slot;
          await expect(p.tid('timer')).toHaveCount(netSide.has(slot) ? 1 : 0);
          await expect(p.tid('touch-pips')).toBeVisible();
          await expect(p.tid('name-pill')).toContainText('YOU');
        }
        await sleep(400);
        for (const p of phones) await p.shot(`n${n}-game-countdown`);
        expectNoPageErrors(phones);
      } finally {
        await closeAll(phones);
      }
    });
  });
}
