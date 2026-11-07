import { BALL_RADIUS_MM } from '@mobop/sim';
import { expect, test, type Page } from '@playwright/test';
import { assemble, closeAll, newPhones, placeAll, reachGame, readyAndStart, record, sleep, waitFrame, type Phone } from './support/phone.js';
import { startTrace, stopTrace } from './support/rally.js';

/** Checks added for the fix wave: QA-3 toasts, QA-7 drawn ball clamped to the court, QA-9 back button on the arrange screen, hook court(). */

type ToastLog = { __toastLog?: string[] };

/** Records the text of every toast that ever appears on the page (a toast that fades in 2.6 s would be missed by a single read). */
async function logToasts(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as ToastLog;
    const log: string[] = [];
    w.__toastLog = log;
    const read = (): void => {
      for (const el of Array.from(document.querySelectorAll('[data-testid="toast"]'))) {
        const t = el.textContent?.trim() ?? '';
        if (t && !log.includes(t)) log.push(t);
      }
    };
    new MutationObserver(read).observe(document.body, { subtree: true, childList: true, characterData: true });
    read();
  });
}
const toastLog = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as ToastLog).__toastLog ?? []);

test('QA-3 no "joined / left" toast in the lobby or on the arrange screen; errors stack at the top and never cover the controls', async ({ browser }) => {
  test.setTimeout(120_000);
  const phones = await newPhones(browser, 4);
  const [fifth] = await newPhones(browser, 1);
  try {
    const [host, p2, p3, p4] = phones as [Phone, Phone, Phone, Phone];
    const code = await host.createRoom();
    await logToasts(host.page);
    await p2.joinByTyping(code);
    await p3.joinByLink(code);
    await p4.joinByLink(code);
    await expect(host.tid('lobby-count')).toHaveText(/^4 \/ 4/);
    await sleep(800);
    await expect(host.tid('toast')).toHaveCount(0);
    await host.shot('toast-lobby-4-joined');

    // Someone leaves the room (lobby back button) and someone else takes the seat, all in the lobby.
    await p4.page.getByRole('button', { name: 'Leave room' }).click();
    await expect(host.tid('lobby-count')).toHaveText(/^3 \/ 4/);
    await sleep(800);
    await expect(host.tid('toast')).toHaveCount(0);

    // A 5th phone gets "room full"? Not yet (3 / 4): re-add a 4th so the room is full again.
    const [p4b] = await newPhones(browser, 1);
    try {
      await p4b!.joinByLink(code);
      await expect(host.tid('lobby-count')).toHaveText(/^4 \/ 4/);

      // Error toasts: top of the screen (y about 56), at most two, not over the code field or the JOIN button.
      await fifth!.startJoinByTyping(code);
      const toast = fifth!.tid('toast').filter({ hasText: 'That room is full.' });
      await expect(toast).toBeVisible();
      await fifth!.tid('btn-join').click();
      await fifth!.tid('btn-join').click();
      await sleep(400);
      expect(await fifth!.tid('toast').count(), 'errors stack: at most 2 visible').toBeLessThanOrEqual(2);
      const box = (await fifth!.tid('toast').first().boundingBox())!;
      const others = await Promise.all(['code-input', 'btn-join', 'btn-create'].map(async (id) => ({ id, box: await fifth!.tid(id).first().boundingBox().catch(() => null) })));
      const overlaps = others.filter((o) => o.box && o.box.x < box.x + box.width && o.box.x + o.box.width > box.x && o.box.y < box.y + box.height && o.box.y + o.box.height > box.y).map((o) => o.id);
      await fifth!.shot('toast-error-top');
      record('toasts', { errorToastTopPx: Math.round(box.y), errorToastHeightPx: Math.round(box.height), overlapping: overlaps, visibleErrors: await fifth!.tid('toast').count() });
      expect(box.y, 'error toast top (y about 56)').toBeGreaterThanOrEqual(47);
      expect(box.y).toBeLessThanOrEqual(70);
      expect(overlaps, 'error toast overlaps controls').toEqual([]);

      // Arrange screen: no roster toast either.
      const all = [host, p2, p3, p4b!];
      await readyAndStart(all);
      await sleep(800);
      for (const p of all) await expect(p.tid('toast')).toHaveCount(0);
      await host.shot('toast-arrange-none');
      expect(await toastLog(host.page), 'every toast the host ever saw in the lobby and arrange screens').toEqual([]);
    } finally {
      await closeAll([p4b!]);
    }
  } finally {
    await closeAll([...phones, fifth!]);
  }
});

