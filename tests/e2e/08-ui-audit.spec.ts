import { expect, test } from '@playwright/test';
import { closeAll, newPhones, assemble, record, type Phone } from './support/phone.js';
import { auditPage, offPaletteSummary, textSizeViolation, type AuditResult } from './support/audit.js';

/**
 * Design-system checks from .kiro/steering/visual-design.md, measured on the live DOM at 390 x 844 (scale 1):
 *  - touch targets: the HIT AREA (the clickable element's own box) is at least 56 x 56 px,
 *  - text: sentence text >= 15 px; short UPPERCASE labels with letter-spacing >= 1 and the icon captions may be 13 px,
 *  - Lilita One / Nunito only, palette tokens only,
 *  - the VISIBLE part of each button (its children, not the invisible padding) stays inside the safe areas (47 top, 34 bottom).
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
  test.setTimeout(120_000);
  const audits: Record<string, AuditResult> = {};
  const toasts: Record<string, number> = {};
  const [solo] = await newPhones(browser, 1);
  // The short server (first to 3) lets the audit reach the results screens in about 20 s.
  const { phones } = await assemble(browser, 2, { server: 'short' });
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

    // No waiting for toasts to fade: after the fix wave none should appear for roster changes in the lobby (QA-3).
    await phones[1]!.tid('btn-ready').click();
    await collect(audits, 'lobby', phones[0]!);
    toasts.lobby = await phones[0]!.tid('toast').count();
    await phones[0]!.tid('btn-ready').click();
    await phones[0]!.tid('btn-start').click();
    for (const p of phones) await p.tid('screen-arrange').waitFor();
    await collect(audits, 'arrange', phones[0]!);
    toasts.arrange = await phones[0]!.tid('toast').count();
    for (const p of phones) await p.tid('btn-placed').click();
    for (const p of phones) await p.tid('screen-game').waitFor();
    await collect(audits, 'game', phones[0]!);
    // Untouched match: first to 3, then both results screens.
    await Promise.all(phones.map((p) => p.page.waitForFunction(() => document.querySelector('[data-testid^="screen-results"]') !== null, null, { timeout: 60_000, polling: 100 })));
    await collect(audits, 'results-1', phones[0]!);
    await collect(audits, 'results-2', phones[1]!);
  } finally {
    await closeAll([solo!, ...phones]);
  }
  expect(Object.keys(audits)).toHaveLength(8);

  const fmt = (b: AuditResult['buttons'][number]): string => `${b.testId ?? b.label}: box ${b.w.toFixed(0)}x${b.h.toFixed(0)} y${b.top.toFixed(0)}..${b.bottom.toFixed(0)}, visual ${b.visual.w.toFixed(0)}x${b.visual.h.toFixed(0)} y${b.visual.top.toFixed(0)}..${b.visual.bottom.toFixed(0)}${b.deadCorners ? `, ${b.deadCorners} dead corner(s)` : ''}${b.disabled ? ', disabled' : ''}${b.occluded ? ', covered by a sheet' : ''}`;
  record('uiAudit', {
    toastsAtAuditTime: toasts,
    screens: Object.fromEntries(Object.entries(audits).map(([k, a]) => [k, {
      buttons: a.buttons.map(fmt),
      textInBottomSafeArea: [...new Set(a.texts.filter((t) => t.bottom > a.viewport.h - 34 + 0.5).map((t) => `${t.text} (y${t.top.toFixed(0)}..${t.bottom.toFixed(0)})`))],
      textViolations: [...new Set(a.texts.map(textSizeViolation).filter((v): v is string => v !== null))],
      textUnder15px: [...new Set(a.texts.filter((t) => t.px < 15).map((t) => `${t.text} (${t.px}px, ls ${t.ls}, ${t.upper ? 'UPPER' : 'mixed'})`))],
      families: [...new Set(a.texts.map((t) => t.family))],
      offPalette: offPaletteSummary(a),
    }])),
  });

  await test.step('no roster toast covers the lobby or the arrange screen (QA-3)', async () => {
    expect.soft(toasts, 'toasts on screen right after the roster changed').toEqual({ lobby: 0, arrange: 0 });
  });

  await test.step('every interactive element has a hit area of at least 56 x 56 px (QA-4)', async () => {
    const small: string[] = [];
    for (const [screen, a] of Object.entries(audits)) {
      for (const b of a.buttons.filter((x) => !x.occluded)) if (b.w < 56 - 0.5 || b.h < 56 - 0.5) small.push(`${screen}: ${fmt(b)}`);
    }
    expect.soft(small, 'hit areas below 56 px').toEqual([]);
  });

  await test.step('the whole hit area is live (no corner covered by another element)', async () => {
    const dead: string[] = [];
    for (const [screen, a] of Object.entries(audits)) for (const b of a.buttons.filter((x) => !x.occluded)) if (b.deadCorners > 0 && !b.disabled) dead.push(`${screen}: ${fmt(b)}`);
    expect.soft(dead).toEqual([]);
  });

  await test.step('primary buttons are 64 px tall; the visible buttons sit inside the safe areas (QA-6)', async () => {
    const bad: string[] = [];
    for (const [screen, a] of Object.entries(audits)) {
      for (const b of a.buttons.filter((x) => !x.occluded)) {
        if (b.visual.top < 47 - 0.5 || b.visual.bottom > a.viewport.h - 34 + 0.5) bad.push(`${screen}: ${b.testId ?? b.label} visual spans y ${b.visual.top.toFixed(0)}..${b.visual.bottom.toFixed(0)} (safe 47..${a.viewport.h - 34})`);
      }
      for (const id of ['btn-play', 'btn-create', 'btn-join', 'btn-ready', 'btn-start', 'btn-placed', 'btn-rematch']) {
        const b = a.buttons.find((x) => x.testId === id && !x.occluded);
        if (b && b.h < 64 - 0.5) bad.push(`${screen}: primary ${id} is ${b.h.toFixed(0)} px tall (expected 64+)`);
      }
    }
    expect.soft(bad).toEqual([]);
  });

  await test.step('text size: sentences >= 15 px, UPPERCASE labels (ls >= 1) and icon captions >= 13 px (QA-5, relaxed rule)', async () => {
    const bad: string[] = [];
    for (const [screen, a] of Object.entries(audits)) for (const t of a.texts) {
      const v = textSizeViolation(t);
      if (v) bad.push(`${screen}: ${v}`);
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
