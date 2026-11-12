import { expect, test } from '@playwright/test';
import {
  assemble,
  closeAll,
  expectNoNewPageErrors,
  newPhones,
  placeAll,
  readyAndStart,
  reachGame,
  record,
  sleep,
  type Phone,
} from './support/phone.js';
import { chaseFrame, reachChase, waitChase, waitOver, waitRun } from './support/chase.js';
import { installChaseTools, startChaseBot, stopChaseBot } from './support/chase-bot.js';

/**
 * Arcade home + navigation (requirements R1, R4, R5; brief items 1-5). Every phone is its own browser context (390x844).
 * Screenshots: docs/qa/2026-11-07-ghost-chase/.
 */

async function canvasCount(p: Phone): Promise<number> {
  return p.page.evaluate(() => document.querySelectorAll('canvas').length);
}
async function hasGlobal(p: Phone, name: string): Promise<boolean> {
  return p.page.evaluate((n) => (window as unknown as Record<string, unknown>)[n] !== undefined, name);
}

test('1 the app opens on the arcade home: a card per game, coming-soon is not playable, nothing auto-opens', async ({ browser }) => {
  const [p] = await newPhones(browser, 1, { dpr: 2 });
  const phone = p!;
  try {
    await phone.goto('/');
    await phone.tid('screen-home').waitFor();
    // no game screen, no Phaser canvas, no sheet, no lobby
    for (const id of ['screen-game', 'screen-lobby', 'screen-arrange', 'sheet-play']) await expect(phone.tid(id)).toHaveCount(0);
    expect(await canvasCount(phone), 'no Phaser canvas on the home screen').toBe(0);
    expect(await hasGlobal(phone, '__mobopChase'), 'no Ghost Chase hook before a chase game is mounted').toBe(false);

    const cards = await phone.page.locator('[data-testid^="game-card-"]').evaluateAll((els) => els.map((e) => ({ id: e.getAttribute('data-testid'), text: (e as HTMLElement).innerText, soon: e.getAttribute('aria-disabled'), buttons: e.querySelectorAll('button').length })));
    record('home.cards', cards);
    expect(cards.map((c) => c.id)).toEqual(['game-card-slime-volley', 'game-card-ghost-chase', 'game-card-bumper-bash', 'game-card-coming-soon']);
    const [sv, gc, bb, soon] = cards as [(typeof cards)[number], (typeof cards)[number], (typeof cards)[number], (typeof cards)[number]];
    expect(bb.text).toMatch(/bumper bash/i);
    expect(bb.text).toMatch(/Crash into your friends\.\s+Don't get knocked out\./);
    expect(bb.buttons, 'Bumper Bash card has one PLAY button').toBe(1);
    expect(sv.text).toMatch(/slime volley/i);
    expect(sv.text).toContain('Swipe, bounce and smash your way to victory.');
    expect(sv.text).toMatch(/2.4 PHONES/);
    expect(gc.text).toMatch(/ghost chase/i);
    expect(gc.text).toContain('Run, jump, slide and survive across every screen.');
    expect(gc.text).toMatch(/2.4 PHONES/);
    expect(sv.buttons, 'Slime Volley card has one PLAY button').toBe(1);
    expect(gc.buttons, 'Ghost Chase card has one PLAY button').toBe(1);
    expect(soon.soon, 'coming-soon card is aria-disabled').toBe('true');
    expect(soon.buttons, 'coming-soon card has no button').toBe(0);
    await expect(phone.tid('btn-play')).toBeVisible();
    await expect(phone.tid('btn-play-ghost-chase')).toBeVisible();
    await expect(phone.tid('btn-settings')).toBeVisible();
    await expect(phone.tid('btn-sound')).toBeVisible();
    await expect(phone.tid('btn-howto')).toBeVisible();
    // no room, so no room chip
    await expect(phone.tid('room-chip')).toHaveCount(0);

    // the coming-soon card does nothing when tapped
    const soonBox = await phone.tid('game-card-coming-soon').boundingBox();
    if (soonBox && soonBox.y + soonBox.height / 2 < 748) await phone.page.touchscreen.tap(soonBox.x + soonBox.width / 2, soonBox.y + soonBox.height / 2);
    await sleep(300);
    await expect(phone.tid('sheet-play')).toHaveCount(0);
    await expect(phone.tid('screen-home')).toBeVisible();

    await phone.shotChase('01-home');
    await phone.page.evaluate(() => document.querySelector('[data-testid="home-scroll"]')?.scrollTo(0, 330));
    await sleep(500);
    await phone.shotChase('02-home-scrolled');
    const reach = await phone.page.evaluate(() => {
      const el = document.querySelector('[data-testid="home-scroll"]');
      return el ? { top: el.scrollTop, scrollable: el.scrollHeight > el.clientHeight } : null;
    });
    record('home.scroll', reach);
    expect(reach?.scrollable, 'the card list scrolls').toBe(true);
    await expect(phone.tid('game-card-coming-soon')).toBeVisible();
    await phone.shotChase('02b-home-scrolled-coming-soon');
    expectNoNewPageErrors([phone]);
  } finally {
    await phone.close();
  }
});

test('2 Slime Volley opens from its card and reaches its match (existing flow), one canvas, no chase leftovers', async ({ browser }) => {
  test.setTimeout(120_000);
  const { phones } = await reachGame(browser, 2, { game: 'slime-volley' });
  try {
    for (const p of phones) {
      await expect(p.tid('screen-game')).not.toHaveAttribute('data-game', 'ghost-chase');
      await expect(p.tid('score-coral')).toBeVisible();
      await expect(p.tid('chase-distance')).toHaveCount(0);
      expect(await canvasCount(p), `${p.label}: exactly one canvas`).toBe(1);
      expect(await hasGlobal(p, '__mobopChase'), `${p.label}: no chase hook`).toBe(false);
      const f = await p.frame();
      expect(f, `${p.label}: slime volley frame`).not.toBeNull();
    }
    expect((await phones[0]!.hudScore()).join('-')).toBe('0-0');
    const rs = phones[0]!.roomState() as unknown as { gameId?: string };
    expect(rs.gameId, 'room:state.gameId').toBe('slime-volley');
    await phones[0]!.shotChase('03-slime-volley-game-phone1');
    expectNoNewPageErrors(phones);
  } finally {
    await closeAll(phones);
  }
});

test('3 Ghost Chase opens from its card; create -> chase lobby; join by typed code (either card) and by link lands in the chase lobby', async ({ browser }) => {
  test.setTimeout(120_000);
  const phones = await newPhones(browser, 3, { dpr: 2 });
  const [a, b, c] = phones as [Phone, Phone, Phone];
  try {
    // card -> play sheet for this game
    await a.goto('/');
    await a.tid('btn-play-ghost-chase').click();
    await a.tid('sheet-play').waitFor();
    await expect(a.tid('sheet-play')).toContainText('Ghost Chase');
    await expect(a.tid('btn-create')).toBeVisible();
    await sleep(500);
    await a.shotChase('04-play-sheet-ghost-chase');
    await a.tid('btn-create').click();
    await a.tid('name-input').fill(a.label);
    await a.tid('btn-name-ok').click();
    await a.tid('screen-lobby').waitFor();
    const code = await a.lobbyCode();
    expect(code).toMatch(/^[A-HJKMNP-Z]{4}$/);
    await expect(a.tid('lobby-format')).toHaveText(/TRACK · 1 PHONE/);
    await expect(a.tid('track-row')).toBeVisible();
    await expect(a.tid('court-row')).toHaveCount(0); // the Slime Volley team diagram is not shown in a chase room
    expect((a.roomState() as unknown as { gameId?: string }).gameId).toBe('ghost-chase');
    // Slime Volley room for contrast: its lobby says TEAMS
    // join by typing the code through the GHOST CHASE card
    await b.joinByTyping(code, 'ghost-chase');
    await expect(b.tid('lobby-format')).toHaveText(/TRACK · 2 PHONES/);
    expect((b.roomState() as unknown as { gameId?: string }).gameId).toBe('ghost-chase');
    // join by typing the code through the SLIME VOLLEY card still lands in the chase lobby (the room decides)
    await c.joinByTyping(code, 'slime-volley');
    await expect(c.tid('lobby-format')).toHaveText(/TRACK · 3 PHONES/);
    expect((c.roomState() as unknown as { gameId?: string }).gameId).toBe('ghost-chase');
    await expect(a.tid('lobby-count')).toHaveText(/^3 \/ 4/);
    await expect(c.tid('track-row')).toBeVisible();
    await sleep(1500);
    await a.shotChase('05-chase-lobby-3-host');

    // a fourth phone joins by link
    const [d] = await newPhones(browser, 1, { dpr: 2 });
    try {
      await d!.joinByLink(code);
      await expect(d!.tid('lobby-format')).toHaveText(/TRACK · 4 PHONES/);
      await expect(d!.tid('track-row')).toBeVisible();
      expect(await d!.page.locator('[data-testid="player-row"]').count()).toBe(4);
      await sleep(1200);
      await d!.shotChase('06-chase-lobby-4-joined-by-link');
    } finally {
      await d!.close();
    }
    expectNoNewPageErrors(phones);
  } finally {
    await closeAll(phones);
  }
});

test('4 Back to Arcade: from the lobby, from the arrange screen (to lobby), and from game over', async ({ browser }) => {
  test.setTimeout(150_000);
  const { phones, code } = await assemble(browser, 3, { game: 'ghost-chase', dpr: 1 });
  const [a, b, c] = phones as [Phone, Phone, Phone];
  try {
    // from the lobby: the back arrow leaves the room and shows the home screen without a canvas
    await c.tid('btn-leave').click();
    await c.tid('screen-home').waitFor();
    expect(await canvasCount(c)).toBe(0);
    await expect(c.tid('room-chip')).toHaveCount(0);
    await expect(a.tid('lobby-count')).toHaveText(/^2 \/ 4/);
    // C rejoins: the chip appears for a player in a room (back at home with a stored seat is not tested here)
    await c.joinByLink(code);
    await expect(a.tid('lobby-count')).toHaveText(/^3 \/ 4/);

    // arrange -> back arrow returns the whole room to the lobby
    await readyAndStart(phones);
    await a.shotChase('07-chase-arrange-3-phone1');
    await b.tid('btn-arrange-back').click();
    for (const p of phones) await p.tid('screen-lobby').waitFor({ timeout: 10_000 });
    await expect(a.tid('lobby-count')).toHaveText(/^3 \/ 4 · 0 ready/);

    // start again, play until the ghost trips (nobody acts), then BACK TO ARCADE from game over
    await readyAndStart(phones);
    await placeAll(phones);
    await waitRun(phones);
    await waitOver(phones, 60_000);
    for (const p of phones) await expect(p.tid('btn-arcade')).toBeVisible();
    await a.tid('btn-arcade').click();
    await a.tid('screen-home').waitFor();
    expect(await canvasCount(a), 'home after game over has no canvas').toBe(0);
    expect(await hasGlobal(a, '__mobopChase'), 'chase hook uninstalled after leaving').toBe(false);
    await expect(a.tid('room-chip')).toHaveCount(0);
    // the others are still on their game over screen (a leave after the run does not pull them out)
    await sleep(500);
    const stillOver = await Promise.all([b, c].map(async (p) => (await p.tid('screen-chase-over').count()) + (await p.tid('screen-lobby').count())));
    record('nav.afterOneLeavesGameOver', { bAndC: stillOver, bLobby: await b.tid('screen-lobby').count(), bOver: await b.tid('screen-chase-over').count() });
    // B and C are now in the lobby; they leave with the lobby back arrow
    for (const p of [b, c]) {
      await p.tid('screen-lobby').waitFor({ timeout: 10_000 });
      await p.tid('btn-leave').click();
      await p.tid('screen-home').waitFor();
      expect(await canvasCount(p)).toBe(0);
    }
    for (const p of phones) if (p.pageErrors.length) console.log('PAGE ERRORS', p.label, JSON.stringify(p.pageErrorDetails, null, 1));
    expectNoNewPageErrors(phones);
  } finally {
    await closeAll(phones);
  }
});

test('5a leaks: Ghost Chase run -> arcade -> Slime Volley match: one canvas, no chase frames or events, correct HUD, no page errors', async ({ browser }) => {
  test.setTimeout(170_000);
  const { phones } = await reachChase(browser, 2);
  const [a, b] = phones as [Phone, Phone];
  try {
    await waitRun(phones);
    for (const p of phones) await startChaseBot(p, { mode: 'perfect' });
    await sleep(4000);
    const f0 = await chaseFrame(a);
    expect(f0?.phase).toBe('run');
    await Promise.all(phones.map((p) => stopChaseBot(p)));
    // let it end (bots off), then leave both phones through BACK TO ARCADE
    await waitOver(phones, 60_000);
    const chaseEventsBefore = phones.map((p) => p.eventsOf('chase:events').length);
    const chaseLayoutsBefore = phones.map((p) => p.eventsOf('chase:layout').length);
    // the first phone that leaves after the run sends the others to the lobby (as in Slime Volley); they leave from there
    await a.tid('btn-arcade').click();
    await b.tid('screen-lobby').waitFor({ timeout: 10_000 });
    await b.tid('btn-leave').click();
    for (const p of phones) await p.tid('screen-home').waitFor();
    for (const p of phones) {
      p.recordSnaps = true; // from now on chase:snap is stored: there must be none
      expect(await canvasCount(p), `${p.label}: no canvas at home`).toBe(0);
    }

    // Slime Volley match on the same two contexts
    const t0 = Date.now();
    const code = await a.createRoom('slime-volley');
    await b.joinByTyping(code, 'slime-volley');
    await readyAndStart(phones);
    await placeAll(phones);
    for (const p of phones) {
      await expect(p.tid('chase-distance')).toHaveCount(0);
      await expect(p.tid('chase-active')).toHaveCount(0);
      await expect(p.tid('chase-countdown')).toHaveCount(0);
      await expect(p.tid('score-coral')).toBeVisible();
      expect(await canvasCount(p), `${p.label}: exactly one canvas in the Slime Volley match`).toBe(1);
      expect(await hasGlobal(p, '__mobopChase'), `${p.label}: chase hook gone`).toBe(false);
    }
    expect((await a.hudScore()).join('-')).toBe('0-0');
    // the Slime Volley frames advance, nothing from Ghost Chase arrives
    const t1 = (await a.frame())!.tick;
    await sleep(1500);
    const t2 = (await a.frame())!.tick;
    expect(t2, 'Slime Volley frames advance').toBeGreaterThan(t1);
    for (const [i, p] of phones.entries()) {
      const late = p.eventsOf('chase:events').slice(chaseEventsBefore[i]!);
      const lateLayout = p.eventsOf('chase:layout').slice(chaseLayoutsBefore[i]!);
      expect(late, `${p.label}: chase:events after the switch`).toHaveLength(0);
      expect(lateLayout, `${p.label}: chase:layout after the switch`).toHaveLength(0);
      expect(p.chaseSnaps, `${p.label}: chase:snap after the switch`).toHaveLength(0);
      expect(p.roomState() && (p.roomState() as unknown as { gameId?: string }).gameId).toBe('slime-volley');
    }
    record('leaks.chaseToVolley', { switchMs: Date.now() - t0, chaseEventsBefore, canvas: await Promise.all(phones.map(canvasCount)) });
    expectNoNewPageErrors(phones);
    expect(a.consoleErrors.filter((e) => !/favicon|404/.test(e)), 'console errors').toEqual([]);
  } finally {
    await closeAll(phones);
  }
});

test('5b leaks: Slime Volley match -> arcade -> Ghost Chase run: one canvas, no volley frames or events, correct HUD, no page errors', async ({ browser }) => {
  test.setTimeout(170_000);
  // the short server ends a Slime Volley match (first to 3) without any input, which is the only way out of a match to the arcade
  const { phones } = await reachGame(browser, 2, { server: 'short', game: 'slime-volley' });
  const [a, b] = phones as [Phone, Phone];
  try {
    await Promise.all(phones.map((p) => p.page.waitForFunction(() => document.querySelector('[data-testid^="screen-results"]') !== null, null, { timeout: 100_000, polling: 200 })));
    await a.tid('btn-lobby').click();
    for (const p of phones) await p.tid('screen-lobby').waitFor({ timeout: 10_000 });
    for (const p of phones) await p.tid('btn-leave').click();
    for (const p of phones) await p.tid('screen-home').waitFor();
    for (const p of phones) expect(await canvasCount(p), `${p.label}: no canvas at home`).toBe(0);
    const volleyEventsBefore = phones.map((p) => p.eventsOf('game:events').length);
    const volleyLayoutsBefore = phones.map((p) => p.eventsOf('game:layout').length);
    for (const p of phones) p.recordSnaps = true; // game:snap is stored from now on: there must be none

    const code = await a.createRoom('ghost-chase');
    await b.joinByTyping(code, 'ghost-chase');
    await readyAndStart(phones);
    await placeAll(phones);
    for (const p of phones) await installChaseTools(p); // inside the countdown: the first obstacle is ~2.5 s after GO
    for (const p of phones) await startChaseBot(p, { mode: 'perfect' }); // keeps the ghost alive while the checks run
    await waitRun(phones);
    for (const p of phones) {
      await expect(p.tid('score-coral')).toHaveCount(0);
      await expect(p.tid('score-cyan')).toHaveCount(0);
      await expect(p.tid('chase-distance')).toBeVisible();
      await expect(p.tid('screen-game')).toHaveAttribute('data-game', 'ghost-chase');
      expect(await canvasCount(p), `${p.label}: exactly one canvas in the chase run`).toBe(1);
    }
    // the old Slime Volley hook no longer produces frames for a chase room
    for (const p of phones) {
      const vf = await p.frame();
      const vf2 = await sleep(1200).then(() => p.frame());
      expect(vf2?.tick ?? null, `${p.label}: Slime Volley frame does not advance`).toBe(vf?.tick ?? null);
    }
    const g1 = (await chaseFrame(a))!.tick;
    await sleep(1000);
    const g2 = (await chaseFrame(a))!.tick;
    expect(g2).toBeGreaterThan(g1);
    for (const [i, p] of phones.entries()) {
      expect(p.eventsOf('game:events').slice(volleyEventsBefore[i]!), `${p.label}: game:events after the switch`).toHaveLength(0);
      expect(p.eventsOf('game:layout').slice(volleyLayoutsBefore[i]!), `${p.label}: game:layout after the switch`).toHaveLength(0);
      expect(p.snaps, `${p.label}: game:snap after the switch`).toHaveLength(0);
    }
    await waitChase(a, (f) => f.distance > 0, 10_000, 'distance > 0');
    expect(await a.tid('chase-distance').innerText()).toMatch(/\d{4}/);
    expectNoNewPageErrors(phones);
  } finally {
    await closeAll(phones);
  }
});
