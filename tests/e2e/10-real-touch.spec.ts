/**
 * Real finger input (CDP touch events), not the debug hook (acceptance d and j):
 *  d. a real swipe moves THAT phone's slime in the swipe direction (left, right, up): measured displacement and direction;
 *  j. responsiveness: swipe -> local slime drawn moving (client prediction) and swipe -> server-confirmed dash.
 * Two phones (1v1) at 390x844, DPR 1, against the production-rules server. Times are in-page epoch ms (support/probe.ts).
 */
import { expect, test } from '@playwright/test';
import { closeAll, reachGame, record, sleep, waitFrame, type Court, type Phone } from './support/phone.js';
import { firstMoveAfter, startSlimeTrace, stopSlimeTrace, type DrawnSample, type SlimeTrace } from './support/slime-trace.js';
import type { ProbeRecv, ProbeSent } from './support/probe.js';
import { realSwipe } from './support/touch.js';

type Kind = 'left' | 'right' | 'up';
const REAL: Record<Kind, { from: { x: number; y: number }; to: { x: number; y: number } }> = {
  left: { from: { x: 290, y: 650 }, to: { x: 140, y: 650 } },
  right: { from: { x: 100, y: 650 }, to: { x: 250, y: 650 } },
  up: { from: { x: 195, y: 720 }, to: { x: 195, y: 570 } },
};
/** Hook swipes in world mm/s (+y down); 150 mm/s is power 0.17 (v2.2: 80..500 mm/s), impulse 262 mm/s. */
const HOOK: Record<Kind, [number, number]> = { left: [-150, 0], right: [150, 0], up: [0, -150] };

interface Measure {
  phone: string;
  mode: 'real-touch' | 'hook';
  kind: Kind;
  sentVx: number;
  sentVy: number;
  /** Server-side slime displacement over the next 700 ms: end position and the largest excursion, mm. */
  dxEnd: number;
  dyEnd: number;
  /** Largest rise above the start height, mm (up swipes). */
  riseMm: number;
  drawnDxEnd: number;
  latency: {
    pointerDownToSendMs: number | null;
    sendToDrawnMoveMs: number | null;
    sendToDashEventMs: number | null;
    sendToServerSlimeMovesMs: number | null;
  };
}

async function inPlay(p: Phone): Promise<boolean> {
  const f = await p.frame();
  return f !== null && f.phase === 'rally' && !f.paused;
}

/** One swipe plus its measurements. Returns null if a serve/point reset intruded (the caller retries). */
async function oneSwipe(p: Phone, court: Court, mode: Measure['mode'], kind: Kind): Promise<Measure | null> {
  const me = await p.playerId();
  const base = await p.localPlayer();
  if (!base) return null;
  await startSlimeTrace(p);
  await p.page.evaluate(() => {
    const w = window as unknown as { __wsProbe: { sent: unknown[]; recv: unknown[] } };
    w.__wsProbe.sent.length = 0;
    w.__wsProbe.recv.length = 0;
  });
  await sleep(150);
  if (mode === 'real-touch') await realSwipe(p, REAL[kind].from, REAL[kind].to, 90, 6);
  else await p.swipe(...HOOK[kind]);
  await sleep(850);
  const tr: SlimeTrace = await stopSlimeTrace(p);
  const probe = await p.page.evaluate(() => (window as unknown as { __wsProbe: { sent: ProbeSent[]; recv: ProbeRecv[] } }).__wsProbe);
  const sent = probe.sent.find((s) => s.ev === 'input:flick');
  if (!sent) throw new Error(`${p.label}: no input:flick left the page for a ${mode} ${kind} swipe`);
  const after = (s: DrawnSample): boolean => s.t >= sent.t;
  const serverAfter = tr.server.filter(after);
  const resetSeen = probe.recv.some((r) => r.ev === 'game:events' && r.events?.some((e) => e.type === 'serve' || e.type === 'point') && r.t > sent.t - 300);
  if (resetSeen) return null;
  const startS = tr.server.filter((s) => s.t < sent.t).at(-1) ?? { x: base.x, y: base.y };
  const endS = serverAfter.at(-1)!;
  const dxEnd = endS.x - startS.x;
  const dyEnd = endS.y - startS.y;
  const riseMm = startS.y - Math.min(...serverAfter.map((s) => s.y));
  const drawnBase = tr.drawn.filter((s) => s.t < sent.t).at(-1);
  const drawnEnd = tr.drawn.at(-1);
  const pointerDown = tr.pointer.find((e) => e.type === 'pointerdown' && e.t <= sent.t + 1 && e.t >= sent.t - 600);
  const drawnMove = drawnBase ? firstMoveAfter(tr.drawn, sent.t - 2, drawnBase, 0.5) : null;
  const dash = probe.recv.find((r) => r.ev === 'game:events' && r.t >= sent.t && r.events?.some((e) => e.type === 'dash' && e.playerId === me));
  const sMove = firstMoveAfter(tr.server.filter(after), sent.t, startS, 0.5);
  void court;
  return {
    phone: p.label,
    mode,
    kind,
    sentVx: sent.p.vx ?? NaN,
    sentVy: sent.p.vy ?? NaN,
    dxEnd,
    dyEnd,
    riseMm,
    drawnDxEnd: drawnBase && drawnEnd ? drawnEnd.x - drawnBase.x : NaN,
    latency: {
      pointerDownToSendMs: pointerDown ? sent.t - pointerDown.t : null,
      sendToDrawnMoveMs: drawnMove ? drawnMove.t - sent.t : null,
      sendToDashEventMs: dash ? dash.t - sent.t : null,
      sendToServerSlimeMovesMs: sMove ? sMove.t - sent.t : null,
    },
  };
}

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}

