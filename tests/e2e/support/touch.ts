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
  for (let i = 1; i <= steps; i++) {
    await sleep(durationMs / steps);
    const k = i / steps;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  return { startedAt, endedAt: Date.now() };
}

/** A short touch with no movement. */
export async function realTap(phone: Phone, at: { x: number; y: number }, holdMs = 40): Promise<void> {
  const cdp = await phone.cdp();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y }] });
  await sleep(holdMs);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
