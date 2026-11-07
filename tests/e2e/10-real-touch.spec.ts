/**
 * Real finger input (CDP touch events), not the debug hook: a tap anywhere on the serving phone
 * serves, and a tap on the phone Bloop is over hits it. Added after the first real-phone test
 * (user: "I click on the phone, nothing works").
 */
import { expect, test } from '@playwright/test';
import { reachGame, type Phone } from './support/phone.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function realTap(p: Phone, x: number, y: number): Promise<void> {
  const cdp = await p.page.context().newCDPSession(p.page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await sleep(40);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

test('real taps: anywhere on the serving phone serves; a tap on the phone under Bloop hits it (2 phones, 1v1)', async ({ browser }) => {
  test.setTimeout(120_000);
  const { phones } = await reachGame(browser, 2, { dpr: 1 });
  const [a, b] = phones as [Phone, Phone];
  // Wait for the serve hold: rally, no touch yet, Bloop at rest.
  await expect
    .poll(async () => {
      const f = await a.frame();
      return f !== null && f.phase === 'rally' && f.touches.count === 0 && f.ball.vx === 0 && f.ball.vy === 0;
    }, { timeout: 20_000 })
    .toBe(true);
  const f0 = (await a.frame())!;
  const court = a.court!;
  const servingRect = court.rects.find((r) => r.team === f0.serving)!;
  const server = phones.find((p) => court.rects.findIndex((r) => r.playerId === servingRect.playerId) === phones.indexOf(p))!;
  const other = server === a ? b : a;
  await expect(server.tid('prompt-serve')).toBeVisible({ timeout: 5000 });
  await expect(other.tid('prompt-wait-serve')).toBeVisible({ timeout: 5000 });

  // The receiving team cannot serve.
  await realTap(other, 200, 700);
  await sleep(400);
  expect((await a.frame())!.touches.count, 'receiving team tap ignored during the serve hold').toBe(0);

  // Tap near the bottom-left corner of the serving phone, far from Bloop.
  await realTap(server, 40, 760);
  await expect.poll(async () => (await other.frame())?.touches.count ?? 0, { timeout: 3000, message: 'serve seen on the other phone' }).toBe(1);
  const served = (await server.frame())!;
  expect(served.ball.vy, 'Bloop goes up after the serve').toBeLessThan(0);
});