test('d + j: a real touch swipe moves that phone\'s slime left / right / up; swipe-to-motion latency (prediction and server-confirmed)', async ({ browser }) => {
  test.setTimeout(170_000);
  const { phones } = await reachGame(browser, 2, { dpr: 1, probe: true, server: 'long' });
  try {
    const court = phones[0]!.court!;
    const results: Measure[] = [];
    await waitFrame(phones[0]!, (f) => f.phase === 'rally', 20_000);
    for (const mode of ['real-touch', 'hook'] as const) {
      for (const p of phones) {
        for (const kind of ['left', 'right', 'up'] as Kind[]) {
          let m: Measure | null = null;
          for (let attempt = 0; attempt < 4 && !m; attempt++) {
            // inputs are accepted in rally and point; wait for the next rally if a countdown/pause is on
            await expect.poll(() => inPlay(p), { timeout: 30_000, intervals: [100] }).toBe(true);
            await expect.poll(async () => (await p.localPlayer())?.onGround === true, { timeout: 5000, intervals: [50] }).toBe(true);
            m = await oneSwipe(p, court, mode, kind);
            await sleep(300);
          }
          expect(m, `${p.label} ${mode} ${kind}: measurement without a serve/point reset in 4 attempts`).not.toBeNull();
          results.push(m!);
        }
      }
    }

    // ---- d: displacement and direction ----
    for (const m of results) {
      const tag = `${m.phone} ${m.mode} ${m.kind}`;
      if (m.kind === 'left') {
        expect.soft(m.sentVx, `${tag}: sent vx`).toBeLessThan(0);
        expect.soft(m.dxEnd, `${tag}: slime moved left (mm)`).toBeLessThanOrEqual(-3);
        expect.soft(Math.abs(m.dyEnd), `${tag}: stays on the floor`).toBeLessThan(2);
      } else if (m.kind === 'right') {
        expect.soft(m.sentVx, `${tag}: sent vx`).toBeGreaterThan(0);
        expect.soft(m.dxEnd, `${tag}: slime moved right (mm)`).toBeGreaterThanOrEqual(3);
        expect.soft(Math.abs(m.dyEnd), `${tag}: stays on the floor`).toBeLessThan(2);
      } else {
        expect.soft(m.sentVy, `${tag}: sent vy (up is negative)`).toBeLessThan(0);
        expect.soft(m.riseMm, `${tag}: slime jumped (peak rise, mm)`).toBeGreaterThanOrEqual(5);
        expect.soft(Math.abs(m.dxEnd), `${tag}: no sideways drift`).toBeLessThan(3);
      }
    }

    // ---- j: latency ----
    const pick = (mode: Measure['mode'], f: (m: Measure) => number | null): number[] => results.filter((m) => m.mode === mode).map(f).filter((v): v is number => v !== null);
    const summary = (mode: Measure['mode']) => {
      const col = (k: keyof Measure['latency']) => pick(mode, (m) => m.latency[k]);
      const stat = (xs: number[]) => ({ n: xs.length, medianMs: median(xs) === null ? null : Math.round(median(xs)!), maxMs: xs.length ? Math.round(Math.max(...xs)) : null, minMs: xs.length ? Math.round(Math.min(...xs)) : null });
      return {
        pointerDownToSend: stat(col('pointerDownToSendMs')),
        sendToDrawnMove: stat(col('sendToDrawnMoveMs')),
        sendToDashEvent: stat(col('sendToDashEventMs')),
        sendToServerSlimeMoves: stat(col('sendToServerSlimeMovesMs')),
      };
    };
    record('d.swipes', results);
    record('j.latency', { 'real-touch': summary('real-touch'), hook: summary('hook'), note: 'localhost, headless software rendering, 2 phones; the render frame period bounds sendToDrawnMove' });
    const reachable = results.filter((m) => m.latency.sendToDrawnMoveMs !== null).length;
    expect.soft(reachable, 'Phaser sprite reachable for the prediction measurement (window.Phaser.GAMES)').toBeGreaterThan(0);
    // The prediction must beat the server-confirmed dash (that is its purpose) in the median.
    const predMed = median(pick('real-touch', (m) => m.latency.sendToDrawnMoveMs));
    const dashMed = median(pick('real-touch', (m) => m.latency.sendToDashEventMs));
    expect.soft(predMed, 'median prediction latency').not.toBeNull();
    if (predMed !== null && dashMed !== null) expect.soft(predMed, 'prediction is not slower than the server round trip (median, ms)').toBeLessThanOrEqual(dashMed + 50);
  } finally {
    await closeAll(phones);
  }
});
