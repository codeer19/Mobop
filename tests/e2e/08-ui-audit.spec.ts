import { expect, test } from '@playwright/test';
import { closeAll, newPhones, assemble, record, type Phone } from './support/phone.js';
import { auditPage, offPaletteSummary, type AuditResult } from './support/audit.js';

/**
 * Design-system checks from .kiro/steering/visual-design.md, measured on the live DOM at 390 x 844 (scale 1):
 * 56 px touch targets, 15 px minimum text, Lilita One / Nunito only, palette tokens only, buttons inside the safe areas.
 * Canvas pixels (court, Bloop) are compared by eye in the report, not here.
 * One test with soft assertions: Playwright restarts the worker after a failed test, which would lose the collected data.
 */
async function collect(audits: Record<string, AuditResult>, label: string, phone: Phone): Promise<void> {
  await phone.page.evaluate(() => document.fonts.ready);
  await new Promise((r) => setTimeout(r, 700)); // let bottom-sheet slide-in animations finish
  audits[label] = await auditPage(phone.page);
  await phone.shot(`audit-${label}`);
}

test('design system audit of the DOM screens: touch targets, safe areas, text size, fonts, palette', async ({ browser }) => {
  test.setTimeout(90_000);
  const audits: Record<string, AuditResult> = {};
  const [solo] = await newPhones(browser, 1);
  const { phones } = await assemble(browser, 2);
  try {
    await solo!.goto('/');
    await solo!.tid('btn-play').waitFor();
    await collect(audits, 'menu', solo!);
    await solo!.tid('btn-play').click();
    await solo!.tid('sheet-play').waitFor();
    await collect(audits, 'play-sheet', solo!);
    await solo!.tid('btn-create').click();
    await solo!.tid('sheet-name').waitFor();
    await collect(audits, 'name-sheet', solo!);

    await phones[1]!.tid('btn-ready').click();
    await phones[0]!.tid('toast').first().waitFor({ state: 'detached', timeout: 10_000 }).catch(() => undefined);
    await collect(audits, 'lobby', phones[0]!);
    await phones[0]!.tid('btn-ready').click();
    await phones[0]!.tid('btn-start').click();
    for (const p of phones) await p.tid('screen-arrange').waitFor();
    await phones[0]!.tid('toast').first().waitFor({ state: 'detached', timeout: 10_000 }).catch(() => undefined);
    await collect(audits, 'arrange', phones[0]!);
    for (const p of phones) await p.tid('btn-placed').click();
    for (const p of phones) await p.tid('screen-game').waitFor();
    await collect(audits, 'game', phones[0]!);
  } finally {
    await closeAll([solo!, ...phones]);
  }
  expect(Object.keys(audits)).toHaveLength(6);

  record('uiAudit', Object.fromEntries(Object.entries(audits).map(([k, a]) => [k, {
    buttons: a.buttons.map((b) => `${b.testId ?? b.label}: ${b.w.toFixed(0)}x${b.h.toFixed(0)} y${b.top.toFixed(0)}..${b.bottom.toFixed(0)}`),
    textUnder15px: [...new Set(a.texts.filter((t) => t.px < 15).map((t) => `${t.text} (${t.px}px)`))],
    families: [...new Set(a.texts.map((t) => t.family))],
    offPalette: offPaletteSummary(a),
  }])));

  await test.step('every button is at least 56 x 56 px', async () => {
    const small: string[] = [];
    for (const [screen, a] of Object.entries(audits)) {
      for (const b of a.buttons) if (b.w < 56 || b.h < 56) small.push(`${screen}: ${b.testId ?? b.label} is ${b.w.toFixed(0)}x${b.h.toFixed(0)} px`);
    }
    expect.soft(small, 'buttons below 56 px').toEqual([]);
  });

  await test.step('primary buttons are 64 px tall; buttons sit inside the safe areas (47 px top, 34 px bottom)', async () => {
    const bad: string[] = [];
    for (const [screen, a] of Object.entries(audits)) {
      for (const b of a.buttons) {
        if (b.top < 47 - 0.5 || b.bottom > a.viewport.h - 34 + 0.5) bad.push(`${screen}: ${b.testId ?? b.label} spans y ${b.top.toFixed(0)}..${b.bottom.toFixed(0)}`);
      }
      for (const id of ['btn-play', 'btn-create', 'btn-join', 'btn-ready', 'btn-start', 'btn-placed']) {
        const b = a.buttons.find((x) => x.testId === id);
        if (b && b.h < 64 - 0.5) bad.push(`${screen}: primary ${id} is ${b.h.toFixed(0)} px tall (expected 64+)`);
      }
    }
    expect.soft(bad).toEqual([]);
  });

  await test.step('text is never below 15 px (Nunito minimum)', async () => {
    const bad: string[] = [];
    for (const [screen, a] of Object.entries(audits)) {
      for (const t of a.texts) if (t.px < 15 && !/^[0-9]+$/.test(t.text)) bad.push(`${screen}: "${t.text}" ${t.px}px`);
    }
    expect.soft([...new Set(bad)]).toEqual([]);
  });

  await test.step('only Lilita One and Nunito are used for rendered DOM text', async () => {
    const fam = new Set<string>();
    for (const a of Object.values(audits)) for (const t of a.texts) fam.add(t.family);
    expect.soft([...fam].filter((f) => f !== 'Lilita One' && f !== 'Nunito')).toEqual([]);
  });

  await test.step('DOM text, borders and fills use palette tokens only', async () => {
    const off = new Set<string>();
    for (const a of Object.values(audits)) for (const s of offPaletteSummary(a)) off.add(s);
    expect.soft([...off]).toEqual([]);
  });
});
