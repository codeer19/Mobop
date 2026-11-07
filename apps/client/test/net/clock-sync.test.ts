import { describe, expect, it } from 'vitest';
import { ClockSync } from '../../src/net/clock-sync.js';

/** A ping sent at client time t0 that took `up` ms to reach the server and `down` ms to come back. */
function sample(trueOffset: number, t0: number, up: number, down: number, tick = 0) {
  return { t0, t1: t0 + up + down, serverTime: t0 + up + trueOffset, tick };
}

describe('ClockSync', () => {
  it('is unsynced before the first sample', () => {
    const c = new ClockSync();
    expect(c.offset()).toBeNull();
    expect(c.serverTimeAt(100)).toBeNull();
    expect(c.tickAt(100)).toBeNull();
  });

  it('recovers the exact offset from symmetric round trips', () => {
    const c = new ClockSync();
    c.add(sample(5000, 100, 10, 10));
    expect(c.offset()).toBeCloseTo(5000, 6);
    expect(c.serverTimeAt(200)).toBeCloseTo(5200, 6);
    expect(c.rtt()).toBeCloseTo(20, 6);
  });

  it('keeps the lowest-RTT samples, so slow asymmetric round trips do not skew the estimate', () => {
    const c = new ClockSync({ window: 20, best: 5 });
    const trueOffset = -12_345;
    // 6 fast, symmetric pings (±1 ms asymmetry) and 10 slow ones with a heavy one-way delay.
    for (let i = 0; i < 6; i++) c.add(sample(trueOffset, i * 100, 8 + (i % 2), 8 - (i % 2)));
    for (let i = 0; i < 10; i++) c.add(sample(trueOffset, 1000 + i * 100, 150, 5));
    expect(Math.abs((c.offset() ?? 0) - trueOffset)).toBeLessThanOrEqual(1);
  });

  it('one asymmetric sample cannot move the median', () => {
    const c = new ClockSync({ best: 3 });
    for (let i = 0; i < 3; i++) c.add(sample(400, i * 10, 5, 5));
    c.add(sample(400, 100, 2, 0)); // fastest but very asymmetric: offset error = +1 ms
    expect(c.offset()).toBeCloseTo(400, 6);
  });

  it('forgets old samples outside the window', () => {
    const c = new ClockSync({ window: 3, best: 1 });
    c.add(sample(1000, 0, 1, 1)); // very fast, but will drop out
    for (let i = 1; i <= 3; i++) c.add(sample(2000, i * 100, 20, 20));
    expect(c.sampleCount).toBe(3);
    expect(c.offset()).toBeCloseTo(2000, 6);
  });

  it('maps client time to the server tick at 60 Hz', () => {
    const c = new ClockSync();
    c.add(sample(10_000, 0, 10, 10, 600)); // server time 10 010 ms at tick 600
    // 500 ms later on the server → 30 ticks later.
    expect(c.tickAt(510)).toBeCloseTo(630, 6);
  });

  it('ignores impossible samples and resets', () => {
    const c = new ClockSync();
    c.add({ t0: 10, t1: 5, serverTime: 0, tick: 0 });
    expect(c.offset()).toBeNull();
    c.add(sample(1, 0, 1, 1));
    c.reset();
    expect(c.offset()).toBeNull();
    expect(c.sampleCount).toBe(0);
  });
});