test('QA-9 the arrange screen has a back button that returns the whole room to the lobby, even while waiting for others', async ({ browser }) => {
  test.setTimeout(90_000);
  const { phones } = await assemble(browser, 3);
  try {
    const [p1, p2, p3] = phones as [Phone, Phone, Phone];
    await readyAndStart(phones);
    const back = p1.tid('btn-arrange-back');
    await expect(back).toBeVisible();
    await expect(back).toBeEnabled();
    const box = (await back.boundingBox())!;
    expect(box.width, 'hit area width').toBeGreaterThanOrEqual(55.5);
    expect(box.height, 'hit area height').toBeGreaterThanOrEqual(55.5);
    await p1.shot('arrange-back-button');

    // Two phones confirm; the third never does. The waiting phone can still leave.
    await p1.tid('btn-placed').click();
    await p2.tid('btn-placed').click();
    await expect(p1.tid('btn-placed')).toHaveText(/WAITING/);
    await expect(back).toBeEnabled();
    await p1.shot('arrange-waiting-with-back');
    await back.click();
    for (const p of phones) await p.tid('screen-lobby').waitFor({ timeout: 10_000 });
    for (const p of phones) await expect(p.tid('lobby-count')).toHaveText(/^3 \/ 4 · 0 ready/);
    await p3.shot('arrange-back-lobby');
    record('arrangeBack', { hitAreaPx: [Math.round(box.width), Math.round(box.height)], returnedToLobby: true });

    // The room works again: ready up, start, the arrange screen is back.
    await readyAndStart(phones);
    await expect(p2.tid('btn-arrange-back')).toBeVisible();
    // A non-host phone can use it too.
    await p2.tid('btn-arrange-back').click();
    for (const p of phones) await p.tid('screen-lobby').waitFor({ timeout: 10_000 });
  } finally {
    await closeAll(phones);
  }
});

test('QA-7 the drawn ball stays inside the court (floor and outer walls) on starved 2x pages with 4 phones', async ({ browser }) => {
  test.setTimeout(150_000);
  const { phones } = await reachGame(browser, 4, { dpr: 2 });
  try {
    const court = (await phones[0]!.hookCourt())!;
    expect(court, 'debug hook court()').toBeTruthy();
    for (const p of phones) expect(await p.hookCourt(), `${p.label}: hook court() equals game:layout`).toEqual(p.court);
    await waitFrame(phones[0]!, (f) => f.phase === 'rally', 20_000);
    await Promise.all(phones.map(startTrace));
    // Untouched: Bloop is served and falls to the floor. Trace at least 3 floor contacts (3 points) and at least 12 s.
    const t0 = Date.now();
    while (Date.now() - t0 < 60_000 && (Date.now() - t0 < 12_000 || phones[0]!.simEvents().filter((e) => e.ev.type === 'floor').length < 3)) await sleep(250);
    const traces = await Promise.all(phones.map(stopTrace));
    const R = BALL_RADIUS_MM;
    const all = traces.flat();
    const maxSinkMm = Math.max(0, ...all.map((s) => s.y + R - court.floorY));
    const maxWallMm = Math.max(0, ...all.map((s) => Math.max(R - s.x, s.x + R - court.width)));
    const atFloor = all.filter((s) => s.y + R >= court.floorY - 0.5).length;
    const fps = phones.map((p) => Number(p.renderFps.toFixed(1)));
    record('qa7.floorClamp', { samples: all.length, floorEvents: phones[0]!.simEvents().filter((e) => e.ev.type === 'floor').length, samplesAtFloor: atFloor, maxSinkBelowFloorMm: Number(maxSinkMm.toFixed(3)), maxPastWallMm: Number(maxWallMm.toFixed(3)), renderFps: fps });
    expect(all.length, 'enough samples').toBeGreaterThan(100);
    expect(atFloor, 'samples taken while Bloop lay on the floor (the clamp was exercised)').toBeGreaterThan(0);
    expect(maxSinkMm, 'ball drawn below the floor surface (mm)').toBeLessThanOrEqual(0.01);
    expect(maxWallMm, 'ball drawn past an outer wall (mm)').toBeLessThanOrEqual(0.01);
  } finally {
    await closeAll(phones);
  }
});

test('hook court() matches the layout received over the socket (2 phones)', async ({ browser }) => {
  test.setTimeout(60_000);
  const { phones } = await assemble(browser, 2);
  try {
    await readyAndStart(phones);
    await placeAll(phones);
    for (const p of phones) expect(await p.hookCourt()).toEqual(p.court);
  } finally {
    await closeAll(phones);
  }
});
