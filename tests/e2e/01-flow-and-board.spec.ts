import { expect, test } from '@playwright/test';
import { assemble, closeAll, expectNoPageErrors, record, sleep, type Frame, type Phone } from './support/phone.js';

/**
 * v2: teams are automatic. 2 players = 1v1, 3 = 1v2 (Coral x1, Cyan x2), 4 = 2v2. The lobby shows "TEAMS · NvM" and a phone-row
 * diagram instead of a team switch. The gameplay HUD is the two score pills plus "FIRST TO N" (no timer, no touch pips, no prompts).
 */
const FORMAT: Record<number, { coral: number; cyan: number; text: string }> = {
  2: { coral: 1, cyan: 1, text: '1V1' },
  3: { coral: 1, cyan: 2, text: '1V2' },
  4: { coral: 2, cyan: 2, text: '2V2' },
};

for (const n of [2, 3, 4]) {
  const fmt = FORMAT[n]!;
  test.describe(`${n} phones (${fmt.text})`, () => {
    test(`create, join, ready, start, arrange, place, game; automatic teams ${fmt.coral} Coral v ${fmt.cyan} Cyan; shared board`, async ({ browser }) => {
      test.setTimeout(120_000);
      const { phones, code } = await assemble(browser, n);
      try {
        const host = phones[0]!;
        // R2.1/R2.2: a 4-letter code from the allowed alphabet, everybody seated.
        expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/);
        for (const p of phones) {
          await expect(p.tid('player-row')).toHaveCount(n);
          await expect(p.tid('lobby-count')).toHaveText(new RegExp(`^${n} / 4 · 0 ready`));
        }
        await expect(host.tid('qr-card')).toBeVisible();

        // Automatic teams: the server's room:state is the truth; the lobby must agree with it.
        await expect.poll(() => phones.every((p) => p.roomState()?.players.length === n)).toBe(true);
        const room = host.roomState()!;
        expect(room.players.filter((p) => p.team === 0), 'Coral players').toHaveLength(fmt.coral);
        expect(room.players.filter((p) => p.team === 1), 'Cyan players').toHaveLength(fmt.cyan);
        for (const p of phones) expect(p.roomState()!.players.map((x) => `${x.id}:${x.team}:${x.slot}`).sort()).toEqual(room.players.map((x) => `${x.id}:${x.team}:${x.slot}`).sort());
        // Coral phones are the left slots.
        expect(room.players.filter((p) => p.team === 0).map((p) => p.slot).sort()).toEqual(Array.from({ length: fmt.coral }, (_, i) => i));

        for (const p of phones) {
          await expect(p.tid('lobby-format')).toHaveText(`TEAMS · ${fmt.text}`);
          await expect(p.tid('court-row')).toBeVisible();
          await expect(p.tid('court-row-you')).toHaveCount(1);
          await expect(p.tid('court-row-phone')).toHaveCount(n - 1);
          await expect(p.tid('court-row-net')).toHaveCount(1);
          // No team switch: the only button in a player row is the own READY toggle, and nothing on the screen offers a team change.
          await expect(p.page.getByRole('button', { name: /team|switch/i })).toHaveCount(0);
          await expect(p.tid('player-row').locator('button')).toHaveCount(1);
        }
        await host.shot(`n${n}-lobby-all-joined`);

        const slotOf = new Map<string, { slot: number; team: 0 | 1 }>();
        for (const p of phones) {
          const id = await p.playerId();
          const row = room.players.find((x) => x.id === id)!;
          slotOf.set(p.label, { slot: row.slot, team: row.team });
        }

        // Start stays disabled until every player is ready (R2.4).
        for (const g of phones.slice(1)) await g.tid('btn-ready').click();
        await expect(host.tid('btn-ready')).toBeVisible();
        await expect(host.tid('btn-start')).toHaveCount(0);
        await host.tid('btn-ready').click();
        await expect(host.tid('btn-start')).toBeEnabled();
        await host.shot(`n${n}-lobby-all-ready`);
        await host.tid('btn-start').click();
        for (const p of phones) await p.tid('screen-arrange').waitFor();

        // Arrange screen: "Phone k of N", team text, alignment stripes only on edges that touch a neighbour (R3.1).
        for (const p of phones) {
          const { slot, team } = slotOf.get(p.label)!;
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
        const idsInSlotOrder = await Promise.all(phones.map(async (p) => [slotOf.get(p.label)!.slot, await p.playerId()] as const));
        idsInSlotOrder.sort((a, b) => a[0] - b[0]);
        expect(court0.rects.map((r) => r.playerId)).toEqual(idsInSlotOrder.map((x) => x[1]));
        for (let i = 1; i < n; i++) {
          const prev = court0.rects[i - 1]!;
          expect(court0.rects[i]!.x).toBeCloseTo(prev.x + prev.w + court0.gapMm, 3);
        }
        expect(court0.rects.filter((r) => r.team === 0)).toHaveLength(fmt.coral);
        expect(court0.rects.filter((r) => r.team === 1)).toHaveLength(fmt.cyan);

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
          if (new Set(s.frames.map((f) => f.phase)).size === 1) {
            expect(new Set(s.frames.map((f) => f.score.join('-'))).size, 'scores identical on all phones').toBe(1);
          }
          // v2 snapshots carry one slime per phone plus the ball.
          for (const f of s.frames) expect(f.players, 'one slime per phone').toHaveLength(n);
        }
        const sorted = [...spreads].sort((a, b) => a - b);
        const medianSpread = sorted[Math.floor(sorted.length / 2)]!;
        const maxTickSpread = sorted[sorted.length - 1]!;
        record(`board.n${n}`, { format: fmt.text, tickSpreadSeries: spreads.map((s) => Number(s.toFixed(1))), medianTickSpread: Number(medianSpread.toFixed(2)), maxTickSpread: Number(maxTickSpread.toFixed(2)) });
        expect(medianSpread, 'median tick spread between phones, normalised to one instant (ticks)').toBeLessThanOrEqual(6);
        expect(maxTickSpread, 'worst tick spread in the first seconds of the match (ticks)').toBeLessThanOrEqual(30);

        // HUD (v2 mock): score pills + FIRST TO N. No timer, no touch pips, no TAP!/serve prompts.
        for (const p of phones) {
          await expect(p.tid('score-coral')).toBeVisible();
          await expect(p.tid('score-cyan')).toBeVisible();
          await expect(p.tid('goal-pill')).toContainText(/FIRST TO \d+/);
          await expect(p.tid('timer')).toHaveCount(0);
          await expect(p.tid('touch-pips')).toHaveCount(0);
          await expect(p.page.locator('[data-testid^="prompt"]')).toHaveCount(0);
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
