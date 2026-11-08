import type { Phone } from './phone.js';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export interface RealSwipe {
  /** Node-side Date.now() just before touchStart was sent, and after touchEnd was acknowledged. */
  startedAt: number;
  endedAt: number;
}

/**
 * A real finger swipe through CDP `Input.dispatchTouchEvent` (touchStart, a series of touchMove, touchEnd), in CSS px.
 * The page sees ordinary touch -> pointer events, so this exercises Phaser's input, the gesture code and the net layer
 * exactly like a finger would. `steps` moves are spread over `durationMs`.
 */
export async function realSwipe(phone: Phone, from: { x: number; y: number }, to: { x: number; y: number }, durationMs = 90, steps = 6): Promise<RealSwipe> {
  const cdp = await phone.cdp();
  const startedAt = Date.now();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] });
  // Pacing: the moves and the touchEnd are SCHEDULED against one clock and are not awaited one by one. Awaiting each
  // dispatchTouchEvent (the old way) waits for the page to acknowledge it; in headless software rendering that takes one
  // frame (50-90 ms), so a "100 ms" swipe took 500-1000 ms on the page and arrived as a 30 mm/s crawl.
  const t0 = Date.now();
  const sends: Promise<unknown>[] = [];
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    await sleep(Math.max(0, t0 + (durationMs * i) / steps - Date.now()));
    sends.push(cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k }] }));
  }
  sends.push(cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }));
  await Promise.all(sends);
  return { startedAt, endedAt: Date.now() };
}

/** A short touch with no movement. */
export async function realTap(phone: Phone, at: { x: number; y: number }, holdMs = 40): Promise<void> {
  const cdp = await phone.cdp();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y }] });
  await sleep(holdMs);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
